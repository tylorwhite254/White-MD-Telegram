'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'whitemd-activity-'))
const settingsFile = path.join(tempDir, 'group-settings.json')
process.env.GROUP_SETTINGS_FILE = settingsFile
delete require.cache[require.resolve('../src/lib/group-settings')]
delete require.cache[require.resolve('../src/lib/group-activity')]

const { getGroupSettings } = require('../src/lib/group-settings')
const { flushGroupActivity, getTopMembers, recordGroupMessage } = require('../src/lib/group-activity')

test('group activity counts incoming messages and the command mentions persisted leaders', async () => {
  const groupJid = '120363000000000000@g.us'
  const message = (participant, fromMe = false) => ({
    key: { remoteJid: groupJid, participant, fromMe },
    message: { conversation: 'hello' }
  })

  assert.equal(recordGroupMessage(message('111:2@s.whatsapp.net')), true)
  assert.equal(recordGroupMessage(message('111@s.whatsapp.net')), true)
  assert.equal(recordGroupMessage(message('222@s.whatsapp.net')), true)
  assert.equal(recordGroupMessage(message('333@s.whatsapp.net', true)), false)
  assert.equal(recordGroupMessage({ ...message('444@s.whatsapp.net'), key: { remoteJid: 'person@s.whatsapp.net' } }), false)

  assert.deepEqual(getTopMembers(groupJid), [
    { jid: '111@s.whatsapp.net', count: 2 },
    { jid: '222@s.whatsapp.net', count: 1 }
  ])
  flushGroupActivity()
  assert.deepEqual(getGroupSettings(groupJid).messageCounts, {
    '111@s.whatsapp.net': 2,
    '222@s.whatsapp.net': 1
  })
  const plugin = require('../src/plugins/topmembers')
  const sent = []
  await plugin.execute({
    socket: { sendMessage: async (_jid, payload) => sent.push(payload) },
    jid: groupJid,
    message: { key: { remoteJid: groupJid } }
  })
  assert.match(sent[0].text, /Top active members/)
  assert.deepEqual(sent[0].mentions, ['111@s.whatsapp.net', '222@s.whatsapp.net'])
  assert.ok(fs.existsSync(settingsFile))
  fs.rmSync(tempDir, { recursive: true, force: true })
})
