const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const ts = require('typescript')

function loadSvg() {
  const source = fs.readFileSync(path.join(__dirname, '..', 'web', 'src', 'svg.ts'), 'utf8')
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 }
  }).outputText
  const module = { exports: {} }
  new Function('module', 'exports', compiled)(module, module.exports)
  return module.exports
}

test('an uploaded symbol is anchored at its center', () => {
  const { centerAnchor } = loadSvg()

  assert.deepEqual(centerAnchor({ width: 48, height: 96 }), { x: '24', y: '48' })
  assert.deepEqual(centerAnchor({ width: 37, height: 33.333 }), { x: '18.5', y: '16.67' })
})

test('the anchor stays empty when the size is unknown', () => {
  const { centerAnchor } = loadSvg()

  assert.deepEqual(centerAnchor(null), { x: '', y: '' })
})
