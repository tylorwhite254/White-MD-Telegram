'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const plugin = require('../src/plugins/autoviewstatus')

function harness(readreceipts = 'all') {
  const replies = []
  let setting
  let privacyCalls = 0
  const socket = {
    async fetchPrivacySettings(force) {
      privacyCalls++
      assert.equal(force, true)
      return { readreceipts }
    },
    async sendMessage(_jid, content) { replies.push(content.text) }
  }
  const config = {
    ownerNumber: '',
    setAutoViewStatus(value) { setting = value }
  }
  const message = { key: { remoteJid: 'owner@s.whatsapp.net', fromMe: true } }
  return {
    run: (args) => plugin.execute({ socket, jid: message.key.remoteJid, args, message, config, prefix: '.' }),
    replies,
    get setting() { return setting },
    get privacyCalls() { return privacyCalls }
  }
}

test('autoviewstatus refuses to enable while WhatsApp read receipts are disabled', async () => {
  const testCase = harness('none')
  await testCase.run(['on'])

  assert.equal(testCase.setting, undefined)
  assert.match(testCase.replies[0], /\.readreceipts all/)
  assert.equal(testCase.privacyCalls, 1)
})

test('autoviewstatus enables when WhatsApp read receipts are enabled', async () => {
  const testCase = harness('all')
  await testCase.run(['on'])

  assert.equal(testCase.setting, true)
  assert.match(testCase.replies[0], /Autoviewstatus is now ON/)
})

test('autoviewstatus can be disabled without changing WhatsApp privacy settings', async () => {
  const testCase = harness('none')
  await testCase.run(['off'])

  assert.equal(testCase.setting, false)
  assert.equal(testCase.privacyCalls, 0)
})
