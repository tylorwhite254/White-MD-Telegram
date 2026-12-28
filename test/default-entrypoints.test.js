const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const root = path.join(__dirname, '..')
test('default supervised startup waits for Telegram setup before loading its manager in every mode', async () => {
  const events = []
  let release
  const setup = new Promise((resolve) => { release = resolve })
  const requireFake = (id) => {
    if (id === 'dotenv') return { config() {} }
    if (id === '../telegram.config.js') return {}
    if (id === './lib/startup-setup') return { askTelegramSetup: () => { events.push('setup'); return setup } }
    if (id === './lib/child-recovery') return {}
    if (id === './lib/supervisor-health') return {}
    if (id === './telegram-manager.js') { events.push('telegram'); return {} }
    throw new Error('Unexpected module ' + id)
  }
  vm.runInNewContext(fs.readFileSync(path.join(root, 'src/start.js'), 'utf8'), { require: requireFake, process: { versions: { node: '22.12.0' }, env: { WHITEMD_SUPERVISED: '1' }, exit() { throw new Error('unexpected exit') } }, console })
  assert.deepEqual(events, ['setup'])
  release(); await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(events, ['setup', 'telegram'])
})
test('panel mode still completes token and user ID setup before loading the bot', async () => {
  const events = []
  let release
  const setup = new Promise((resolve) => { release = resolve })
  const requireFake = (id) => {
    if (id === 'dotenv') return { config() {} }
    if (id === '../telegram.config.js') return {}
    if (id === './lib/startup-setup') return { askTelegramSetup: () => { events.push('setup'); return setup } }
    if (id === './lib/child-recovery') return {}
    if (id === './lib/supervisor-health') return {}
    if (id === './index.js') { events.push('panel'); return {} }
    throw new Error('Unexpected module ' + id)
  }
  vm.runInNewContext(fs.readFileSync(path.join(root, 'src/start.js'), 'utf8'), { require: requireFake, process: { versions: { node: '22.12.0' }, env: { BOT_MODE: 'panel', WHITEMD_SUPERVISED: '1' }, exit() { throw new Error('unexpected exit') } }, console })
  assert.deepEqual(events, ['setup'])
  release(); await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(events, ['setup', 'panel'])
})
test('legacy node index.js also uses the supervised entrypoint', () => {
  let moduleName
  vm.runInNewContext(fs.readFileSync(path.join(root, 'index.js'), 'utf8'), { require: (name) => { moduleName = name } })
  assert.equal(moduleName, './src/start.js')
})
test('package lock contains every direct dependency required by a clean Pterodactyl install', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json')))
  const lock = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json')))
  for (const [name, range] of Object.entries(pkg.dependencies)) {
    assert.equal(lock.packages[''].dependencies[name], range, `${name} is missing from the lock root`)
    assert.ok(lock.packages[`node_modules/${name}`], `${name} has no locked package entry`)
  }
})
test('Pterodactyl egg defaults to Telegram and starts the supervisor', () => {
  const egg = JSON.parse(fs.readFileSync(path.join(root, 'egg-white-md.json')))
  assert.equal(egg.variables.find((v) => v.env_variable === 'BOT_MODE').default_value, 'telegram')
  assert.match(egg.startup, /node src\/start.js/)
})
