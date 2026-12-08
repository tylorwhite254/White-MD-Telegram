'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const animePlugin = require('../src/plugins/anime-gen')
const bananaPlugin = require('../src/plugins/bananagen2')
const textPlugin = require('../src/plugins/text2img')
const txt2imgPlugin = require('../src/plugins/txt2img')
const { safeErrorMessage } = require('../src/lib/ai-image-provider')

function context(args) {
  const sent = []
  const jid = 'test@s.whatsapp.net'
  return {
    sent,
    jid,
    args,
    socket: { sendMessage: async (_jid, payload) => sent.push(payload) },
    message: { key: { remoteJid: jid } },
    prefix: '.'
  }
}

test('anime-gen requests a generated image using a configured key and prompt', async () => {
  const originalFetch = global.fetch
  const originalKey = process.env.NEOXR_API_KEY
  process.env.NEOXR_API_KEY = 'test-neoxr-key'
  let requested
  global.fetch = async (url) => {
    requested = new URL(url)
    return Response.json({ status: true, data: { url: 'https://images.example/anime.png' } })
  }
  const ctx = context(['a', 'bright', 'anime', 'fox'])
  try {
    await animePlugin.execute(ctx)
  } finally {
    global.fetch = originalFetch
    if (originalKey === undefined) delete process.env.NEOXR_API_KEY
    else process.env.NEOXR_API_KEY = originalKey
  }
  assert.equal(requested.pathname, '/api/ai-anime')
  assert.equal(requested.searchParams.get('q'), 'a bright anime fox')
  assert.equal(requested.searchParams.get('apikey'), 'test-neoxr-key')
  assert.equal(ctx.sent.at(-1).image.url, 'https://images.example/anime.png')
})

test('text2img extracts the Firefly result', async () => {
  const originalFetch = global.fetch
  const originalKey = process.env.FIREFLY_API_KEY
  process.env.FIREFLY_API_KEY = 'test-firefly-secret'
  let requested
  global.fetch = async (url) => {
    requested = new URL(url)
    return Response.json({ data: { data: { output_url: 'https://images.example/generated.jpg' } } })
  }
  const ctx = context(['a', 'snowy', 'forest'])
  try {
    await textPlugin.execute(ctx)
  } finally {
    global.fetch = originalFetch
    if (originalKey === undefined) delete process.env.FIREFLY_API_KEY
    else process.env.FIREFLY_API_KEY = originalKey
  }
  assert.equal(requested.pathname, '/api/deepai')
  assert.equal(requested.searchParams.get('prompt'), 'a snowy forest')
  assert.equal(requested.searchParams.get('apikey'), 'test-firefly-secret')
  assert.equal(ctx.sent.at(-1).image.url, 'https://images.example/generated.jpg')
})

test('bananagen2 posts a prompt to YuuLabs and sends the generated image', async () => {
  const originalFetch = global.fetch
  let requested
  global.fetch = async (url, options) => {
    requested = { url: String(url), options }
    return Response.json({ status: true, result: { url: 'https://images.example/yuu.png' } })
  }
  const ctx = context(['a', 'silver', 'robot'])
  try {
    await bananaPlugin.execute(ctx)
  } finally {
    global.fetch = originalFetch
  }
  assert.equal(requested.url, 'https://api.yuulabs.web.id/api/ai/flux-img')
  assert.equal(requested.options.method, 'POST')
  assert.deepEqual(JSON.parse(requested.options.body), { message: 'a silver robot', ratio: '1:1' })
  assert.equal(ctx.sent.at(-1).image.url, 'https://images.example/yuu.png')
})

test('txt2img applies a valid style and rejects unknown styles', async () => {
  const originalFetch = global.fetch
  const originalKey = process.env.NEOXR_API_KEY
  process.env.NEOXR_API_KEY = 'test-neoxr-key'
  let requested
  global.fetch = async (url) => {
    requested = new URL(url)
    return Response.json({ data: { url: 'https://images.example/styled.png' } })
  }
  const ctx = context(['a', 'red', 'fox', '|', 'anime'])
  try {
    await txt2imgPlugin.execute(ctx)
    const invalid = context(['red', 'fox', '|', 'unknown'])
    await txt2imgPlugin.execute(invalid)
    assert.match(invalid.sent[0].text, /Unknown style/)
    assert.equal(requested.searchParams.get('prompt'), 'a red fox, anime style')
    assert.equal(ctx.sent.at(-1).image.url, 'https://images.example/styled.png')
  } finally {
    global.fetch = originalFetch
    if (originalKey === undefined) delete process.env.NEOXR_API_KEY
    else process.env.NEOXR_API_KEY = originalKey
  }
})

test('image providers reject non-HTTPS generated URLs', async () => {
  const originalFetch = global.fetch
  const originalKey = process.env.NEOXR_API_KEY
  const originalConsoleError = console.error
  process.env.NEOXR_API_KEY = 'test-key'
  console.error = () => {}
  global.fetch = async () => Response.json({ status: true, data: { url: 'http://127.0.0.1/image.png' } })
  const ctx = context(['anime', 'fox'])
  try {
    await animePlugin.execute(ctx)
  } finally {
    global.fetch = originalFetch
    console.error = originalConsoleError
    if (originalKey === undefined) delete process.env.NEOXR_API_KEY
    else process.env.NEOXR_API_KEY = originalKey
  }
  assert.match(ctx.sent.at(-1).text, /non-HTTPS/)
})

test('provider errors redact API keys and user prompts before logging or replying', () => {
  assert.equal(
    safeErrorMessage(new Error('request failed: https://example.test/?apikey=private-key&prompt=private-prompt')),
    'request failed: https://example.test/?apikey=[redacted]&prompt=[redacted]'
  )
})
