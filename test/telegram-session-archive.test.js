'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { decodeSessions, encodeSessions } = require('../src/lib/telegram-session-archive')

test('Telegram session archive round-trips multiple sessions in one compressed file', () => {
  const sessions = {
    '254712345678': { data: 'packed-session-a', hash: 'hash-a' },
    '15551234567': { data: 'packed-session-b', hash: 'hash-b' }
  }

  assert.deepEqual(decodeSessions(encodeSessions(sessions)), sessions)
})

test('Telegram session archive ignores invalid phone keys and malformed entries', () => {
  const archive = encodeSessions({
    '254712345678': { data: 'valid', hash: 'hash' },
    '../creds': { data: 'invalid-path', hash: 'hash' },
    '15551234567': { data: 42, hash: 'invalid-data' }
  })

  assert.deepEqual(decodeSessions(archive), {
    '254712345678': { data: 'valid', hash: 'hash' }
  })
})
