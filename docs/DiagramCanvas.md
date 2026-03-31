# DiagramCanvas — Architecture & Component Documentation

> **Location:** `src/components/DiagramCanvas.jsx`  
> **Role:** The visual canvas that renders database tables and relationships. Supports infinite pan, zoom, and per-table drag-to-reposition.

---

## Table of Contents

1. [Component Tree](#1-component-tree)
2. [DiagramCanvas](#2-diagramcanvas)
   - [Props](#props)
   - [State](#state)
   - [Refs](#refs)
   - [Pan Logic](#pan-logic)
   - [Zoom Logic](#zoom-logic)
   - [Table Positioning](#table-positioning)
   - [Render Structure](#render-structure)
3. [RelationLines](#3-relationlines)
   - [How Port Positions Are Resolved](#how-port-positions-are-resolved)
   - [Bezier Path Generation](#bezier-path-generation)
   - [Arrow Markers](#arrow-markers)
4. [TableCard](#4-tablecard)
   - [Drag-and-Drop](#drag-and-drop)
   - [FieldRow & DOM Data Attributes](#fieldrow--dom-data-attributes)
5. [ZoomButton](#5-zoombutton)
6. [State Flow Diagram](#6-state-flow-diagram)
7. [Constants Reference](#7-constants-reference)

---

## 1. Component Tree

```
DiagramCanvas
├── (SVG layer) RelationLines          ← z-index: 1, pointer-events: none
└── (HTML layer) TableCard[]           ← z-index: 2 (10 when selected)
      └── FieldRow[]                   ← carries data-table / data-field attrs
```

`DiagramCanvas` is the root. It owns **all canvas-level state** (pan, zoom, table positions, selection). It passes down only the slice each child needs.

---

## 2. DiagramCanvas

### Props

| Prop | Type | Description |
|---|---|---|
| `schema` | `ParseResult` | Live schema object from the DSL parser, containing `tables[]` and `relationships[]` |

### State

| State | Initial | Purpose |
|---|---|---|
| `transform` | `{ x:40, y:40, scale:1 }` | Current pan offset (pixels) and zoom scale applied via CSS `transform` to the canvas div |
| `positions` | `{}` | Map of `tableName → { x, y }` in **canvas-space** coordinates. Drives `TableCard` absolute positioning |
| `selected` | `null` | Name of the currently-selected table. Passed to `TableCard` for highlight styling |
| `relVersion` | `0` | Integer version bump — incrementing it forces `RelationLines` to re-read DOM port positions (via its `useEffect` dependency array) |

### Refs

| Ref | Purpose |
|---|---|
| `containerRef` | Points to the outer viewport `<div>`. Used for `getBoundingClientRect()` during zoom math, and to attach the non-passive `wheel` event listener |
| `canvasRef` | Points to the inner **transformed** `<div>` (5000×5000px). Passed to `RelationLines` as `containerRef` so it can query `data-table`/`data-field` elements |
| `isPanningRef` | Boolean flag — avoids re-renders during mouse-move-while-panning |
| `panStartRef` | `{ x, y }` of the last mouse position during a pan gesture |
| `transformRef` | Mirror of `transform` state, kept in sync by `useEffect`. Used inside `handleWheel` which is a stable `useCallback` (stale closure workaround) |
| `positionsSavedRef` | Persists user-dragged positions across schema re-parses so tables don't jump back to grid positions |

### Pan Logic

Pan is initiated by:
- **Middle-click** (`e.button === 1`) anywhere on the canvas
- **Left-click** directly on the canvas background (`e.target === canvasRef.current`)

```
mousedown → set isPanningRef = true, record panStart
mousemove → if panning: dx/dy += setTransform(t => ({...t, x, y}))
mouseup   → isPanningRef = false
```

`onMouseLeave` also resets panning to prevent "stuck pan" when the cursor exits the container.

Clicking the background also calls `setSelected(null)` to deselect the current table.

### Zoom Logic

```
wheel event (non-passive) →
  delta = deltaY < 0 ? 1.1 : 0.9           // 10% steps
  newScale = clamp(scale * delta, 0.2, 3)

  // Zoom centered on mouse pointer (mx, my = cursor inside container)
  newX = mx - (mx - x) * (newScale / scale)
  newY = my - (my - y) * (newScale / scale)
```

The wheel listener is attached imperatively via `useEffect` with `{ passive: false }` so `e.preventDefault()` can suppress native page scroll.

`transformRef` is used instead of the state variable to avoid a stale-closure bug inside the `useCallback`.

### Table Positioning

**On schema change** (`tables` prop changes):

```js
setPositions(prev => computeInitialPositions(tables, prev))
```

`computeInitialPositions` merges:
1. **Saved positions** from `positionsSavedRef` (user-dragged positions survive re-parses)
2. **Auto-grid** for new tables: 3-column grid with 300px horizontal / 260px vertical gap, starting at (60, 60)

**On drag**: `handlePositionChange(name, pos)` updates both `positions` state (triggers re-render) and `positionsSavedRef.current[name]` (persists across schema updates).

**relVersion bumps** occur after:
- `tables` changes (layout recalculated)
- `positions` changes (a card moved)
- `transform` changes (pan/zoom = screen positions shifted)

Each bump causes `RelationLines`'s `useEffect` to re-fire and re-query DOM port positions.

### Render Structure

```jsx
<div ref={containerRef}>                     // viewport, overflow:hidden
  <div ref={canvasRef}                       // 5000×5000 transformed canvas
    style={{ transform: `translate(${x}px,${y}px) scale(${scale})` }}>

    <RelationLines ... />                    // SVG bezier curves (behind cards)

    {tables.map(t => <TableCard ... />)}     // HTML cards (absolute positioned)
  </div>

  {tables.length === 0 && <EmptyState />}   // placeholder when schema is empty

  <ZoomControls />                           // bottom-right HUD
  <TableCountBadge />                        // bottom-left HUD
</div>
```

---

## 3. RelationLines

> **Location:** `src/components/RelationLines.jsx`  
> **Renders:** An `<svg>` overlay that draws cubic bezier curves between field rows.

### Props

| Prop | Type | Description |
|---|---|---|
| `relationships` | `Relationship[]` | Array of parsed relationships from the schema |
| `tables` | `TableDef[]` | Used to validate that both endpoints exist before drawing |
| `containerRef` | `RefObject<HTMLElement>` | Reference to the canvas div — used for DOM queries and `getBoundingClientRect()` |
| `version` | `number` | Version counter — changes trigger re-computation of path coordinates |
| `scale` | `number` | Current canvas CSS scale — used to convert screen-space rect values back to canvas-space |

### How Port Positions Are Resolved

RelationLines does **not** receive coordinates directly — it reads them from the DOM at render time:

```js
function getPortPosition(tableId, fieldId, side, container, scale) {
  const el = container.querySelector(`[data-table="${tableId}"][data-field="${fieldId}"]`)

  const containerRect = container.getBoundingClientRect()
  const elRect        = el.getBoundingClientRect()

  // getBoundingClientRect() returns SCREEN-space values (already transformed by CSS scale)
  // Dividing by scale converts back to canvas-local coordinates
  const x = (side === 'right' ? elRect.right : elRect.left - containerRect.left) / scale
  const y = (elRect.top + elRect.height / 2 - containerRect.top) / scale

  return { x, y }
}
```

> **Why divide by scale?** The canvas `<div>` is CSS-transformed, so `getBoundingClientRect()` returns already-scaled screen pixel values. SVG paths are drawn in the pre-transform coordinate space, so the positions must be divided back by the scale factor.

The `data-table` and `data-field` attributes are set by `FieldRow` — this is the coupling between the two components.

### Bezier Path Generation

```js
function makeBezierPath(from, to, fromSide, toSide) {
  const dx = Math.abs(to.x - from.x)
  const cp = Math.max(80, dx * 0.5)    // control point distance scales with horizontal gap
  const c1x = fromSide === 'right' ? from.x + cp : from.x - cp
  const c2x = toSide   === 'left'  ? to.x   - cp : to.x   + cp
  return `M ${from.x} ${from.y} C ${c1x} ${from.y}, ${c2x} ${to.y}, ${to.x} ${to.y}`
}
```

The curve always exits horizontally from the source and arrives horizontally at the target (control points share the same Y as their respective endpoints). Side selection is automatic:

```js
const fromSide = fromPort.x <= toPort.x ? 'right' : 'left'
const toSide   = fromPort.x <= toPort.x ? 'left'  : 'right'
```

This ensures the curve exits from the correct side of whichever table is further left.

### Arrow Markers

SVG `<marker>` elements are defined in `<defs>` — one arrowhead per relationship type, coloured to match:

| Relationship type | Color |
|---|---|
| `>` (one-to-many) | `#7c3aed` (purple) |
| `<` (many-to-one) | `#06b6d4` (cyan) |
| `<>` (many-to-many) | `#db2777` (pink) |

A small filled circle (`url(#dot)`) marks the source end of every line.

---

## 4. TableCard

> **Location:** `src/components/TableCard.jsx`  
> **Renders:** A single database table card absolutely positioned on the canvas.

### Props

| Prop | Type | Description |
|---|---|---|
| `table` | `TableDef` | Parsed table definition with `name` and `fields[]` |
| `position` | `{ x, y }` | Canvas-space position (set as CSS `left`/`top`) |
| `onPositionChange` | `fn(name, pos)` | Callback fired during drag with updated position |
| `selected` | `boolean` | Adds the `.selected` CSS class and raises `z-index` to 10 |
| `onSelect` | `fn(name)` | Called on mousedown to notify parent to update `selected` state |
| `scale` | `number` | Current canvas scale — used to convert screen-space drag delta to canvas-space |

### Drag-and-Drop

```
mousedown on card →
  stopPropagation()           // prevents canvas pan from firing
  onSelect(table.name)        // notify parent

  capture startX, startY, startPos (immutable snapshot)

  document.addEventListener('mousemove') →
    dx = (ev.clientX - startX) / scale    // screen delta → canvas delta
    dy = (ev.clientY - startY) / scale
    onPositionChange(name, { x: startPos.x + dx, y: startPos.y + dy })

  document.addEventListener('mouseup') → cleanup listeners
```

Drag listeners are on `document` (not just the card element) to handle fast cursor movements that exit the card bounds mid-drag.

The `/scale` division is critical: at 50% zoom (scale = 0.5), moving the mouse 100px screen should move the card 200px in canvas space.

### FieldRow & DOM Data Attributes

```jsx
<div
  className="db-field-row"
  data-table={tableName}         // queried by RelationLines
  data-field={field.name}        // queried by RelationLines
  style={{ height: 34 }}
>
```

These attributes are the **bridge** between `TableCard` and `RelationLines`. `RelationLines` uses `container.querySelector('[data-table="..."][data-field="..."]')` to resolve the pixel position of each field row.

Each `FieldRow` also shows constraint badges:

| Badge | Class | Condition |
|---|---|---|
| `PK` | `badge-pk` | `field.pk === true` |
| `FK` | `badge-fk` | `field.refTarget != null` |
| `UQ` | `badge-unique` | `field.unique === true` |
| `NN` | `badge-nn` | `field.notNull === true` |

---

## 5. ZoomButton

A small internal component defined at the bottom of `DiagramCanvas.jsx`. Renders a styled `<button>` with inline hover effects (border and text color change). Used for the Zoom In / percentage / Zoom Out HUD in the bottom-right corner.

---

## 6. State Flow Diagram

```
App.jsx
  │  schema (ParseResult)
  ▼
DiagramCanvas
  │
  ├─ transform { x, y, scale }
  │    ├── handleWheel → zoom centered on cursor
  │    ├── handleMouseMove → pan offset
  │    └── zoomIn / zoomOut / zoomReset buttons
  │
  ├─ positions { [tableName]: {x, y} }
  │    ├── computeInitialPositions (on tables change)
  │    └── handlePositionChange (on TableCard drag)
  │
  ├─ selected (string | null)
  │    ├── set on TableCard mousedown
  │    └── cleared on canvas background click
  │
  └─ relVersion (counter)
       ├── bumped when tables change
       ├── bumped when positions change
       └── bumped when transform changes
             │
             ▼
         RelationLines
           reads DOM port positions → computes bezier paths → renders SVG
```

---

## 7. Constants Reference

| Constant | Value | Defined In | Purpose |
|---|---|---|---|
| `MIN_SCALE` | `0.2` | `DiagramCanvas.jsx` | Minimum zoom (20%) |
| `MAX_SCALE` | `3` | `DiagramCanvas.jsx` | Maximum zoom (300%) |
| `GRID_COLS` | `3` | `DiagramCanvas.jsx` | Columns in auto-layout grid |
| `TABLE_GAP_X` | `300px` | `DiagramCanvas.jsx` | Horizontal spacing between auto-placed tables |
| `TABLE_GAP_Y` | `260px` | `DiagramCanvas.jsx` | Vertical spacing between auto-placed tables |
| `FIELD_ROW_HEIGHT` | `34px` | `TableCard.jsx` | Fixed height per field row (used by DOM port calculations) |
