/**
 * CodeEditor component wrapping CodeMirror 6 with custom DSL syntax highlighting.
 * Emits onChange with debounced text updates.
 */
import { useEffect, useRef } from 'react'
import { EditorState } from '@codemirror/state'
import { EditorView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter, drawSelection } from '@codemirror/view'
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands'
import { syntaxHighlighting, HighlightStyle, indentOnInput, bracketMatching, foldGutter, StreamLanguage } from '@codemirror/language'
import { tags } from '@lezer/highlight'
import { searchKeymap, highlightSelectionMatches } from '@codemirror/search'

// ── Custom highlight style matching VS Code dark+ vibes ────────────────────
const dbDiagramHighlight = HighlightStyle.define([
    { tag: tags.keyword, color: '#c792ea', fontWeight: 'bold' },
    { tag: tags.typeName, color: '#06b6d4' },
    { tag: tags.name, color: '#e2e8f0' },
    { tag: tags.propertyName, color: '#82aaff' },
    { tag: tags.string, color: '#c3e88d' },
    { tag: tags.number, color: '#f78c6c' },
    { tag: tags.comment, color: '#546e7a', fontStyle: 'italic' },
    { tag: tags.operator, color: '#89ddff' },
    { tag: tags.punctuation, color: '#89ddff' },
    { tag: tags.bracket, color: '#ffcb6b' },
    { tag: tags.atom, color: '#f59e0b' },
])

// ── SQL type names used inside column definitions ──────────────────────────
const SQL_TYPES = new Set([
    'int', 'integer', 'bigint', 'smallint', 'tinyint', 'float', 'double',
    'decimal', 'numeric', 'real', 'boolean', 'bool', 'bit',
    'char', 'varchar', 'text', 'tinytext', 'mediumtext', 'longtext',
    'blob', 'mediumblob', 'longblob',
    'date', 'datetime', 'timestamp', 'time', 'year',
    'json', 'jsonb', 'uuid', 'serial', 'bigserial',
    'enum', 'set',
])

// ── Column modifier atoms (inside [ ]) ────────────────────────────────────
const MODIFIERS = new Set([
    'pk', 'fk', 'unique', 'not', 'null', 'increment',
    'default', 'note', 'primary', 'key',
])

// ── Ref direction operators ────────────────────────────────────────────────
const REF_OPS = /^[<>-]/

/**
 * StreamLanguage tokeniser for the dbdiagram.io DSL.
 *
 * Grammar summary:
 *   Table <name> { <columns> }
 *   <col>: <type> [<modifiers>]
 *   Ref: <table.col> <op> <table.col>   (op is >, <, -)
 *   // line comment
 */
const dbDiagramLanguage = StreamLanguage.define({
    token(stream) {
        // Skip whitespace
        if (stream.eatSpace()) return null

        // Line comments: //
        if (stream.match('//')) {
            stream.skipToEnd()
            return 'comment'   // → tags.comment
        }

        // Strings: single or double quoted
        if (stream.peek() === '"' || stream.peek() === "'") {
            const quote = stream.next()
            while (!stream.eol()) {
                const ch = stream.next()
                if (ch === '\\') stream.next() // escape
                else if (ch === quote) break
            }
            return 'string'    // → tags.string
        }

        // Numbers (integers and decimals)
        if (stream.match(/^-?\d+(\.\d+)?/)) {
            return 'number'    // → tags.number
        }

        // Brackets [ ]
        if (stream.peek() === '[' || stream.peek() === ']') {
            stream.next()
            return 'bracket'   // → tags.bracket
        }

        // Braces { }
        if (stream.peek() === '{' || stream.peek() === '}') {
            stream.next()
            return 'bracket'   // → tags.bracket
        }

        // Punctuation: : , .
        if (stream.peek() === ':' || stream.peek() === ',' || stream.peek() === '.') {
            stream.next()
            return 'punctuation' // → tags.punctuation
        }

        // Ref direction operators: >, <, -
        if (stream.match(REF_OPS)) {
            return 'operator'   // → tags.operator
        }

        // Identifier / keyword dispatch
        const word = stream.match(/^[A-Za-z_][A-Za-z0-9_]*/)
        if (word) {
            const w = word[0]

            // Top-level DSL keywords
            if (w === 'Table' || w === 'Ref' || w === 'Enum' || w === 'Project') {
                return 'keyword'       // → tags.keyword (purple)
            }

            // SQL type names
            if (SQL_TYPES.has(w.toLowerCase())) {
                return 'typeName'      // → tags.typeName (cyan)
            }

            // Modifier atoms inside [ ]
            if (MODIFIERS.has(w.toLowerCase())) {
                return 'atom'          // → tags.atom (amber)
            }

            // ref> / ref< inside bracket modifiers (lowercase ref)
            if (w === 'ref') {
                return 'keyword'       // → tags.keyword
            }

            // Column names (anything after the colon is a property name)
            // Table names / identifiers — fall through to 'name'
            return 'variableName'      // → tags.name (light)
        }

        // Fallback: consume one character as punctuation
        stream.next()
        return 'punctuation'
    },
})

// ── Base CodeMirror dark theme ─────────────────────────────────────────────
const darkTheme = EditorView.theme(
    {
        '&': {
            backgroundColor: 'transparent',
            height: '100%',
            color: '#e2e8f0',
        },
        '.cm-content': {
            padding: '8px 0',
        },
        '.cm-line': {
            padding: '0 12px 0 4px',
        },
        '.cm-gutters': {
            backgroundColor: 'rgba(13,15,26,0.5)',
            borderRight: '1px solid #1f2b47',
            color: '#475569',
            minWidth: '40px',
        },
        '.cm-gutter': {
            paddingRight: '8px',
        },
        '.cm-activeLineGutter': {
            backgroundColor: 'rgba(124,58,237,0.1)',
            color: '#94a3b8',
        },
        '.cm-activeLine': {
            backgroundColor: 'rgba(124,58,237,0.06)',
        },
        '.cm-cursor': {
            borderLeftColor: '#06b6d4',
        },
        '.cm-selectionBackground, ::selection': {
            backgroundColor: 'rgba(6,182,212,0.2) !important',
        },
        '.cm-matchingBracket': {
            backgroundColor: 'rgba(124,58,237,0.3)',
            outline: '1px solid #7c3aed',
        },
        '.cm-searchMatch': {
            backgroundColor: 'rgba(245,158,11,0.2)',
            outline: '1px solid rgba(245,158,11,0.4)',
        },
        '.cm-foldGutter': {
            color: '#475569',
        },
    },
    { dark: true }
)

/**
 * @param {{ value: string, onChange: (text: string) => void }} props
 */
export function CodeEditor({ value, onChange }) {
    const containerRef = useRef(null)
    const viewRef = useRef(null)
    const onChangeRef = useRef(onChange)
    const isUpdatingRef = useRef(false)

    // Keep callback ref up to date
    useEffect(() => {
        onChangeRef.current = onChange
    }, [onChange])

    useEffect(() => {
        if (!containerRef.current) return

        const updateListener = EditorView.updateListener.of((update) => {
            if (update.docChanged && !isUpdatingRef.current) {
                const text = update.state.doc.toString()
                onChangeRef.current(text)
            }
        })

        const state = EditorState.create({
            doc: value,
            extensions: [
                // Language must come first so it tokenises text before highlighting runs
                dbDiagramLanguage,
                syntaxHighlighting(dbDiagramHighlight),
                lineNumbers(),
                highlightActiveLine(),
                highlightActiveLineGutter(),
                history(),
                drawSelection(),
                indentOnInput(),
                bracketMatching(),
                foldGutter(),
                keymap.of([...defaultKeymap, ...historyKeymap, ...searchKeymap]),
                highlightSelectionMatches(),
                darkTheme,
                updateListener,
                EditorView.lineWrapping,
            ],
        })

        const view = new EditorView({ state, parent: containerRef.current })
        viewRef.current = view

        return () => {
            view.destroy()
        }
        // Only run on mount
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])

    // Sync external value changes (e.g. loading presets)
    useEffect(() => {
        const view = viewRef.current
        if (!view) return
        const currentText = view.state.doc.toString()
        if (currentText !== value) {
            isUpdatingRef.current = true
            view.dispatch({
                changes: { from: 0, to: currentText.length, insert: value },
            })
            isUpdatingRef.current = false
        }
    }, [value])

    return (
        <div
            ref={containerRef}
            className="h-full w-full overflow-hidden"
            style={{ fontFamily: "'JetBrains Mono', 'Fira Code', monospace" }}
        />
    )
}
