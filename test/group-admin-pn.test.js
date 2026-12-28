'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { groupAccess } = require('../src/lib/group-admin')

test('bot admin is detected when Baileys exposes its phone identity as pn', async () => {
  const socket = {
    user: { id: '99112233@lid', pn: '254700000001@s.whatsapp.net' },
    groupMetadata: async () => ({
      participants: [{ id: '254700000001@s.whatsapp.net', admin: 'admin' }]
    })
  }
  const access = await groupAccess({
    socket,
    jid: 'group@g.us',
    message: { key: { remoteJid: 'group@g.us', participant: '254700000002@s.whatsapp.net' } },
    config: {}
  })

  assert.equal(access.botIsAdmin, true)
})
