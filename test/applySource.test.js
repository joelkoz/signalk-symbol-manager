const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const ts = require('typescript')
const { JSDOM } = require('jsdom')
const fabric = require('fabric')

// Fabric needs a DOM, and a canvas context it can call without drawing anything.
const { window } = new JSDOM('')
const context = new Proxy({}, { get: (o, key) => o[key] ?? (() => ({ width: 0 })) })
window.HTMLCanvasElement.prototype.getContext = () => context
fabric.setEnv({ document: window.document, window, isTouchSupported: false, dispose() {} })
global.DOMParser = window.DOMParser
global.XMLSerializer = window.XMLSerializer

// Load a browser module, and the ones it imports, against the installed Fabric.
const modules = {}
function load(file) {
  if (modules[file]) return modules[file].exports
  const module = (modules[file] = { exports: {} })
  const compiled = ts.transpileModule(fs.readFileSync(`${file}.ts`, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 }
  }).outputText
  const req = (id) => (id.startsWith('.') ? load(path.join(path.dirname(file), id)) : require(id))
  new Function('module', 'exports', 'require', compiled)(module, module.exports, req)
  return module.exports
}
const web = path.join(__dirname, '..', 'web', 'src', 'fabric')
const { applySource } = load(path.join(web, 'applySource'))
const { EditorCanvas, createAnchorMarker, isAnchor } = load(path.join(web, 'helpers'))

const size = { W: 48, H: 48 }
const svg = (attrs, body = '<rect width="10" height="10" stroke-width="0"/>') =>
  `<svg xmlns="http://www.w3.org/2000/svg" ${attrs}>${body}</svg>`

// A 48x48 drawing of one circle, with its anchor at (x, y).
function editor(x, y) {
  const canvas = new EditorCanvas(window.document.createElement('canvas'), {
    renderOnAddRemove: false
  })
  const circle = new fabric.Circle({ left: 4, top: 4, radius: 20 })
  const anchor = createAnchorMarker()
  anchor.set({ left: x, top: y })
  canvas.add(circle, anchor)
  return { canvas, circle, anchor }
}

const position = ({ left, top }) => [left, top]

test('applied source sets the size, and the anchor keeps its place in the image', async () => {
  for (const [attrs, W, H, from, to] of [
    ['width="96" height="96" viewBox="0 0 48 48"', 96, 96, [24, 24], [48, 48]],
    ['width="96" height="24"', 96, 24, [18, 48], [36, 24]],
    ['viewBox="0 0 24 12"', 24, 12, [24, 24], [12, 6]],
    ['width="96" viewBox="0 0 48 48"', 96, 96, [24, 24], [48, 48]],
    ['width="10mm" height="5mm" viewBox="0 0 10 5"', 37.8, 18.9, [24, 24], [18.9, 9.45]],
    ['width="48" height="48" viewBox="-12 -12 72 72"', 48, 48, [7.123, 48], [7.123, 48]]
  ]) {
    const { canvas, anchor } = editor(...from)
    assert.deepEqual(await applySource(canvas, svg(attrs), size), { W, H }, attrs)
    assert.deepEqual(position(anchor), to, attrs)
  }
})

test('applied source replaces the drawing, scaled to its size, under the anchor', async () => {
  for (const attrs of ['width="96" height="96"', 'width="96"']) {
    const { canvas, anchor } = editor(24, 24)
    await applySource(canvas, svg(`${attrs} viewBox="0 0 48 48"`), size)
    const [rect, last, ...others] = canvas.getObjects()
    assert.equal(rect.type, 'rect')
    assert.deepEqual([rect.getScaledWidth(), rect.getScaledHeight()], [20, 20], attrs)
    assert.equal(last, anchor)
    assert.deepEqual(others, [])
  }
})

test('the anchor is right when it is part of a selection', async () => {
  const { canvas, anchor } = editor(24, 24)
  const selection = new fabric.ActiveSelection(canvas.getObjects(), { canvas })
  canvas.setActiveObject(selection)
  assert.notDeepEqual(position(anchor), [24, 24]) // relative to the selection
  await applySource(canvas, svg('width="96" height="96"'), size)
  assert.deepEqual(position(anchor), [48, 48])
  assert.equal(canvas.getActiveObject(), undefined)
})

test('source that cannot be used leaves the drawing as it was', async (t) => {
  const { canvas, circle, anchor } = editor(24, 24)
  const unchanged = () => {
    assert.deepEqual(canvas.getObjects(), [circle, anchor])
    assert.deepEqual(position(anchor), [24, 24])
  }
  await assert.rejects(
    applySource(canvas, svg('width="96" height="96"', '<title>x</title>'), size),
    /no drawable shapes/
  )
  unchanged()

  const rect = fabric.classRegistry.getSVGClass('rect')
  t.mock.method(rect, 'fromElement', () => Promise.reject(new Error('broken image')))
  await assert.rejects(applySource(canvas, svg('width="96" height="96"'), size))
  unchanged()
  assert.equal(canvas.getObjects().filter(isAnchor).length, 1)
})

test('dragging a box around everything selects the shapes, not the anchor', () => {
  const { canvas, circle, anchor } = editor(24, 24)
  const box = { left: -50, top: -50, width: 200, height: 200 }
  for (const o of canvas.getObjects()) o.setCoords()
  assert.deepEqual(fabric.Canvas.prototype.collectObjects.call(canvas, box), [anchor, circle])
  assert.deepEqual(canvas.collectObjects(box), [circle])
})
