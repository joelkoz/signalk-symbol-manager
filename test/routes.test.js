'use strict'
const { test, beforeEach, afterEach } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const { builtinModules } = require('node:module')
const os = require('node:os')
const path = require('node:path')
const { SymbolStore } = require('../plugin/store')
const { SymbolService } = require('../plugin/service')
const { registerManagerApi } = require('../plugin/routes')

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>'

let dir
let store
let handlers

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'symmgr-routes-'))
  store = new SymbolStore(dir)
  const service = new SymbolService(store, {
    defaultNamespace: 'custom',
    maxSvgBytes: 256 * 1024
  })
  // Stands in for the router Signal K Server passes to registerWithRouter().
  handlers = new Map()
  const router = {}
  for (const method of ['get', 'post', 'put', 'delete']) {
    router[method] = (route, handler) => handlers.set(`${method} ${route}`, handler)
  }
  registerManagerApi(router, () => service, () => {})
})

afterEach(() => {
  store.close()
  fs.rmSync(dir, { recursive: true, force: true })
})

// Call a route the way the server does, with the JSON body already parsed.
const call = (route, { params = {}, body } = {}) =>
  new Promise((resolve) => {
    const res = {
      statusCode: 200,
      headersSent: false,
      status(code) {
        this.statusCode = code
        return this
      },
      json(value) {
        resolve({ status: this.statusCode, body: value })
      }
    }
    handlers.get(route)({ params, body }, res)
  })

test('the manager API creates, reads, updates, duplicates and deletes a symbol', async () => {
  const made = await call('post /api/symbols', {
    body: { name: 'Flag', alias: ['custom:flag'], svg: SVG }
  })
  assert.equal(made.status, 201)
  const params = { ref: made.body.uuid }

  assert.equal((await call('get /api/symbols')).body.length, 1)
  assert.equal((await call('get /api/symbols/:ref', { params })).body.name, 'Flag')
  const changed = await call('put /api/symbols/:ref', { params, body: { name: 'New' } })
  assert.equal(changed.body.name, 'New')
  const copy = await call('post /api/symbols/:ref/duplicate', {
    params,
    body: { alias: ['custom:copy'] }
  })
  assert.equal(copy.status, 201)
  assert.deepEqual((await call('delete /api/symbols/:ref', { params })).body, {
    deleted: made.body.uuid
  })
  assert.equal((await call('get /api/symbols')).body.length, 1)
})

test('the manager API reports invalid input and serves config, templates and sanitize', async () => {
  assert.equal((await call('post /api/symbols', { body: {} })).status, 400)
  assert.equal((await call('get /api/config')).body.defaultNamespace, 'custom')
  assert.equal((await call('get /api/templates')).status, 200)
  const clean = await call('post /api/sanitize', {
    body: { svg: SVG.replace('/>', '><script>x</script></svg>') }
  })
  assert.equal(clean.status, 200)
  assert.match(clean.body.svg, /<svg/)
  assert.doesNotMatch(clean.body.svg, /script/)
})

test('the plugin only loads packages it declares as dependencies', () => {
  const { dependencies } = require('../package.json')
  const out = path.join(__dirname, '..', 'plugin')
  for (const file of fs.readdirSync(out).filter((f) => f.endsWith('.js'))) {
    const code = fs.readFileSync(path.join(out, file), 'utf8')
    for (const [, name] of code.matchAll(/require\("([^"]+)"\)/g)) {
      if (name.startsWith('.') || name.startsWith('node:') || builtinModules.includes(name)) continue
      assert.ok(name in dependencies, `${file} loads undeclared package ${name}`)
    }
  }
})
