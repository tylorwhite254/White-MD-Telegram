'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { messageDeduplicationKey } = require('../src/lib/message-key')

test('message deduplication distinguishes chats and status authors sharing an id', () => {
  const first = messageDeduplicationKey({
    remoteJid: 'status@broadcast',
    participant: '111@s.whatsapp.net',
    id: 'same-id'
  })
  const second = messageDeduplicationKey({
    remoteJid: 'status@broadcast',
    participant: '222@s.whatsapp.net',
    id: 'same-id'
  })
  const otherChat = messageDeduplicationKey({
    remoteJid: '111@s.whatsapp.net',
    id: 'same-id'
  })

  assert.notEqual(first, second)
  assert.notEqual(first, otherChat)
})

test('message deduplication ignores incomplete message keys', () => {
  assert.equal(messageDeduplicationKey({ id: 'missing-chat' }), null)
  assert.equal(messageDeduplicationKey({ remoteJid: 'status@broadcast' }), null)
})
