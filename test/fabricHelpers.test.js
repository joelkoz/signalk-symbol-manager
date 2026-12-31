const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const ts = require('typescript')
const fabric = require('fabric')

// Load the browser module against the installed Fabric. Shapes other than text, and
// the canvas's target picking, need no DOM.
function loadHelpers() {
  const file = path.join(__dirname, '..', 'web', 'src', 'fabric', 'helpers.ts')
  const compiled = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 }
  }).outputText
  const module = { exports: {} }
  new Function('module', 'exports', 'require', compiled)(module, module.exports, require)
  return module.exports
}

const { EDITOR_CANVAS_OPTIONS, EditorCanvas, createAnchorMarker, makeShape, snapshot } = loadHelpers()

// An EditorCanvas as Fabric sees it partway through a mouse event at (x, y), without
// the constructor, which needs a real <canvas>.
function canvasAt(objects, active, [x, y]) {
  const canvas = Object.create(EditorCanvas.prototype)
  return Object.assign(canvas, {
    _objects: objects,
    _activeObject: active,
    preserveObjectStacking: true,
    viewportTransform: [1, 0, 0, 1, 0, 0],
    _viewportPoint: new fabric.Point(x, y),
    _scenePoint: new fabric.Point(x, y)
  })
}

function box(left, top, size) {
  const rect = new fabric.Rect({ left, top, width: size, height: size, strokeWidth: 0 })
  rect.setCoords()
  return rect
}

test('X/Y of a loaded shape is its top-left corner, and stays put when it is resized', () => {
  const rect = new fabric.Rect({ left: 10, top: 20, width: 30, height: 40, strokeWidth: 0 })
  assert.deepEqual({ ...rect.getCenterPoint() }, { x: 25, y: 40 })
  rect.set({ scaleX: 2, strokeWidth: 6 })
  assert.equal(rect.getBoundingRect().left, 10)
  assert.equal(snapshot(rect).left, 10)

  const polygon = new fabric.Polygon(
    [{ x: 5, y: 6 }, { x: 25, y: 6 }, { x: 25, y: 36 }],
    { strokeWidth: 0 }
  )
  const { left, top, width, height } = snapshot(polygon)
  assert.deepEqual([left, top, width, height], [5, 6, 20, 30])
})

test('a shape from the toolbar is centered where it is placed', () => {
  for (const kind of ['rect', 'circle', 'line', 'arrow']) {
    const { x, y } = makeShape(kind, 24, 18, 16).getCenterPoint()
    assert.deepEqual([kind, x, y], [kind, 24, 18])
  }
})

test('the center of the anchor marker is the anchor point', () => {
  const marker = createAnchorMarker(1)
  marker.set({ left: 1, top: 37 })
  assert.deepEqual({ ...marker.getCenterPoint() }, { x: 1, y: 37 })
  assert.equal(marker.excludeFromExport, true)
})

test('only the main mouse button edits, and the browser menu still opens', () => {
  const { fireRightClick, fireMiddleClick, stopContextMenu } = EDITOR_CANVAS_OPTIONS
  assert.deepEqual([fireRightClick, fireMiddleClick, stopContextMenu], [false, false, false])
})

test('a press on the selected shape keeps it as the target under other shapes', () => {
  const below = box(0, 0, 20)
  const above = box(5, 5, 10)
  const target = (active, at, event = {}) =>
    canvasAt([below, above], active, at).findTarget(event).target

  assert.equal(target(undefined, [10, 10]), above)
  assert.equal(target(below, [10, 10]), below)
  assert.equal(target(above, [2, 2]), below, 'a press outside the selected shape')
  assert.equal(target(below, [10, 10], { shiftKey: true }), undefined, 'Shift pans')

  const marker = createAnchorMarker(1)
  marker.set({ left: 10, top: 10 })
  marker.setCoords()
  const moved = box(5, 5, 10)
  const canvas = canvasAt([marker, moved], marker, [10, 10])
  assert.equal(canvas.findTarget({}).target, moved, 'the anchor is not sticky')
})

test('the target does not change during one event', () => {
  const below = box(0, 0, 20)
  const above = box(5, 5, 10)
  const canvas = canvasAt([below, above], undefined, [10, 10])
  canvas._targetInfo = canvas.findTarget({})
  canvas._activeObject = below
  assert.equal(canvas.findTarget({}).target, above)
})

test('exported SVG escapes ids and gradient colors that try to leave their attribute', () => {
  const breakout = '"/><script>alert(1)</script><g onload="alert(1)" a="'
  const rect = box(0, 0, 10)
  rect.set({
    id: breakout,
    fill: new fabric.Gradient({
      type: 'linear',
      coords: { x1: 0, y1: 0, x2: 1, y2: 0 },
      colorStops: [
        { offset: 0, color: breakout },
        { offset: 1, color: 'blue' }
      ]
    })
  })
  const svg = rect.toSVG()
  assert.match(svg, /<linearGradient/)
  assert.doesNotMatch(svg, /<script/)
  assert.doesNotMatch(svg, /"\s*onload=|<g onload/)
})
