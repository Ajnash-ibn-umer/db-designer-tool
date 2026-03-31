/**
 * TableCard — renders a single database table on the canvas.
 * Supports drag-and-drop repositioning.
 */
import { useRef } from 'react'
import { cn } from '@/lib/utils'

const FIELD_ROW_HEIGHT = 34

/**
 * @param {{
 *   table: import('../lib/parser').TableDef,
 *   position: { x: number, y: number },
 *   onPositionChange: (name: string, pos: { x: number, y: number }) => void,
 *   selected: boolean,
 *   onSelect: (name: string) => void,
 *   scale: number,
 * }} props
 */
export function TableCard({ table, position, onPositionChange, selected, onSelect, scale }) {
    const dragRef = useRef(null)

    const handleMouseDown = (e) => {
        if (e.button !== 0) return
        e.stopPropagation()
        onSelect(table.name)

        const startX = e.clientX
        const startY = e.clientY
        const startPos = { ...position }

        const onMouseMove = (ev) => {
            const dx = (ev.clientX - startX) / scale
            const dy = (ev.clientY - startY) / scale
            onPositionChange(table.name, {
                x: startPos.x + dx,
                y: startPos.y + dy,
            })
        }

        const onMouseUp = () => {
            document.removeEventListener('mousemove', onMouseMove)
            document.removeEventListener('mouseup', onMouseUp)
        }

        document.addEventListener('mousemove', onMouseMove)
        document.addEventListener('mouseup', onMouseUp)
    }

    return (
        <div
            ref={dragRef}
            className={cn('db-table-card', selected && 'selected')}
            style={{
                position: 'absolute',
                left: position.x,
                top: position.y,
                zIndex: selected ? 10 : 2,
                minWidth: 220,
            }}
            onMouseDown={handleMouseDown}
        >
            {/* Header */}
            <div className="db-table-header">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <rect x="3" y="3" width="18" height="18" rx="2" />
                    <path d="M3 9h18M3 15h18M9 3v18" />
                </svg>
                <span>{table.name}</span>
                <span
                    className="ml-auto text-xs font-normal opacity-50"
                    style={{ fontSize: '10px' }}
                >
                    {table.fields.length} fields
                </span>
            </div>

            {/* Fields */}
            <div className="db-table-body">
                {table.fields.map((field) => (
                    <FieldRow
                        key={field.name}
                        field={field}
                        tableName={table.name}
                    />
                ))}
                {table.fields.length === 0 && (
                    <div className="db-field-row" style={{ color: '#475569', fontStyle: 'italic' }}>
                        No fields
                    </div>
                )}
            </div>
        </div>
    )
}

/**
 * Renders a single field row with type and badge indicators.
 */
function FieldRow({ field, tableName }) {
    return (
        <div
            className="db-field-row"
            data-table={tableName}
            data-field={field.name}
            style={{ height: FIELD_ROW_HEIGHT }}
        >
            {/* PK icon */}
            {field.pk && (
                <svg width="11" height="11" viewBox="0 0 24 24" fill="#f59e0b" stroke="none" style={{ flexShrink: 0 }}>
                    <path d="M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4" stroke="#f59e0b" strokeWidth="2" strokeLinecap="round" fill="none" />
                </svg>
            )}
            {/* FK icon */}
            {field.refTarget && !field.pk && (
                <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#a78bfa" strokeWidth="2.5" style={{ flexShrink: 0 }}>
                    <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
                    <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
                </svg>
            )}

            <span className="db-field-name">{field.name}</span>
            <span className="db-field-type">{field.type}</span>
            <div className="flex gap-1">
                {field.pk && <span className="db-field-badge badge-pk">PK</span>}
                {field.refTarget && <span className="db-field-badge badge-fk">FK</span>}
                {field.unique && <span className="db-field-badge badge-unique">UQ</span>}
                {field.notNull && <span className="db-field-badge badge-nn">NN</span>}
            </div>
        </div>
    )
}
