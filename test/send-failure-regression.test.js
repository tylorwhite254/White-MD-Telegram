'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { isSupportedImageBuffer, fetchValidatedImage } = require('../src/lib/menu-image')
const { sendFailureAction } = require('../src/lib/stability')

const indexSource = fs.readFileSync(path.join(__dirname, '..', 'src', 'index.js'), 'utf8')

test('send-failure path uses consecutiveSendFailures (no ReferenceError shorthand)', () => {
  assert.doesNotMatch(indexSource, /sendFailureAction\(\{\s*consecutiveFailures,/)
  assert.match(indexSource, /consecutiveFailures: consecutiveSendFailures/)
  // The action itself still forces reconnect at threshold.
  assert.equal(sendFailureAction({ consecutiveFailures: 5 }), 'force-reconnect')
})

test('image validation accepts JPEG/PNG/WebP/GIF and rejects HTML/AVIF junk', () => {
  assert.equal(isSupportedImageBuffer(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0])), true)
  assert.equal(isSupportedImageBuffer(Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(8)])), true)
  assert.equal(isSupportedImageBuffer(Buffer.from('RIFFxxxxWEBPVP8 ')), true)
  assert.equal(isSupportedImageBuffer(Buffer.from('GIF89a123456')), true)
  assert.equal(isSupportedImageBuffer(Buffer.from('<html>not an image</html>')), false)
  assert.equal(isSupportedImageBuffer(Buffer.from('....ftypavif....')), false)
  assert.equal(isSupportedImageBuffer(null), false)
})

test('fetchValidatedImage rejects unsupported remote image', async () => {
  const fetchImpl = async () => ({ ok: true, arrayBuffer: async () => Buffer.from('<html>oops</html>') })
  await assert.rejects(() => fetchValidatedImage('https://example.com/x.jpeg', { fetchImpl }), /Unsupported image format/)
  const okFetch = async () => ({ ok: true, arrayBuffer: async () => Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]) })
  assert.equal(isSupportedImageBuffer(await fetchValidatedImage('https://example.com/x.jpg', { fetchImpl: okFetch })), true)
})

test('startup notice and menu header validate images with text/local fallback', () => {
  assert.match(indexSource, /Startup notice media failed; sending text notice/)
  assert.match(indexSource, /fetchValidatedImage\(media\.image\.url\)/)
  assert.match(indexSource, /isSupportedImageBuffer\(custom\)/)
})

test('socket timeouts and early half-open probe are wired', () => {
  assert.match(indexSource, /defaultQueryTimeoutMs: Number\(process\.env\.DEFAULT_QUERY_TIMEOUT_MS \|\| 60000\)/)
  assert.match(indexSource, /connectTimeoutMs: Number\(process\.env\.CONNECT_TIMEOUT_MS \|\| 60000\)/)
  assert.match(indexSource, /EARLY_PROBE_AFTER_MS/)
  assert.match(indexSource, /half-initialised connection/)
})
