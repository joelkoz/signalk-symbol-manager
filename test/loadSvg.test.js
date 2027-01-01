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
  const req = (id) => (id.startsWith('./') ? load(`${id.slice(2)}.ts`) : require(id))
  new Function('module', 'exports', 'require', compiled)(module, module.exports, req)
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

// Loads the SVG as the editor does after an upload, and as it does for a symbol that is
// already in the library. A loop in Fabric never gives control back, so a limit on the
// number of shapes ends it: without one, a failure here would fill the memory.
async function loadClipped(body) {
  const stored = wrap(body)
  const results = []
  for (const svg of [sanitizeSvg(stored, { maxBytes: 100000 }).svg, stored]) {
    let shapes = 0
    fabric.classRegistry.setSVGClass(
      { fromElement: (...args) => {
        if (++shapes > 100) throw new Error('endless loop')
        return fabric.Rect.fromElement(...args)
      } },
      'rect'
    )
    try {
      results.push((await loadSvgObjects(svg)).objects)
    } finally {
      fabric.classRegistry.setSVGClass(fabric.Rect, 'rect')
    }
  }
  assert.deepEqual(results[0].map(clipWidths), results[1].map(clipWidths))
  await assertClipsSurviveSaves(results[0], body)
  return results[0]
}

// What is saved has every clip path, with a reference to it, and opens the same.
async function assertClipsSurviveSaves(objects, body) {
  const placed = (all) => all.map((o) => clipCenters(o, o.calcTransformMatrix()))
  let current = objects
  for (let save = 0; save < 3; save++) {
    const svg = sanitizeSvg(wrap(current.map((o) => o.toSVG()).join('')), { maxBytes: 1e6 }).svg
    const ids = Array.from(svg.matchAll(/<clipPath id="([^"]+)"/g), ([, id]) => id)
    const references = Array.from(svg.matchAll(/clip-path="url\(#([^)]+)\)"/g), ([, id]) => id)
    assert.deepEqual(references.sort(), ids.sort(), body)
    const all = Array.from(svg.matchAll(/ id="([^"]+)"/g), ([, id]) => id)
    for (const id of ids) assert.equal(all.filter((other) => other === id).length, 1, `${id}: ${body}`)
    current = (await loadSvgObjects(svg)).objects
    assert.deepEqual(current.map(clipWidths), objects.map(clipWidths), body)
    placed(current).forEach((centers, i) => near(centers, placed(objects)[i], body, 0.01))
  }
}

// The width of every clip path that applies to the object, from the inside out.
const clipWidths = ({ clipPath }) => (clipPath ? [clipPath.width, ...clipWidths(clipPath)] : [])

// The center of every one. Fabric places a clip path relative to the center of what it clips.
const clipCenters = ({ clipPath }, outer) => {
  if (!clipPath) return []
  const matrix = fabric.util.multiplyTransformMatrices(outer, clipPath.calcTransformMatrix())
  return [...matrix.slice(4), ...clipCenters(clipPath, matrix)]
}

const clipPath = (id, width, attributes = '', shapeAttributes = '') =>
  `<clipPath id="${id}" ${attributes}><rect width="${width}" height="9" ${shapeAttributes}/></clipPath>`
const clippedBy = (id) => `clip-path="url(#${id})"`
const shape = (attributes = '') => `<rect width="20" height="20" ${attributes}/>`

test('a clip path that refers to itself does not hang the editor', async () => {
  const cases = [
    clipPath('a', 9, '', clippedBy('a')),
    clipPath('a', 9, clippedBy('a')),
    clipPath('a', 9, '', `clip-path="url('#a')"`),
    clipPath('a', 9, '', 'style="fill: red; clip-path: url(#a)"'),
    '<style>.c { fill: red; clip-path: url(#a) }</style>' + clipPath('a', 9, '', 'class="c"'),
    '<style>/* all */ rect { clip-path: url(#a) }</style>' + clipPath('a', 9),
    `<clipPath id="a"><g ${clippedBy('a')}><rect width="9" height="9"/></g></clipPath>`,
    // Fabric takes the last one with the id.
    clipPath('a', 5) + clipPath('a', 9, '', clippedBy('a')),
    // Without the comment, the two halves would be a clip-path.
    `<style>.x { clip-path: none } g rect { cl//**/* */ip-path: url(#a) }</style>${clipPath('a', 9)}`
  ]
  for (const body of cases) {
    const objects = await loadClipped(body + shape(clippedBy('a')))
    assert.deepEqual(objects.map(clipWidths), [[9]], body)
  }
})

test('clip paths that refer to each other do not hang the editor', async () => {
  const two = await loadClipped(
    clipPath('a', 9, clippedBy('b')) + clipPath('b', 8, clippedBy('a')) + shape(clippedBy('a'))
  )
  assert.deepEqual(two.map(clipWidths), [[9, 8]])
  const three = await loadClipped(
    clipPath('a', 9, clippedBy('b')) + clipPath('b', 8, clippedBy('c')) +
      clipPath('c', 7, 'style="clip-path: url(#a)"') + shape(clippedBy('b'))
  )
  assert.deepEqual(three.map(clipWidths), [[8, 7]])
  const onTheShapes = await loadClipped(
    clipPath('a', 9, '', clippedBy('b')) + clipPath('b', 8, '', clippedBy('a')) + shape(clippedBy('a'))
  )
  assert.deepEqual(onTheShapes.map(clipWidths), [[9, 8]])
})

test('an id that is missing or used twice does not hide a loop', async () => {
  const cases = [
    `<clipPath><rect width="9" height="9" ${clippedBy('null')}/></clipPath>${shape(clippedBy('null'))}`,
    `<use id="x" href="#s"/>${clipPath('a', 9)}<g id="x" ${clippedBy('a')}>${shape()}<use href="#x"/></g>` +
      `<defs>${shape('id="s"')}</defs>`,
    clipPath('a', 5, '', clippedBy('a')) + `<g id="x">${clipPath('a', 9)}</g><use href="#x"/>` +
      shape(clippedBy('a'))
  ]
  for (const body of cases) await loadClipped(body)
  // A <use> takes a shape out of its <clipPath>, into a group with the same clip path.
  const used = await loadClipped(
    `<clipPath id="b">${shape(`id="s" ${clippedBy('a')}`)}</clipPath>${clipPath('a', 9)}` +
      `<g ${clippedBy('a')}><use href="#s"/></g>`
  )
  assert.deepEqual(used.map(clipWidths), [[9, 9]])
})

test('circular <use> and gradient references do not stop a symbol from opening', async () => {
  const cases = [
    // body, clip paths of the objects
    [`${clipPath('a', 9)}<g id="u" ${clippedBy('a')}>${shape()}<use href="#u"/></g>`, [[9]]],
    [`<clipPath id="a"><use href="#s"/></clipPath>${shape(`id="s" ${clippedBy('a')}`)}`, [[]]],
    [`${shape(`id="s" ${clippedBy('a')}`)}<clipPath id="a"><use href="#s"/></clipPath>`, [[]]],
    ['<g id="x"><use href="#y"/></g><g id="y"><use href="#x"/></g>' + shape(), [[]]],
    // The <use> after a circular one is still drawn.
    [`<g id="u"><use href="#u"/></g><defs>${shape('id="s"')}</defs><use href="#s"/>`, [[]]],
    ['<linearGradient id="g" xmlns:xlink="http://www.w3.org/1999/xlink" xlink:href="#h"/>' +
      '<linearGradient id="h" xmlns:xlink="http://www.w3.org/1999/xlink" xlink:href="#g"/>' +
      shape('fill="url(#g)"'), [[]]]
  ]
  for (const [body, expected] of cases) {
    assert.deepEqual((await loadClipped(body)).map(clipWidths), expected, body)
  }
})

test('valid clip paths still apply, nested ones too', async () => {
  const a = clipPath('a', 9)
  const b = clipPath('b', 8)
  const cases = [
    [a + shape(clippedBy('a')), [[9]]],
    [a + shape('style="fill: red; clip-path: url(#a); stroke: blue"'), [[9]]],
    [`<style>.c { clip-path: url(#a); fill: red }</style>${a}${shape('class="c"')}`, [[9]]],
    [a + shape(clippedBy('a')) + shape(clippedBy('a')), [[9], [9]]],
    [clipPath('a', 9, clippedBy('b')) + b + shape(clippedBy('a')), [[9, 8]]],
    [`${a}${b}<g ${clippedBy('a')}>${shape(clippedBy('b'))}${shape()}</g>`, [[8, 9], [9]]],
    // The same clip path on a shape and the group around it is not circular.
    [`${a}<g ${clippedBy('a')}>${shape(clippedBy('a'))}</g>`, [[9, 9]]],
    [`${a}${b}<g ${clippedBy('b')}><g ${clippedBy('a')}>${shape(clippedBy('a'))}</g></g>`, [[9, 9, 8]]],
    [`${a}<defs>${shape(`id="s" ${clippedBy('a')}`)}</defs><g ${clippedBy('a')}><use href="#s"/></g>`, [[9, 9]]],
    // An empty clip-path has no effect.
    [`${a}<g ${clippedBy('a')}><g clip-path="">${shape(clippedBy('a'))}</g></g>`, [[9, 9]]],
    [`${a}<g ${clippedBy('a')}><g style="clip-path:">${shape(clippedBy('a'))}</g></g>`, [[9, 9]]],
    // A clip path on the shape in a clip path
    [clipPath('a', 9, '', clippedBy('b')) + b + shape(clippedBy('a')), [[9, 8]]],
    [clipPath('a', 9, '', clippedBy('b')) + clipPath('b', 8, '', clippedBy('c')) +
      clipPath('c', 7) + `<g ${clippedBy('d')}>${shape(clippedBy('a'))}</g>` + clipPath('d', 6), [[9, 8, 7, 6]]],
    [`${a}${clipPath('b', 8, '', clippedBy('a'))}<g id="p" ${clippedBy('a')}>${shape(clippedBy('b'))}</g>` +
      '<use href="#p"/>', [[8, 9, 9], [8, 9, 9]]],
    // Fabric can't clip the <svg> itself, and ignores a style for it.
    [`<style>svg { clip-path: url(#a) }</style>${a}${shape()}${shape(clippedBy('a'))}`, [[], [9]]],
    // Fabric ignores the first rule in an @media block, and reads one that is not closed.
    [`<style>@media print { .c { clip-path: url(#a) } }</style>${a}${shape('class="c"')}`, [[]]],
    [`<style>.d { fill: red } .c { clip-path: url(#a)</style>${a}${shape('class="c"')}`, [[9]]],
    // Nothing to clip with
    [`<clipPath id="a"/>${shape(clippedBy('a'))}${shape(clippedBy('none'))}`, [[], []]]
  ]
  for (const [body, expected] of cases) {
    assert.deepEqual((await loadClipped(body)).map(clipWidths), expected, body)
  }
  const [red] = await loadClipped(a + shape('style="fill: red; clip-path: url(#a); stroke: blue"'))
  assert.deepEqual([red.fill, red.stroke], ['red', 'blue'])
})

test('a clip path that is a <path> keeps the clip path inside it in place', async () => {
  const path = (id, d, attributes = '') => `<clipPath id="${id}"><path d="${d}" ${attributes}/></clipPath>`
  const clipped = shape(clippedBy('a'))
  const cases = [
    [path('a', 'M5 5H30V30H5Z', clippedBy('b')) + clipPath('b', 8) + clipped, [[25, 8]]],
    [path('a', 'M5 5H30V30H5Z', `transform="rotate(20) scale(-1 2)" ${clippedBy('b')}`) +
      path('b', 'M15 2H45V40H15Z', clippedBy('c')) + path('c', 'M1 7L9 3L12 30Z') + clipped, [[25, 30, 11]]],
    [clipPath('a', 9, '', clippedBy('b')) + path('b', 'M15 2H45V40H15Z') + clipped, [[9, 30]]],
    // How Cairo and Illustrator write them
    [`${path('a', 'M5 5H30V30H5Z')}${path('b', 'M15 2H45V40H15Z')}` +
      `<g ${clippedBy('a')}><g ${clippedBy('b')}>${shape()}</g></g>`, [[30, 25]]],
    [`<defs><path id="s" d="M5 5H30V30H5Z"/></defs>${path('b', 'M15 2H45V40H15Z')}` +
      `<clipPath id="a" ${clippedBy('b')}><use href="#s"/></clipPath>${clipped}`, [[25, 30]]]
  ]
  for (const [body, expected] of cases) {
    assert.deepEqual((await loadClipped(body)).map(clipWidths), expected, body)
  }
})

test('an SVG with clip paths that would be lost does not load', async () => {
  const two = '<clipPath id="a"><rect width="5" height="9"/><rect x="6" width="3" height="9"/></clipPath>'
  const b = clipPath('b', 8)
  for (const body of [
    `${two}${b}<g ${clippedBy('b')}>${shape(clippedBy('a'))}</g>`,
    two.replace('<rect', `<rect ${clippedBy('b')}`) + b + shape(clippedBy('a')),
    two.replace('<clipPath', `<clipPath ${clippedBy('b')}`) + b + shape(clippedBy('a'))
  ]) {
    await assert.rejects(loadSvgObjects(wrap(body)), /several shapes/, body)
  }
  await assert.rejects(
    loadSvgObjects(
      wrap(clipPath('a', 9, clippedBy('b'), clippedBy('c')) + b + clipPath('c', 7) + shape(clippedBy('a')))
    ),
    /both have a clip path/
  )
  const inside = two + clipPath('b', 8, clippedBy('a')) + shape(clippedBy('b'))
  assert.deepEqual((await loadClipped(inside)).map(clipWidths), [[8, 10]])
})

test('a file that is not a whole SVG does not load as an empty drawing', async () => {
  const whole = wrap(shape())
  for (const svg of ['', ' ', whole.slice(0, -10), '<html><body>Log in</body></html>', 'nonsense']) {
    await assert.rejects(loadSvgObjects(svg), /not a valid SVG/, svg)
  }
  assert.deepEqual((await loadSvgObjects(wrap(''))).objects, [])
})

test('a shape does not keep an id that a saved clip path could get', async () => {
  const nested = clipPath('a', 9, '', clippedBy('b')) + clipPath('b', 8) + shape(clippedBy('a'))
  for (const prefix of ['INNER_CLIPPATH_', 'CLIPPATH_']) {
    const { objects } = await loadSvgObjects(wrap(shape(`id="${prefix}12"`) + nested + shape('id="mine"')))
    assert.deepEqual(objects.map(({ id }) => id).filter(Boolean), ['mine'])
  }
})

test('text in a clip path stays where it is, and keeps its own clip path', async () => {
  const text = (attributes) => `<clipPath id="a"><text x="3" y="20" ${attributes}>Hello</text></clipPath>`
  const cases = [
    [text(''), [[40]]],
    [text('transform="translate(5 2) rotate(30) scale(2 1)"'), [[40]]],
    [text(`transform="rotate(30)" ${clippedBy('b')}`) + clipPath('b', 8), [[40, 8]]]
  ]
  for (const [body, expected] of cases) {
    assert.deepEqual((await loadClipped(body + shape(clippedBy('a')))).map(clipWidths), expected, body)
  }
})

test('the same clip path in two nested groups applies where each group is', async () => {
  const [object] = await loadClipped(
    clipPath('a', 9) +
      `<g ${clippedBy('a')}><g transform="translate(4 3)" ${clippedBy('a')}>${shape()}</g></g>`
  )
  near(clipCenters(object, object.calcTransformMatrix()), [8.5, 7.5, 4.5, 4.5], 'clip paths')
})

test('a clip path on the shape in a clip path follows the transforms of that shape', async () => {
  const [object] = await loadClipped(
    clipPath('a', 9, 'transform="translate(1 2)"', `transform="scale(2)" ${clippedBy('b')}`) +
      clipPath('b', 8, 'transform="translate(3 0)"', `transform="translate(0 5)" ${clippedBy('c')}`) +
      clipPath('c', 7) + shape(clippedBy('a'))
  )
  // a: 1 + 2 * 4.5; b: 1 + 2 * (3 + 4); c: 1 + 2 * (3 + 3.5)
  near(clipCenters(object, object.calcTransformMatrix()), [10, 11, 15, 21, 14, 21], 'clip paths')

  // The same, with c on the <clipPath> b: it follows a, but not the shape in b.
  const [chain] = await loadClipped(
    clipPath('a', 9, 'transform="translate(1 2)"', `transform="scale(2)" ${clippedBy('b')}`) +
      clipPath('b', 8, clippedBy('c'), 'transform="translate(0 5)"') +
      clipPath('c', 7) + shape(clippedBy('a'))
  )
  near(clipCenters(chain, chain.calcTransformMatrix()), [10, 11, 9, 21, 8, 11], 'chain')

  // The same transforms, in styles
  const [styled] = await loadClipped(
    '<style>#a { transform: translate(1 2) } .scaled { fill: red; transform: scale(2) }</style>' +
      clipPath('a', 9, '', `class="scaled" ${clippedBy('b')}`) +
      clipPath('b', 8, 'style="transform: translate(3 0)"', `style="transform: translate(0 5)" ${clippedBy('c')}`) +
      clipPath('c', 7) + shape(clippedBy('a'))
  )
  near(clipCenters(styled, styled.calcTransformMatrix()), [10, 11, 15, 21, 14, 21], 'in styles')
})

test('a long chain of clip paths does not take longer than its length', async () => {
  const length = 90
  let body = shape(clippedBy('c0'))
  for (let i = 0; i < length; i++) {
    const next = i < length - 1 ? clippedBy(`c${i + 1}`) : ''
    body += i % 2
      ? clipPath(`c${i}`, 9, next)
      : clipPath(`c${i}`, 9, '', `transform="translate(1 0)" ${next}`)
  }
  const start = process.cpuUsage()
  const [object] = await loadClipped(body)
  assert.equal(clipWidths(object).length, length)
  // Seconds, when it also follows the clip paths that Fabric doesn't use
  assert.ok(process.cpuUsage(start).user < 2e6, 'too slow')
})

test('styles for an id still apply to a clip path, and to an id that is used twice', async () => {
  const text = await loadClipped(
    '<style>#a { font-size: 30px }</style><clipPath id="a"><text>Hello</text></clipPath>' +
      shape(clippedBy('a'))
  )
  assert.deepEqual(text.map(clipWidths), [[75]])
  const twice = await loadClipped(
    `<style>g #k { fill: red }</style><g>${shape('id="k"')}${shape('id="k"')}</g><use href="#k"/>`
  )
  assert.deepEqual(twice.slice(0, 2).map(({ fill }) => fill), ['red', 'red'])
})
