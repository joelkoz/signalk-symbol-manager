// Fabric.js v7 helpers for the symbol editor: shape factory, the editor-only
// anchor-point marker, the canvas with its target picking, a serializable
// snapshot of a selected object, and z-order hit testing for click-cycling.

import * as fabric from 'fabric'
import { ShapeSnapshot } from '../components/ShapeProperties'

export type ShapeKind = 'rect' | 'circle' | 'line' | 'arrow' | 'text'

// Fabric 7 measures an object's left/top from its center unless told otherwise. The
// editor keeps the top-left corner (as Fabric 6 did) for everything it doesn't
// center itself, so the X/Y fields of a loaded shape, polygon or line are its
// corner, and changing its size or outline width leaves that corner in place.
Object.assign(fabric.BaseFabricObject.ownDefaults, { originX: 'left', originY: 'top' })

const round = (n: number) => Math.round(n * 100) / 100

// A draggable, editor-only marker representing the symbol's anchor point. It is
// excluded from SVG export and can only be moved (no scale/rotate). Its center
// (left/top with center origin) is the anchor position in source pixels.
export function createAnchorMarker(): fabric.FabricObject {
  const r = 6
  const ring = new fabric.Circle({
    left: 0,
    top: 0,
    originX: 'center',
    originY: 'center',
    radius: r,
    fill: 'rgba(31,111,235,0.18)',
    stroke: '#1f6feb',
    strokeWidth: 1.5
  })
  const hLine = new fabric.Line([-r * 1.4, 0, r * 1.4, 0], {
    stroke: '#1f6feb',
    strokeWidth: 1
  })
  const vLine = new fabric.Line([0, -r * 1.4, 0, r * 1.4], {
    stroke: '#1f6feb',
    strokeWidth: 1
  })
  const marker = new fabric.Group([ring, hLine, vLine], {
    originX: 'center',
    originY: 'center',
    selectable: true,
    hasControls: false,
    hasBorders: false,
    lockScalingX: true,
    lockScalingY: true,
    lockRotation: true,
    excludeFromExport: true,
    hoverCursor: 'move',
    objectCaching: false
  })
  // Tag for identification.
  ;(marker as unknown as { isAnchor: boolean }).isAnchor = true
  return marker
}

export function isAnchor(obj: fabric.FabricObject | null | undefined): boolean {
  return !!obj && (obj as unknown as { isAnchor?: boolean }).isAnchor === true
}

export const EDITOR_CANVAS_OPTIONS: Partial<fabric.CanvasOptions> = {
  // Needed so click-cycling doesn't reorder z.
  preserveObjectStacking: true,
  // Only the main button edits; a right-click keeps the browser's own menu.
  // (Fabric 7 turned all three of these on.)
  fireRightClick: false,
  fireMiddleClick: false,
  stopContextMenu: false
}

// The editing canvas.
export class EditorCanvas extends fabric.Canvas {
  constructor(el: HTMLCanvasElement, options: Partial<fabric.CanvasOptions>) {
    super(el, { ...EDITOR_CANVAS_OPTIONS, ...options })
  }

  // Make the selected object "sticky" for dragging. With preserveObjectStacking,
  // Fabric's own findTarget returns the TOP-most object under the pointer on
  // mouse-down, which steals the drag from a shape you cycled to underneath. Here,
  // if a single object is selected and you press inside its bounding box, keep it as
  // the target so it can be dragged. Selection changes still happen via the
  // click-cycle on mouse-up (a click without a drag). Controls (resize/rotate
  // handles) and the anchor fall through to the default behaviour.
  findTarget(e: fabric.TPointerEvent): ReturnType<fabric.Canvas['findTarget']> {
    // Fabric settles the target once per event and expects the same answer until
    // the event is done, even if the selection changes meanwhile.
    if (this._targetInfo) return this._targetInfo
    // Pan mode (Shift held): don't pick any object so Fabric won't try to drag it.
    if ((e as MouseEvent).shiftKey) return { subTargets: [], currentSubTargets: [] }
    const found = super.findTarget(e)
    const active = this.getActiveObject()
    if (
      active &&
      !isAnchor(active) &&
      !this.skipTargetFind && // set while a polygon is being drawn
      this.getActiveObjects().length === 1 &&
      !active.findControl(this.getViewportPoint(e), false) &&
      active.containsPoint(this.getScenePoint(e))
    ) {
      return { ...found, target: active }
    }
    return found
  }

  // Dragging a box around shapes selects them without the anchor marker. In a
  // selection its position would be relative to the selection, not to the image.
  collectObjects(
    ...args: Parameters<fabric.Canvas['collectObjects']>
  ): fabric.InteractiveFabricObject[] {
    return super.collectObjects(...args).filter((o) => !isAnchor(o as fabric.FabricObject))
  }
}

export function makeShape(
  kind: ShapeKind,
  cx: number,
  cy: number,
  size: number
): fabric.FabricObject {
  const common = { left: cx, top: cy, originX: 'center' as const, originY: 'center' as const }
  switch (kind) {
    case 'rect':
      return new fabric.Rect({
        ...common,
        width: size,
        height: size * 0.7,
        fill: '#cccccc',
        stroke: '#000000',
        strokeWidth: 1
      })
    case 'circle':
      return new fabric.Circle({
        ...common,
        radius: size / 2,
        fill: '#cccccc',
        stroke: '#000000',
        strokeWidth: 1
      })
    case 'line':
      return new fabric.Line([cx - size / 2, cy, cx + size / 2, cy], {
        stroke: '#000000',
        strokeWidth: 2
      })
    case 'arrow':
      return new fabric.Path(
        `M 0 0 L ${size} 0 M ${size - 8} -6 L ${size} 0 L ${size - 8} 6`,
        {
          ...common,
          stroke: '#000000',
          strokeWidth: 2,
          fill: 'transparent'
        }
      )
    case 'text':
      return new fabric.IText('Text', {
        ...common,
        fontSize: Math.max(12, size * 0.5),
        fontFamily: 'sans-serif',
        fill: '#000000'
      })
  }
}

export function snapshot(o: fabric.FabricObject): ShapeSnapshot {
  const type = o.type
  const isText = type === 'i-text' || type === 'text' || type === 'textbox'
  return {
    type,
    isText,
    text: (o as unknown as { text?: string }).text ?? '',
    left: round(o.left ?? 0),
    top: round(o.top ?? 0),
    width: round(o.getScaledWidth()),
    height: round(o.getScaledHeight()),
    fill: typeof o.fill === 'string' ? o.fill : '',
    stroke: typeof o.stroke === 'string' ? o.stroke : '',
    strokeWidth: o.strokeWidth ?? 0,
    opacity: o.opacity ?? 1,
    fontFamily: (o as unknown as { fontFamily?: string }).fontFamily ?? 'sans-serif'
  }
}

// Objects (excluding the anchor) whose bounding contains the scene point,
// returned top-of-stack first.
export function objectsAtPoint(
  canvas: fabric.Canvas,
  point: fabric.Point
): fabric.FabricObject[] {
  const hits: fabric.FabricObject[] = []
  for (const o of canvas.getObjects()) {
    if (isAnchor(o)) continue
    if (o.containsPoint(point)) hits.push(o)
  }
  return hits.reverse() // top-of-stack first
}
