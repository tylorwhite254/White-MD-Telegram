'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const plugin = require('../src/plugins/add-function')
const { installPlugin, normalizeSource, testPluginSource } = require('../src/lib/plugin-installer')

function makeContext({ args = [], command = 'addplugin', config = {}, fromMe = true } = {}) {
  const sent = []
  const jid = 'owner@s.whatsapp.net'
  return {
    sent,
    context: {
      socket: { sendMessage: async (_jid, payload) => sent.push(payload.text) },
      jid,
      message: { key: { remoteJid: jid, fromMe } },
      args,
      command,
      config: { ownerNumber: '12345', listCustomFunctions: () => [], ...config },
      prefix: '.',
      text: ''
    }
  }
}

test('addplugin is registered as an alias and duplicate names are left untouched', async () => {
  assert.ok(plugin.command.includes('addplugin'))
  let installs = 0
  const ctx = makeContext({
    args: ['existing'],
    config: {
      isCommandRegistered: (name) => name === 'existing',
      addCustomFunction: async () => { installs += 1 }
    }
  })

  await plugin.execute(ctx.context)

  assert.equal(installs, 0)
  assert.match(ctx.sent.at(-1), /Plugin already exists: \.existing/)
})

test('addplugin denies non-owners before accessing the installer', async () => {
  let installs = 0
  const ctx = makeContext({
    args: ['hello'],
    fromMe: false,
    config: { addCustomFunction: async () => { installs += 1 } }
  })
  ctx.context.message.key.remoteJid = '98765@s.whatsapp.net'

  await plugin.execute(ctx.context)

  assert.equal(installs, 0)
  assert.match(ctx.sent[0], /Only the WhiteMD Beta owner/)
})

test('installer rejects collisions in plugin aliases without writing the plugin', async (t) => {
  const root = path.resolve(__dirname, '..')
  const customPluginDir = fs.mkdtempSync(path.join(os.tmpdir(), 'white-md-addplugin-'))
  t.after(() => fs.rmSync(customPluginDir, { recursive: true, force: true }))

  await assert.rejects(
    installPlugin(
      `module.exports = { command: 'sample', aliases: ['occupied'], execute: async () => {} }`,
      'sample',
      {
        root,
        customPluginDir,
        rejectDuplicates: true,
        isCommandRegistered: (name) => name === 'occupied'
      }
    ),
    /Plugin already exists: occupied/
  )
  assert.deepEqual(fs.readdirSync(customPluginDir), [])
})

test('plugin installer adapts ES-module default exports and accepts legacy handlers', async () => {
  const source = normalizeSource('export default { command: "hello", handler: async () => {} }')
  assert.match(source, /module\.exports =/)
  const tested = await testPluginSource(source, 'hello', { root: path.resolve(__dirname, '..') })
  assert.ok(tested.report.commands.includes('hello'))
})
