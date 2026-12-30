const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const ts = require('typescript')
const { DOMParser, XMLSerializer } = require('@xmldom/xmldom')
const { sanitizeSvg, nominalSize } = require('../plugin/sanitize')

// Load the browser module, with xmldom standing in for the browser's DOM.
function loadSvg() {
  const source = fs.readFileSync(path.join(__dirname, '..', 'web', 'src', 'svg.ts'), 'utf8')
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 }
  }).outputText
  class BrowserParser {
    parseFromString(text, type) {
      const doc = new DOMParser().parseFromString(text, type)
      doc.querySelector = () => doc.documentElement
      return doc
    }
  }
  const module = { exports: {} }
  new Function('module', 'exports', 'DOMParser', 'XMLSerializer', compiled)(
    module,
    module.exports,
    BrowserParser,
    XMLSerializer
  )
  return module.exports
}

const svg = (attrs) => `<svg xmlns="http://www.w3.org/2000/svg" ${attrs}><path d="M0 0"/></svg>`

test('an uploaded SVG gets a pixel size that the server reads the same way', () => {
  const { withPixelSize, centerAnchor } = loadSvg()
  for (const [attrs, width, height] of [
    ['width="48" height="96"', 48, 96],
    ['width="48px" height="33.333px"', 48, 33.33],
    ['viewBox="0 0 24 24"', 24, 24],
    ['viewBox="0,0,512,256"', 512, 256],
    ['width="100%" height="100%" viewBox="0 0 48 96"', 48, 96],
    ['width="10mm" height="20mm" viewBox="0 0 24 48"', 37.8, 75.59],
    ['width="1in" height="36pt"', 96, 48],
    ['width="96" viewBox="0 0 24 12"', 96, 48],
    ['height="96" viewBox="0 0 24 12"', 192, 96],
    ['width="0" height="0" viewBox="0 0 24 12"', 24, 12],
    ['', 300, 150]
  ]) {
    const out = withPixelSize(svg(attrs))
    assert.deepEqual([out.width, out.height], [width, height], attrs)

    // The size the server stores, which the visual editor then uses.
    const stored = nominalSize(sanitizeSvg(out.svg, { maxBytes: 9999 }))
    assert.ok(Math.abs(stored.width - width) < 0.01, `${attrs}: stored ${stored.width}`)
    assert.ok(Math.abs(stored.height - height) < 0.01, `${attrs}: stored ${stored.height}`)
    const anchor = centerAnchor(out)
    assert.ok(Math.abs(Number(anchor.x) - stored.width / 2) < 0.01, attrs)
    assert.ok(Math.abs(Number(anchor.y) - stored.height / 2) < 0.01, attrs)
  }
})

test('an SVG that already has a pixel size is not rewritten', () => {
  const { withPixelSize } = loadSvg()
  for (const attrs of ['width="48" height="96"', 'width="48px" height="33.333px"']) {
    assert.equal(withPixelSize(svg(attrs)).svg, svg(attrs))
  }
})

test('replacing the image moves the anchor only if the user has not set it', () => {
  const { followCenter } = loadSvg()
  const before = { width: 40, height: 20 }
  const after = { width: 100, height: 60 }

  assert.deepEqual(followCenter({ x: '20', y: '10' }, before, after), { x: '50', y: '30' })
  assert.deepEqual(followCenter({ x: '7', y: '10' }, before, after), { x: '7', y: '10' })
  assert.deepEqual(followCenter({ x: '', y: '' }, before, after), { x: '', y: '' })
})
