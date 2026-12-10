'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const plugin = require('../src/plugins/autoviewstatus')

function context(args, config = {}) {
  const sent = []
  const updates = []
  const jid = 'owner@s.whatsapp.net'
  return {
    sent,
    updates,
    input: {
      socket: { sendMessage: async (_jid, payload) => sent.push(payload.text) },
      jid,
      args,
      prefix: '.',
      message: { key: { remoteJid: jid, fromMe: true } },
      config: {
        ownerNumber: '',
        setAutoViewStatus: (enabled) => updates.push(['view', enabled]),
        setAutoLikeStatus: (enabled) => updates.push(['react', enabled]),
        ...config
      }
    }
  }
}

test('autostatus react on/off toggles the existing auto-like setting', async () => {
  const ctx = context(['react', 'on'])
  await plugin.execute(ctx.input)
  assert.deepEqual(ctx.updates, [['react', true]])
  assert.match(ctx.sent[0], /Status reactions are now ON/)
})

test('autostatus on/off still toggles automatic views', async () => {
  const ctx = context(['off'])
  await plugin.execute(ctx.input)
  assert.deepEqual(ctx.updates, [['view', false]])
  assert.match(ctx.sent[0], /Autoviewstatus is now OFF/)
})

test('autostatus with no arguments reports current view and reaction settings', async () => {
  const ctx = context([], {
    isAutoViewStatusEnabled: () => true,
    isAutoLikeStatusEnabled: () => false
  })
  await plugin.execute(ctx.input)
  assert.match(ctx.sent[0], /Auto status view: ON/)
  assert.match(ctx.sent[0], /Status reactions: OFF/)
})
