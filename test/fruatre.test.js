'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const plugin = require('../src/plugins/fruatre')

test('Fruatre command registers every endpoint included in the announcement', () => {
  assert.equal(Object.keys(plugin.ENDPOINTS).length, 78)
  assert.equal(plugin.ENDPOINTS['ai/deepchat'], 'POST')
  assert.equal(plugin.ENDPOINTS['manga/shinigami-search'], 'GET')
  assert.equal(plugin.ENDPOINTS['internet/pagespeed'], 'POST')
  assert.equal(plugin.ENDPOINTS['stalker/zzz'], 'POST')
})

test('Fruatre GET routes receive JSON fields as encoded query parameters', async () => {
  const originalFetch = global.fetch
  const sent = []
  global.fetch = async (url, options) => {
    sent.push({ url: String(url), options })
    return new Response('{"ok":true}', { status: 200 })
  }
  const replies = []
  try {
    await plugin.execute({
      socket: { sendMessage: async (_jid, payload) => replies.push(payload.text) },
      jid: 'test@s.whatsapp.net',
      args: ['manga/shinigami-search', '{"query":"one piece"}']
    })
  } finally {
    global.fetch = originalFetch
  }
  assert.equal(sent.length, 1)
  assert.equal(sent[0].url, 'https://api.fruatre.my.id/api/manga/shinigami-search?query=one+piece')
  assert.equal(sent[0].options.method, 'GET')
  assert.match(replies[0], /"ok": true/)
})

test('Fruatre POST routes send the supplied object as JSON', async () => {
  const originalFetch = global.fetch
  const sent = []
  global.fetch = async (url, options) => {
    sent.push({ url: String(url), options })
    return new Response('{"answer":"hello"}', { status: 200 })
  }
  try {
    await plugin.execute({
      socket: { sendMessage: async () => {} },
      jid: 'test@s.whatsapp.net',
      args: ['ai/deepchat', '{"message":"hello"}']
    })
  } finally {
    global.fetch = originalFetch
  }
  assert.equal(sent[0].url, 'https://api.fruatre.my.id/api/ai/deepchat')
  assert.equal(sent[0].options.method, 'POST')
  assert.equal(sent[0].options.headers['content-type'], 'application/json')
  assert.deepEqual(JSON.parse(sent[0].options.body), { message: 'hello' })
})

test('Fruatre command rejects unknown routes without making a request', async () => {
  const originalFetch = global.fetch
  let fetched = false
  global.fetch = async () => {
    fetched = true
    throw new Error('unexpected network request')
  }
  const replies = []
  try {
    await plugin.execute({
      socket: { sendMessage: async (_jid, payload) => replies.push(payload.text) },
      jid: 'test@s.whatsapp.net',
      args: ['https://example.com/']
    })
  } finally {
    global.fetch = originalFetch
  }
  assert.equal(fetched, false)
  assert.match(replies[0], /Unknown Fruatre route/)
})
