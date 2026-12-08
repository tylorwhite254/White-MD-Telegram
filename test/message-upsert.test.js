'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { isPersonalStatus, isStatusMessage, shouldProcessMessageUpsert, statusReadKey } = require('../src/lib/message-upsert')

test('message upserts process normal notify and append messages', () => {
  assert.equal(shouldProcessMessageUpsert('notify', { key: { remoteJid: 'chat@s.whatsapp.net' } }), true)
  assert.equal(shouldProcessMessageUpsert('append', { key: { remoteJid: 'chat@s.whatsapp.net' } }), true)
})

test('status updates are processed regardless of upsert type', () => {
  const status = { key: { remoteJid: 'status@broadcast' } }

  assert.equal(shouldProcessMessageUpsert('notify', status), true)
  assert.equal(shouldProcessMessageUpsert('append', status), true)
  assert.equal(shouldProcessMessageUpsert('prepend', status), true)
})

test('new Baileys personal and group status markers are recognized', () => {
  const personal = { key: { remoteJid: '123@s.whatsapp.net' }, statusKind: 'personal' }
  const group = { key: { remoteJid: '123@g.us' }, statusKind: 'group' }
  const legacyGroup = { key: { remoteJid: '123@g.us' }, isGroupStatus: true }

  assert.equal(isStatusMessage(personal), true)
  assert.equal(isPersonalStatus(personal), true)
  assert.equal(isStatusMessage(group), true)
  assert.equal(isPersonalStatus(group), false)
  assert.equal(isStatusMessage(legacyGroup), true)
  assert.equal(shouldProcessMessageUpsert('prepend', group), true)
})

test('status receipt key requires a message id and poster participant', () => {
  const status = {
    key: { remoteJid: 'status@broadcast', participantAlt: '123@lid', id: 'status-id', fromMe: false }
  }
  assert.deepEqual(statusReadKey(status), {
    remoteJid: 'status@broadcast',
    participantAlt: '123@lid',
    participant: '123@lid',
    id: 'status-id',
    fromMe: false
  })
  assert.equal(statusReadKey({ key: { remoteJid: 'status@broadcast', id: 'missing-poster' } }), null)
  assert.equal(statusReadKey({ key: { remoteJid: 'status@broadcast', participant: '123@s.whatsapp.net', fromMe: true } }), null)
})

test('unsupported upsert types do not process ordinary messages', () => {
  assert.equal(shouldProcessMessageUpsert('prepend', { key: { remoteJid: 'chat@s.whatsapp.net' } }), false)
})
