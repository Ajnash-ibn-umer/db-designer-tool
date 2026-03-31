/**
 * App.jsx — Root component that wires the editor, parser, and diagram canvas together.
 * - Left 35%: CodeEditor panel with toolbar
 * - Right 65%: DiagramCanvas
 * - Debounced real-time parse on every keystroke
 */
import { useState, useCallback, useRef } from 'react'
import { CodeEditor } from './components/CodeEditor'
import { DiagramCanvas } from './components/DiagramCanvas'
import { parse } from './lib/parser'

// ── Default example schema shown on first load ─────────────────────────────
const DEFAULT_SCHEMA = `Table users {
  id: int [pk, increment]
  username: varchar [unique, not null]
  email: varchar [unique, not null]
  role_id: int [ref> roles.id]
  created_at: timestamp
}

Table roles {
  id: int [pk, increment]
  name: varchar [not null]
  description: text
}

Table posts {
  id: int [pk, increment]
  title: varchar [not null]
  body: text
  author_id: int [ref> users.id]
  category_id: int [ref> categories.id]
  published_at: timestamp
}

Table categories {
  id: int [pk, increment]
  name: varchar [unique, not null]
  parent_id: int [ref> categories.id]
}

Table comments {
  id: int [pk, increment]
  body: text [not null]
  post_id: int [ref> posts.id]
  user_id: int [ref> users.id]
  created_at: timestamp
}
`

function useDebounce(fn, delay) {
  const timerRef = useRef(null)
  return useCallback(
    (...args) => {
      if (timerRef.current) clearTimeout(timerRef.current)
      timerRef.current = setTimeout(() => fn(...args), delay)
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [fn, delay]
  )
}

export default function App() {
  const [code, setCode] = useState(DEFAULT_SCHEMA)
  const [schema, setSchema] = useState(() => parse(DEFAULT_SCHEMA))
  const [errors, setErrors] = useState([])
  const [panelWidth, setPanelWidth] = useState(36) // percentage
  const isDraggingDivider = useRef(false)

  // Parse on change, debounced 250ms
  const doParse = useCallback((text) => {
    const result = parse(text)
    setSchema(result)
    setErrors(result.errors)
  }, [])

  const handleChange = useDebounce(doParse, 250)

  const onEditorChange = useCallback(
    (text) => {
      setCode(text)
      handleChange(text)
    },
    [handleChange]
  )

  /* ── Resizable divider ────────────────────────────────────────────────── */
  const handleDividerMouseDown = (e) => {
    isDraggingDivider.current = true
    e.preventDefault()

    const onMove = (ev) => {
      if (!isDraggingDivider.current) return
      const pct = (ev.clientX / window.innerWidth) * 100
      setPanelWidth(Math.min(60, Math.max(20, pct)))
    }
    const onUp = () => {
      isDraggingDivider.current = false
      document.removeEventListener('mousemove', onMove)
      document.removeEventListener('mouseup', onUp)
    }
    document.addEventListener('mousemove', onMove)
    document.addEventListener('mouseup', onUp)
  }

  return (
    <div className="flex flex-col h-screen w-screen overflow-hidden" style={{ background: 'var(--bg-primary)' }}>
      {/* ── Toolbar ─────────────────────────────────────────────────────── */}
      <header
        className="toolbar flex items-center gap-3 px-4 h-12 flex-shrink-0"
        style={{ zIndex: 30 }}
      >
        {/* Logo */}
        <div className="flex items-center gap-2">
          <div
            className="w-7 h-7 rounded-md flex items-center justify-center"
            style={{ background: 'linear-gradient(135deg, #7c3aed, #06b6d4)' }}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.5">
              <rect x="3" y="3" width="18" height="18" rx="2" />
              <path d="M3 9h18M9 3v18" />
            </svg>
          </div>
          <span className="font-bold text-sm tracking-wide" style={{ color: '#e2e8f0' }}>
            DB<span style={{ color: '#7c3aed' }}>Schema</span>
          </span>
        </div>

        <div className="w-px h-5 mx-1" style={{ background: '#1f2b47' }} />

        {/* Stats */}
        <div className="flex gap-3 text-xs" style={{ color: '#475569' }}>
          <span>
            <span style={{ color: '#7c3aed' }}>{schema.tables.length}</span> tables
          </span>
          <span>
            <span style={{ color: '#06b6d4' }}>{schema.relationships.length}</span> relations
          </span>
        </div>

        {/* Errors indicator */}
        {errors.length > 0 && (
          <div
            className="flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-full"
            style={{ background: 'rgba(239,68,68,0.15)', color: '#f87171', border: '1px solid rgba(239,68,68,0.25)' }}
          >
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
              <circle cx="12" cy="12" r="10" />
              <line x1="12" y1="8" x2="12" y2="12" />
              <line x1="12" y1="16" x2="12.01" y2="16" />
            </svg>
            {errors.length} parse error{errors.length !== 1 ? 's' : ''}
          </div>
        )}

        <div className="flex-1" />

        {/* Shortcut hint */}
        <div className="text-xs hidden sm:flex items-center gap-1" style={{ color: '#2d3f60' }}>
          <kbd className="px-1.5 py-0.5 rounded text-xs" style={{ background: '#1a2035', border: '1px solid #1f2b47' }}>Scroll</kbd>
          <span>zoom</span>
          <span className="mx-1">·</span>
          <kbd className="px-1.5 py-0.5 rounded text-xs" style={{ background: '#1a2035', border: '1px solid #1f2b47' }}>Drag</kbd>
          <span>pan</span>
        </div>
      </header>

      {/* ── Main split layout ────────────────────────────────────────────── */}
      <div className="flex flex-1 min-h-0 overflow-hidden">
        {/* Left panel — code editor */}
        <div
          className="editor-panel flex flex-col min-h-0 overflow-hidden flex-shrink-0"
          style={{ width: `${panelWidth}%` }}
        >
          {/* Editor header */}
          <div
            className="flex items-center gap-2 px-4 py-2.5 flex-shrink-0"
            style={{ borderBottom: '1px solid #1f2b47' }}
          >
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#7c3aed" strokeWidth="2.5">
              <polyline points="16 18 22 12 16 6" />
              <polyline points="8 6 2 12 8 18" />
            </svg>
            <span className="text-xs font-semibold tracking-wide" style={{ color: '#94a3b8' }}>
              SCHEMA EDITOR
            </span>
            <div className="ml-auto flex gap-1">
              <div className="w-2.5 h-2.5 rounded-full" style={{ background: '#ef4444', opacity: 0.6 }} />
              <div className="w-2.5 h-2.5 rounded-full" style={{ background: '#f59e0b', opacity: 0.6 }} />
              <div className="w-2.5 h-2.5 rounded-full" style={{ background: '#10b981', opacity: 0.6 }} />
            </div>
          </div>

          {/* CodeMirror editor */}
          <div className="flex-1 min-h-0 overflow-hidden">
            <CodeEditor value={code} onChange={onEditorChange} />
          </div>

          {/* Error list */}
          {errors.length > 0 && (
            <div
              className="flex-shrink-0 overflow-y-auto"
              style={{ maxHeight: 120, borderTop: '1px solid rgba(239,68,68,0.2)', background: 'rgba(239,68,68,0.05)' }}
            >
              {errors.map((err, i) => (
                <div key={i} className="flex items-start gap-2 px-4 py-1.5 text-xs" style={{ color: '#f87171', borderBottom: '1px solid rgba(239,68,68,0.1)' }}>
                  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" className="mt-0.5 flex-shrink-0">
                    <circle cx="12" cy="12" r="10" />
                    <line x1="15" y1="9" x2="9" y2="15" />
                    <line x1="9" y1="9" x2="15" y2="15" />
                  </svg>
                  {err}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* ── Resizable divider ──────────────────────────────────────────── */}
        <div
          className="flex-shrink-0 cursor-col-resize relative"
          style={{
            width: 5,
            background: '#1f2b47',
            transition: 'background 0.2s',
            zIndex: 20,
          }}
          onMouseDown={handleDividerMouseDown}
          onMouseEnter={(e) => (e.currentTarget.style.background = '#7c3aed')}
          onMouseLeave={(e) => (e.currentTarget.style.background = '#1f2b47')}
        />

        {/* Right panel — diagram canvas */}
        <div className="flex-1 min-h-0 relative overflow-hidden">
          <DiagramCanvas schema={schema} />
        </div>
      </div>
    </div>
  )
}
