/**
 * DiagramCanvas — the infinite pan/zoom SVG canvas that renders table cards
 * and relationship lines.
 *
 * Supports:
 *  - Mouse wheel zoom (centered on cursor)
 *  - Middle-click + drag or space+drag to pan
 *  - Table card drag to reposition
 */
import { useRef, useState, useCallback, useEffect } from 'react'
import { TableCard } from './TableCard'
import { RelationLines } from './RelationLines'

const MIN_SCALE = 0.2
const MAX_SCALE = 3
const GRID_COLS = 3
const TABLE_GAP_X = 300
const TABLE_GAP_Y = 260

/**
 * Compute initial positions for tables in a grid layout.
 * @param {import('../lib/parser').TableDef[]} tables
 * @param {Record<string, {x:number, y:number}>} savedPositions
 */
function computeInitialPositions(tables, savedPositions) {
    const positions = {}
    tables.forEach((t, i) => {
        if (savedPositions[t.name]) {
            positions[t.name] = savedPositions[t.name]
        } else {
            const col = i % GRID_COLS
            const row = Math.floor(i / GRID_COLS)
            positions[t.name] = {
                x: 60 + col * TABLE_GAP_X,
                y: 60 + row * TABLE_GAP_Y,
            }
        }
    })
    return positions
}

/**
 * @param {{
 *   schema: import('../lib/parser').ParseResult,
 * }} props
 */
export function DiagramCanvas({ schema }) {
    const { tables, relationships } = schema
    console.log({ tables, relationships })
    const containerRef = useRef(null)
    const canvasRef = useRef(null)

    // Pan & zoom state
    const [transform, setTransform] = useState({ x: 40, y: 40, scale: 1 })
    const isPanningRef = useRef(false)
    const panStartRef = useRef({ x: 0, y: 0 })
    const transformRef = useRef(transform)

    // Card positions (in canvas-space)
    const [positions, setPositions] = useState({})
    const positionsSavedRef = useRef({})

    // Selected table
    const [selected, setSelected] = useState(null)

    // Version bump to re-draw relation lines after drag
    const [relVersion, setRelVersion] = useState(0)

    // Sync transform ref for pan handler
    useEffect(() => {
        transformRef.current = transform
    }, [transform])

    // Initialise positions when tables change
    useEffect(() => {
        setPositions((prev) => computeInitialPositions(tables, prev))
        setRelVersion((v) => v + 1)
        setSelected(null)
    }, [tables])

    // Re-draw relations after position changes settle
    useEffect(() => {
        setRelVersion((v) => v + 1)
    }, [positions])

    // Re-draw relations after zoom/pan changes (port positions change in screen-space)
    useEffect(() => {
        setRelVersion((v) => v + 1)
    }, [transform])

    /* ── Pan logic ──────────────────────────────────────────────────────── */
    const handleMouseDown = useCallback((e) => {
        // Middle click or Space+left click for panning
        if (e.button === 1 || (e.button === 0 && e.target === canvasRef.current)) {
            isPanningRef.current = true
            panStartRef.current = { x: e.clientX, y: e.clientY }
            e.preventDefault()
        }
        // Deselect on background click
        if (e.button === 0 && e.target === canvasRef.current) {
            setSelected(null)
        }
    }, [])

    const handleMouseMove = useCallback((e) => {
        if (!isPanningRef.current) return
        const dx = e.clientX - panStartRef.current.x
        const dy = e.clientY - panStartRef.current.y
        panStartRef.current = { x: e.clientX, y: e.clientY }
        setTransform((t) => ({ ...t, x: t.x + dx, y: t.y + dy }))
    }, [])

    const handleMouseUp = useCallback(() => {
        isPanningRef.current = false
    }, [])

    /* ── Zoom logic ─────────────────────────────────────────────────────── */
    const handleWheel = useCallback((e) => {
        e.preventDefault()
        const { scale, x, y } = transformRef.current
        const delta = e.deltaY < 0 ? 1.1 : 0.9
        const newScale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale * delta))

        const rect = containerRef.current.getBoundingClientRect()
        const mx = e.clientX - rect.left
        const my = e.clientY - rect.top

        // Zoom centered on mouse pointer
        const newX = mx - (mx - x) * (newScale / scale)
        const newY = my - (my - y) * (newScale / scale)

        setTransform({ x: newX, y: newY, scale: newScale })
    }, [])

    useEffect(() => {
        const el = containerRef.current
        if (!el) return
        el.addEventListener('wheel', handleWheel, { passive: false })
        return () => el.removeEventListener('wheel', handleWheel)
    }, [handleWheel])

    /* ── Table drag callback ────────────────────────────────────────────── */
    const handlePositionChange = useCallback((name, pos) => {
        setPositions((prev) => ({ ...prev, [name]: pos }))
        positionsSavedRef.current[name] = pos
    }, [])

    const handleSelect = useCallback((name) => {
        setSelected(name)
    }, [])

    /* ── Zoom controls ──────────────────────────────────────────────────── */
    const zoomIn = () => setTransform((t) => ({ ...t, scale: Math.min(MAX_SCALE, t.scale * 1.2) }))
    const zoomOut = () => setTransform((t) => ({ ...t, scale: Math.max(MIN_SCALE, t.scale / 1.2) }))
    const zoomReset = () => setTransform({ x: 40, y: 40, scale: 1 })

    return (
        <div
            ref={containerRef}
            className="relative w-full h-full canvas-bg overflow-hidden select-none"
            onMouseDown={handleMouseDown}
            onMouseMove={handleMouseMove}
            onMouseUp={handleMouseUp}
            onMouseLeave={handleMouseUp}
            style={{ cursor: isPanningRef.current ? 'grabbing' : 'default' }}
        >
            {/* Transformed canvas group */}
            <div
                ref={canvasRef}
                style={{
                    position: 'absolute',
                    transformOrigin: '0 0',
                    transform: `translate(${transform.x}px, ${transform.y}px) scale(${transform.scale})`,
                    width: '5000px',
                    height: '5000px',
                }}
            >
                {/* Relationship lines (SVG) — behind table cards */}
                <RelationLines
                    relationships={relationships}
                    tables={tables}
                    containerRef={{ current: canvasRef.current }}
                    version={relVersion}
                    scale={transform.scale}
                />

                {/* Table cards */}
                {tables.map((table) => (
                    <TableCard
                        key={table.name}
                        table={table}
                        position={positions[table.name] || { x: 60, y: 60 }}
                        onPositionChange={handlePositionChange}
                        selected={selected === table.name}
                        onSelect={handleSelect}
                        scale={transform.scale}
                    />
                ))}
            </div>

            {/* Empty state */}
            {tables.length === 0 && (
                <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                    <div className="text-center opacity-30">
                        <svg className="mx-auto mb-4 opacity-50" width="56" height="56" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1">
                            <rect x="3" y="3" width="18" height="18" rx="2" />
                            <path d="M3 9h18M3 15h18M9 3v18" />
                        </svg>
                        <p className="text-lg font-semibold" style={{ color: '#94a3b8' }}>No tables yet</p>
                        <p className="text-sm mt-1" style={{ color: '#475569' }}>Start writing in the editor →</p>
                    </div>
                </div>
            )}

            {/* Zoom controls */}
            <div className="absolute bottom-5 right-5 flex flex-col gap-1 z-20">
                <ZoomButton onClick={zoomIn} title="Zoom in">+</ZoomButton>
                <ZoomButton onClick={zoomReset} title="Reset zoom" className="text-xs">
                    {Math.round(transform.scale * 100)}%
                </ZoomButton>
                <ZoomButton onClick={zoomOut} title="Zoom out">−</ZoomButton>
            </div>

            {/* Table count badge */}
            {tables.length > 0 && (
                <div
                    className="absolute bottom-5 left-5 z-20 text-xs px-3 py-1.5 rounded-full font-medium"
                    style={{
                        background: 'rgba(17, 24, 39, 0.85)',
                        border: '1px solid #1f2b47',
                        color: '#94a3b8',
                        backdropFilter: 'blur(8px)',
                    }}
                >
                    {tables.length} table{tables.length !== 1 ? 's' : ''} · {relationships.length} relation{relationships.length !== 1 ? 's' : ''}
                </div>
            )}
        </div>
    )
}

function ZoomButton({ onClick, title, children, className = '' }) {
    return (
        <button
            onClick={onClick}
            title={title}
            className={`w-9 h-9 flex items-center justify-center rounded-lg font-bold text-base transition-all ${className}`}
            style={{
                background: 'rgba(17, 24, 39, 0.9)',
                border: '1px solid #1f2b47',
                color: '#94a3b8',
                backdropFilter: 'blur(8px)',
                cursor: 'pointer',
            }}
            onMouseEnter={(e) => {
                e.currentTarget.style.borderColor = '#7c3aed'
                e.currentTarget.style.color = '#e2e8f0'
            }}
            onMouseLeave={(e) => {
                e.currentTarget.style.borderColor = '#1f2b47'
                e.currentTarget.style.color = '#94a3b8'
            }}
        >
            {children}
        </button>
    )
}
