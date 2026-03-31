/**
 * RelationLines — renders SVG bezier curves between related table fields.
 * Drawn on top of the canvas, reads port positions from the DOM.
 */
import { useEffect, useState } from 'react'

/**
 * Returns the center-right or center-left anchor of a DOM element
 * in canvas-local coordinates (pre-CSS-transform space).
 *
 * getBoundingClientRect() returns viewport/screen positions that are already
 * scaled by the CSS transform on the canvas div. Dividing the offset by scale
 * converts from screen-space back to the canvas coordinate system that the
 * SVG paths are drawn in.
 *
 * @param {string} tableId - data-table attribute value
 * @param {string} fieldId - data-field attribute value
 * @param {'right'|'left'} side
 * @param {HTMLElement} container
 * @param {number} scale   - current CSS transform scale factor
 * @returns {{ x: number, y: number } | null}
 */
function getPortPosition(tableId, fieldId, side, container, scale) {
    const el = container.querySelector(
        `[data-table="${tableId}"][data-field="${fieldId}"]`
    )
    if (!el) return null

    const containerRect = container.getBoundingClientRect()
    const elRect = el.getBoundingClientRect()

    // Offset in screen-space ÷ scale → canvas-local coordinate
    const x =
        (side === 'right'
            ? elRect.right - containerRect.left
            : elRect.left - containerRect.left) / scale
    const y = (elRect.top + elRect.height / 2 - containerRect.top) / scale

    return { x, y }
}

/**
 * Generates a smooth cubic bezier path string between two points.
 * @param {{ x: number, y: number }} from
 * @param {{ x: number, y: number }} to
 * @param {'right'|'left'} fromSide
 * @param {'right'|'left'} toSide
 */
function makeBezierPath(from, to, fromSide, toSide) {
    const dx = Math.abs(to.x - from.x)
    const cp = Math.max(80, dx * 0.5)
    const c1x = fromSide === 'right' ? from.x + cp : from.x - cp
    const c2x = toSide === 'left' ? to.x - cp : to.x + cp
    return `M ${from.x} ${from.y} C ${c1x} ${from.y}, ${c2x} ${to.y}, ${to.x} ${to.y}`
}

const REL_COLORS = {
    '>': '#7c3aed',
    '<': '#06b6d4',
    '<>': '#db2777',
}

/**
 * @param {{
 *   relationships: import('../lib/parser').Relationship[],
 *   containerRef: React.RefObject<HTMLElement>,
 *   tables: import('../lib/parser').TableDef[],
 *   version: number,
 *   scale: number,
 * }} props
 */
export function RelationLines({ relationships, containerRef, tables, version, scale = 1 }) {
    const [paths, setPaths] = useState([])

    useEffect(() => {
        const container = containerRef.current
        if (!container) return

        // Build a set of known table names for validation
        const tableNames = new Set(tables.map((t) => t.name))

        const computed = relationships
            .filter((r) => tableNames.has(r.fromTable) && tableNames.has(r.toTable))
            .map((rel) => {
                const fromPort = getPortPosition(rel.fromTable, rel.fromField, 'right', container, scale)
                const toPort = getPortPosition(rel.toTable, rel.toField, 'left', container, scale)

                if (!fromPort || !toPort) return null

                // Decide sides: if to-table is left of from-table, swap sides
                const fromSide = fromPort.x <= toPort.x ? 'right' : 'left'
                const toSide = fromPort.x <= toPort.x ? 'left' : 'right'

                const from2 = fromSide === 'right' ? fromPort : getPortPosition(rel.fromTable, rel.fromField, 'left', container, scale)
                const to2 = toSide === 'left' ? toPort : getPortPosition(rel.toTable, rel.toField, 'right', container, scale)

                if (!from2 || !to2) return null

                return {
                    key: `${rel.fromTable}.${rel.fromField}->${rel.toTable}.${rel.toField}`,
                    path: makeBezierPath(from2, to2, fromSide, toSide),
                    color: REL_COLORS[rel.type] || '#7c3aed',
                    type: rel.type,
                    label: `${rel.fromTable}.${rel.fromField} ${rel.type} ${rel.toTable}.${rel.toField}`,
                    toX: to2.x,
                    toY: to2.y,
                    fromX: from2.x,
                    fromY: from2.y,
                    fromSide,
                    toSide,
                }
            })
            .filter(Boolean)

        setPaths(computed)
    }, [relationships, tables, containerRef, version, scale])

    if (paths.length === 0) return null

    return (
        <svg
            className="relations-svg"
            style={{
                position: 'absolute',
                top: 0,
                left: 0,
                width: '100%',
                height: '100%',
                pointerEvents: 'none',
                overflow: 'visible',
                zIndex: 1,
            }}
        >
            <defs>
                {Object.entries(REL_COLORS).map(([type, color]) => (
                    <marker
                        key={type}
                        id={`arrow-${type.replace('<', 'l').replace('>', 'r')}`}
                        markerWidth="8"
                        markerHeight="8"
                        refX="7"
                        refY="3"
                        orient="auto"
                    >
                        <path d="M0,0 L0,6 L8,3 z" fill={color} opacity="0.85" />
                    </marker>
                ))}
                {/* circle for source */}
                <marker id="dot" markerWidth="6" markerHeight="6" refX="3" refY="3" orient="auto">
                    <circle cx="3" cy="3" r="2.5" fill="#7c3aed" opacity="0.8" />
                </marker>
            </defs>

            {paths.map((p) => (
                <g key={p.key}>
                    <path
                        d={p.path}
                        fill="none"
                        stroke={p.color}
                        strokeWidth="1.8"
                        opacity="0.7"
                        strokeDasharray="none"
                        markerEnd={`url(#arrow-${p.type.replace('<', 'l').replace('>', 'r')})`}
                        markerStart="url(#dot)"
                    />
                </g>
            ))}
        </svg>
    )
}
