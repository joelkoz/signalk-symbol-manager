const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const ts = require('typescript')
const { JSDOM } = require('jsdom')
const fabric = require('fabric')
const { sanitizeSvg } = require('../plugin/sanitize')

// Fabric needs a DOM to parse an SVG, and a canvas to measure text. jsdom has the
// first; for the second, every character is half an em wide, and a "!" a bit less.
const { window } = new JSDOM('')
window.HTMLCanvasElement.prototype.getContext = () => ({
  measureText(text) {
    const ems = Array.from(text, (c) => (c === '!' ? 0.495 : 0.5)).reduce((a, b) => a + b, 0)
    return { width: ems * parseFloat(/([\d.]+)px/.exec(this.font)[1]) }
  },
  save() {},
  restore() {},
  setTransform() {},
  scale() {}
})
fabric.setEnv({ document: window.document, window, isTouchSupported: false, dispose() {} })

function load(name) {
  const file = path.join(__dirname, '..', 'web', 'src', 'fabric', name)
  const compiled = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 }
  }).outputText
  const module = { exports: {} }
  new Function('module', 'exports', 'require', compiled)(module, module.exports, require)
  return module.exports
}
load('helpers.ts') // sets the editor's default origin
const fabricFromElement = fabric.classRegistry.getSVGClass('text').fromElement.bind(fabric.FabricText)
const { loadSvgObjects } = load('loadSvg.ts')

const wrap = (body) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 48 48">${body}</svg>`

const loadOne = async (body) => {
  const { objects } = await loadSvgObjects(wrap(body))
  assert.equal(objects.length, 1)
  return objects[0]
}

// What the server stores after a save, and the editor opens again.
const saved = (object) =>
  sanitizeSvg(wrap(object.toSVG()), { maxBytes: 100000 }).svg

const near = (actual, expected, what, tolerance = 0.001) => {
  assert.equal(actual.length, expected.length, what)
  actual.forEach((n, i) =>
    assert.ok(Math.abs(n - expected[i]) < tolerance, `${what}: ${actual} is not ${expected}`)
  )
}

async function assertStable(object, saves = 5) {
  const { text } = object
  const matrix = object.calcTransformMatrix()
  const first = saved(object)
  for (let i = 0; i < saves; i++) {
    const { objects } = await loadSvgObjects(saved(object))
    assert.equal(objects.length, 1)
    object = objects[0]
    assert.equal(object.text, text)
    near(object.calcTransformMatrix(), matrix, `position after save ${i + 1}`)
  }
  assert.equal(saved(object), first)
  return object
}

const label = (text, options) =>
  new fabric.IText(text, {
    left: 24,
    top: 24,
    originX: 'center',
    originY: 'center',
    fontSize: 12,
    fontFamily: 'sans-serif',
    ...options
  })

test('a text label stays where it is when it is opened and saved again', async () => {
  await assertStable(label('Hello'))
})

test('a rotated, stretched, skewed or mirrored label stays where it is', async () => {
  await assertStable(label('Hello', { angle: 30 }))
  await assertStable(label('Hello', { angle: -75, scaleX: 2, scaleY: 0.5 }))
  await assertStable(label('Hello', { angle: 10, skewX: 20 }))
  await assertStable(label('Hello', { scaleX: -1 }))
})

test('a label with several lines keeps its lines, spacing and alignment', async () => {
  await assertStable(label('One\nThree\nSix'))
  await assertStable(label('One\n\nThree', { angle: 45, scaleY: 1.5 }))
  await assertStable(label('One\n\nThree\nSix', { lineHeight: 1.4 }))
  for (const textAlign of ['center', 'right']) {
    const reloaded = await assertStable(label('One\nThree\nSix', { textAlign }))
    assert.equal(reloaded.textAlign, textAlign)
  }
})

test('spaces in a label are kept', async () => {
  await assertStable(label('  a  b '))
})

test('a label inside an imported group stays where it is', async () => {
  const group = new fabric.Group([
    new fabric.Rect({ left: 0, top: 0, width: 10, height: 10, strokeWidth: 0 }),
    label('Hello', { angle: 20 })
  ])
  group.set({ scaleX: 0.5, scaleY: 0.5, left: 12, top: 9 })
  const before = group.getObjects()[1].calcTransformMatrix()
  const { objects } = await loadSvgObjects(saved(group))
  near(objects[1].calcTransformMatrix(), before, 'position')
})

test('a label in an imported file stays where the import puts it', async () => {
  const { objects, options } = await loadSvgObjects(
    wrap('<rect width="9" height="9"/><g transform="rotate(20)"><text font-size="10">' +
      '<tspan x="4" y="20">Hello</tspan></text></g>')
  )
  const group = fabric.util.groupSVGElements(objects, options)
  group.scale(0.4)
  group.set({ left: 24, top: 24, originX: 'center', originY: 'center' })
  const before = group.getObjects()[1].calcTransformMatrix()
  const reloaded = (await loadSvgObjects(saved(group))).objects[1]
  near(reloaded.calcTransformMatrix(), before, 'position')
  await assertStable(reloaded)
})

test('a gradient fill stays in place on the label', async () => {
  const fill = new fabric.Gradient({
    type: 'linear',
    coords: { x1: 0, y1: 0, x2: 30, y2: 0 },
    colorStops: [{ offset: 0, color: 'red' }, { offset: 1, color: 'blue' }]
  })
  const start = ({ width, height, fill: g }) => [
    g.offsetX + g.coords.x1 * g.gradientTransform[0] + g.gradientTransform[4] - width / 2,
    g.offsetY + g.coords.y1 * g.gradientTransform[3] + g.gradientTransform[5] - height / 2
  ]
  const once = (await loadSvgObjects(saved(label('Hello', { fill })))).objects[0]
  const twice = (await loadSvgObjects(saved(once))).objects[0]
  near(start(once), [-15, -once.height / 2], 'gradient start')
  near(start(twice), start(once), 'gradient start after another save')
})

test('the thickness of an underline does not grow', async () => {
  for (const scaleY of [1, 2, -0.5]) {
    const reloaded = await assertStable(label('Hello', { underline: true, scaleY }))
    near([reloaded.textDecorationThickness], [66.667], `thickness at scale ${scaleY}`, 0.01)
  }
  const thick = await loadOne(
    '<text x="4" y="20" font-size="12" style="text-decoration: underline; text-decoration-thickness: 3px">Hello</text>'
  )
  near([thick.textDecorationThickness], [250], 'a thickness in pixels')
  // In text from other programs, the percentage is of the font size, whatever the scale.
  const scaled = await loadOne(
    '<text font-size="100" transform="scale(0.1)" style="text-decoration: underline; text-decoration-thickness: 10%">Hello</text>'
  )
  near([scaled.textDecorationThickness], [100], 'a percentage from another program')
  await assertStable(scaled)
})

test('text from other programs that is placed by its <text> loads as Fabric loads it', async () => {
  const texts = [
    '<text x="4" y="20" font-size="12">Hello</text>',
    '<g transform="translate(3 4) rotate(30)"><text x="4" y="20" transform="scale(2)">Hello</text></g>',
    '<text x="24" y="20" dx="2" text-anchor="middle" font-size="12">Hello</text>',
    '<text x="4" y="20" font-size="12">Hello <tspan font-weight="bold">there</tspan></text>',
    '<text x="4" y="20" font-size="12"><tspan font-weight="bold">Hello</tspan></text>',
    '<text x="4" y="20" font-size="12"><tspan x="4">Hello</tspan></text>'
  ]
  for (const body of texts) {
    const ours = await loadOne(body)
    const doc = new window.DOMParser().parseFromString(wrap(body), 'text/xml')
    const plain = await fabricFromElement(doc.querySelector('text'), {})
    const center = plain._findCenterFromElement()
    const { x, y } = plain.transformMatrix ? center.transform(plain.transformMatrix) : center
    near(ours.calcTransformMatrix().slice(4), [x, y], body)
    assert.equal(ours.text, plain.text)
    // From the first save on, it is Fabric's own format.
    await assertStable(ours)
  }
})

// Where the baseline of the first line starts, in the coordinates of the label.
const baseline = (object) => {
  const { x, y } = object.getCenterPoint()
  return [x - object.width / 2, y - object.height / 2 + 1.13 * 0.778 * object.fontSize]
}

test('text from other programs that is placed by its <tspan>s loads where they are', async () => {
  // Figma
  const figma = await loadOne(
    '<text xml:space="preserve" style="white-space: pre" font-size="10">' +
      '<tspan x="9" y="20">One</tspan><tspan x="4" y="32">Three</tspan></text>'
  )
  assert.equal(figma.text, 'One\nThree')
  assert.equal(figma.textAlign, 'center')
  near(baseline(figma), [4, 20], 'Figma')
  near([figma.getHeightOfLine(0)], [12], 'line spacing')
  await assertStable(figma)

  // Inkscape
  const inkscape = await loadOne(
    '<text xml:space="preserve" x="24" y="20" font-size="10" text-anchor="middle">' +
      '<tspan x="24" y="20">One</tspan><tspan x="24" y="32.5">Three</tspan></text>'
  )
  assert.equal(inkscape.text, 'One\nThree')
  assert.equal(inkscape.textAlign, 'center')
  near(baseline(inkscape), [11.5, 20], 'Inkscape')
  await assertStable(inkscape)

  // Indented by hand, with a bold word in the line
  const indented = await loadOne(`<text font-size="10">
    <!-- a note -->
    <tspan x="4" y="20">Hello
      <tspan font-weight="bold">there</tspan></tspan>
  </text>`)
  assert.equal(indented.text, 'Hello there')
  near(baseline(indented), [4, 20], 'indented')
  await assertStable(indented)
})

test('the lines of text from other programs are told apart from pieces of one line', async () => {
  const cases = [
    // body of the <text>, expected text, expected line spacing
    ['<tspan x="4" y="20">Hello</tspan> <tspan font-weight="bold">World</tspan>', 'Hello World'],
    ['<tspan x="4" y="20">Dive</tspan>\n  <tspan x="30" y="20">Flag</tspan>', 'Dive Flag'],
    ['<tspan x="4" y="20">V</tspan><tspan x="10" y="23" font-size="6">max</tspan>', 'Vmax'],
    ['<tspan x="4" y="20">H</tspan><tspan y="23">2</tspan><tspan y="20">O</tspan>', 'H2O'],
    ['<tspan x="4" y="20">x</tspan><tspan dy="-4">2</tspan><tspan dy="4">y</tspan>', 'x2y'],
    ['<tspan x="4" y="20">up</tspan><tspan x="4" y="8">ward</tspan>', 'upward'],
    ['<tspan x="4" y="20">One</tspan>\n  <tspan x="4" dy="12">Two</tspan>', 'One\nTwo', 12],
    ['<tspan x="4" y="17" dy="3">One</tspan><tspan x="4" y="29" dy="3">Two</tspan>', 'One\nTwo', 12],
    ['<tspan x="4" y="20" dy="0em">One</tspan><tspan x="4" y="20" dy="1.2em">Two</tspan>', 'One\nTwo', 12]
  ]
  for (const placedByText of ['', ' x="4" y="20"']) {
    for (const space of ['', ' xml:space="preserve"']) {
      for (const [body, expected, spacing] of cases) {
        const object = await loadOne(`<text font-size="10"${placedByText}${space}>${body}</text>`)
        assert.equal(object.text, expected, body)
        near(baseline(object), [4, 20], body)
        if (spacing) near([object.getHeightOfLine(0)], [spacing], body)
        await assertStable(object)
      }
    }
  }
})

// The baseline of every line that the object is saved with.
const baselines = (object) => {
  const { y } = object.getCenterPoint()
  return [...object.toSVG().matchAll(/<tspan [^>]*>/g)].map(([span]) => {
    const number = (name) => Number(new RegExp(` ${name}="([^"]*)"`).exec(span)?.[1] ?? 0)
    return y + number('y') + number('dy')
  })
}

test('lines that are not evenly spaced stay where they are', async () => {
  const spaced = (ys) => ys.map((y) => `<tspan x="5" y="${y}">Line</tspan>`).join('')
  for (const ys of [[10, 20, 34], [10, 22, 40], [10, 17.3, 40, 48.21, 61], [10, 20, 2000, 2015]]) {
    const object = await loadOne(`<text font-size="10">${spaced(ys)}</text>`)
    assert.equal(object.text, ys.map(() => 'Line').join('\n'))
    near(baselines(object), ys, 'as loaded')
    near(baselines(await assertStable(object)), ys, 'after saving')
  }
})

test('lines of nearly the same width keep their alignment', async () => {
  for (const textAlign of ['center', 'right']) {
    const reloaded = await assertStable(label('aaaa\naaa!', { textAlign, fontSize: 40 }))
    assert.equal(reloaded.textAlign, textAlign)
  }
})

test('nonsense in the numbers does not stop a symbol from opening', async () => {
  const texts = [
    '<text x="4" y="20"><tspan x="auto" y="20">A</tspan></text>',
    '<text x="auto" y="20"><tspan x="4" y="20">A</tspan><tspan x="4" y="none">B</tspan></text>',
    '<text><tspan x="4" y="20">A</tspan><tspan x="4" y="1e999">B</tspan></text>'
  ]
  for (const body of texts) {
    const object = await loadOne(body)
    assert.ok(object.calcTransformMatrix().every(Number.isFinite), body)
  }
  // Fabric itself can't place this one, but the rest of the symbol still has to load.
  await loadOne('<text font-size="0"><tspan x="4" y="20">A</tspan><tspan x="4" y="40">B</tspan></text>')
  const { objects } = await loadSvgObjects(
    wrap('<rect width="9" height="9"/><text font-size="0"><tspan x="0" y="0">A</tspan><tspan x="0" y="0">B</tspan></text>')
  )
  assert.equal(objects[0].type, 'rect')
  // Would be millions of empty lines, which Fabric takes minutes over.
  const far = await loadOne(
    '<text font-size="10"><tspan x="4" y="0">A</tspan><tspan x="4" y="10">B</tspan>' +
      '<tspan x="4" y="1e12">C</tspan></text>'
  )
  assert.equal(far.text, 'A\nB\nC')
})
