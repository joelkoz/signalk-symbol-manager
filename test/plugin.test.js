'use strict'
const { test, beforeEach, afterEach } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const createPlugin = require('../plugin')
const { SymbolStore } = require('../plugin/store')
const { SymbolService } = require('../plugin/service')

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>'

let dir
let app
let plugin
let providers

// Mimics how Signal K Server handles resource providers: it un-registers the
// plugin's providers on every stop, before calling the plugin's own stop().
const serverStop = () => {
  providers.clear()
  plugin.stop()
}

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'symmgr-plugin-'))
  providers = new Map()
  app = {
    routes: [],
    getDataDirPath: () => dir,
    error: () => {},
    setPluginStatus: () => {},
    registerResourceProvider: (p) => providers.set(p.type, p.methods),
    get: (route) => app.routes.push(route)
  }
  plugin = createPlugin(app)
})

afterEach(() => {
  plugin.stop()
  fs.rmSync(dir, { recursive: true, force: true })
})

test('symbols are still served after the plugin is stopped and started again', async () => {
  const store = new SymbolStore(dir)
  new SymbolService(store, { defaultNamespace: 'custom', maxSvgBytes: 256 * 1024 }).create({
    name: 'Marina',
    alias: ['fsk:marina'],
    svg: SVG
  })
  store.close()
  const served = async () =>
    Object.values(await providers.get('symbols').listResources({})).map((s) => s.alias)

  plugin.start({})
  assert.deepEqual(await served(), [['fsk:marina']])

  // What the server does when the user saves the plugin's settings.
  serverStop()
  assert.equal(providers.has('symbols'), false)
  plugin.start({ maxSvgKb: 300 })

  assert.ok(providers.has('symbols'), 'symbols provider was not registered again')
  assert.deepEqual(await served(), [['fsk:marina']])
})

test('the public asset route is added only once across restarts', () => {
  plugin.start({})
  const routes = app.routes.length
  assert.ok(routes > 0)
  serverStop()
  plugin.start({})
  assert.equal(app.routes.length, routes)
})
