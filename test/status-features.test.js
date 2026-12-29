'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { createStatusAutomation, normalizeStatusEmoji } = require('../src/lib/status-automation')
const { isFreshStatus, statusReadKey } = require('../src/lib/message-upsert')
const { findViewOnce } = require('../src/lib/view-once')
const { containsViewOnce } = require('../src/lib/media-recovery')
const statusEmojiPlugin = require('../src/plugins/statusemoji')
const autoLikePlugin = require('../src/plugins/autolikestatus')
const antiViewOncePlugin = require('../src/plugins/antiviewonce')

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

test('status emoji normalization keeps one real emoji, rejects text', () => {
  assert.equal(normalizeStatusEmoji('🔥'), '🔥')
  assert.equal(normalizeStatusEmoji('❤️'), '❤️')
  assert.equal(normalizeStatusEmoji('👍🏽'), '👍🏽')
  assert.equal(normalizeStatusEmoji('🔥🔥'), '🔥')
  assert.equal(normalizeStatusEmoji('fire'), '')
  assert.equal(normalizeStatusEmoji('123'), '')
  assert.equal(normalizeStatusEmoji(''), '')
})

test('a burst of statuses is batched for views, none dropped', async () => {
  const batches = []
  const auto = createStatusAutomation({
    flushViews: async (keys) => batches.push(keys.map((k) => k.id)),
    react: async () => {},
    viewDelayMs: 10,
    reactGapMs: 1
  })
  for (let i = 0; i < 5; i++) {
    auto.enqueueView({ remoteJid: 'status@broadcast', participant: `25470000000${i}@s.whatsapp.net`, id: `S${i}` })
  }
  // Duplicate delivery of the same status is ignored.
  auto.enqueueView({ remoteJid: 'status@broadcast', participant: '254700000000@s.whatsapp.net', id: 'S0' })
  await sleep(40)
  assert.deepEqual(batches, [['S0', 'S1', 'S2', 'S3', 'S4']])
})

test('every status gets a reaction, spaced out and deduped', async () => {
  const reacted = []
  const auto = createStatusAutomation({
    flushViews: async () => {},
    react: async ({ key }) => reacted.push(key.id),
    viewDelayMs: 5,
    reactGapMs: 5
  })
  const poster = '254712345678@s.whatsapp.net'
  for (let i = 0; i < 3; i++) {
    auto.enqueueReaction({ key: { remoteJid: 'status@broadcast', participant: poster, id: `R${i}` }, poster })
  }
  auto.enqueueReaction({ key: { remoteJid: 'status@broadcast', participant: poster, id: 'R0' }, poster })
  await sleep(60)
  assert.deepEqual(reacted, ['R0', 'R1', 'R2'])
})

test('status work pauses while rate-limited instead of being dropped', async () => {
  let quiet = true
  const viewed = []
  const auto = createStatusAutomation({
    flushViews: async (keys) => viewed.push(...keys.map((k) => k.id)),
    react: async () => {},
    isQuiet: () => quiet,
    viewDelayMs: 5,
    quietRetryMs: 15,
    reactGapMs: 1
  })
  auto.enqueueView({ remoteJid: 'status@broadcast', participant: '254712345678@s.whatsapp.net', id: 'Q1' })
  await sleep(25)
  assert.deepEqual(viewed, [])
  quiet = false
  await sleep(40)
  assert.deepEqual(viewed, ['Q1'])
})

test('only fresh statuses are automated, receipt key carries the poster', () => {
  const now = Date.now()
  assert.equal(isFreshStatus({ messageTimestamp: Math.floor(now / 1000) }, now), true)
  assert.equal(isFreshStatus({ messageTimestamp: Math.floor(now / 1000) - 25 * 3600 }, now), false)
  assert.equal(isFreshStatus({}, now), true)
  const key = statusReadKey({ key: { remoteJid: 'status@broadcast', id: 'X', participantAlt: '254712345678@s.whatsapp.net' } })
  assert.equal(key.participant, '254712345678@s.whatsapp.net')
})

test('view-once detection covers wrappers, flags and disappearing chats', () => {
  assert.ok(findViewOnce({ viewOnceMessage: { message: { imageMessage: {} } } }))
  assert.ok(findViewOnce({ ephemeralMessage: { message: { viewOnceMessageV2: { message: { videoMessage: {} } } } } }))
  assert.ok(containsViewOnce({ audioMessage: { viewOnce: true, ptt: true } }))
  assert.equal(containsViewOnce({ imageMessage: {} }), false)
})

function pluginContext(plugin, args, config = {}) {
  const sent = []
  const jid = '254712345678@s.whatsapp.net'
  return {
    sent,
    input: {
      socket: { sendMessage: async (_jid, payload) => sent.push(payload.text) },
      jid,
      args,
      prefix: '.',
      command: plugin.command[0],
      message: { key: { remoteJid: jid, participant: jid, fromMe: false } },
      isOwner: true,
      config: { ownerNumber: '', isOwner: true, ...config }
    }
  }
}

test('.statusemoji saves the emoji and turns reactions on', async () => {
  let saved = ''
  let react = false
  const ctx = pluginContext(statusEmojiPlugin, ['🔥'], {
    getStatusEmoji: () => saved || '❤️',
    setStatusEmoji: (emoji) => { saved = emoji; return emoji },
    setAutoLikeStatus: (enabled) => { react = enabled },
    isAutoLikeStatusEnabled: () => react
  })
  await statusEmojiPlugin.execute(ctx.input)
  assert.equal(saved, '🔥')
  assert.equal(react, true)
  assert.match(ctx.sent[0], /status reactions are ON/)
})

test('.statusemoji rejects plain text instead of saving a broken reaction', async () => {
  let saved = null
  const ctx = pluginContext(statusEmojiPlugin, ['fire'], {
    getStatusEmoji: () => '❤️',
    setStatusEmoji: (emoji) => { saved = emoji; return emoji }
  })
  await statusEmojiPlugin.execute(ctx.input)
  assert.equal(saved, null)
  assert.match(ctx.sent[0], /not an emoji/)
})

test('.autolikestatus on reports the saved emoji, not the env default', async () => {
  const ctx = pluginContext(autoLikePlugin, ['on'], {
    getStatusEmoji: () => '🔥',
    setAutoLikeStatus: () => {},
    isAutoLikeStatusEnabled: () => true
  })
  await autoLikePlugin.execute(ctx.input)
  assert.match(ctx.sent[0], /react to incoming statuses with 🔥/)
})

test('.antiviewonce on says saved media goes to the deployer private chat', async () => {
  const ctx = pluginContext(antiViewOncePlugin, ['on'], {
    setAntiViewOnce: () => {},
    isAntiViewOnceEnabled: () => true,
    getViewOnceRecipientJids: () => ['254700000001@s.whatsapp.net', '254712345678@s.whatsapp.net']
  })
  await antiViewOncePlugin.execute(ctx.input)
  assert.match(ctx.sent[0], /Automatic view-once forwarding is ON/)
  assert.match(ctx.sent[0], /deployer's private chat/)
  assert.match(ctx.sent[0], /\+254700000001/)
  assert.match(ctx.sent[0], /\+254712345678/)
})

test('index wires the queue, owner-inbox fallback and fresh-status check', () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/index.js'), 'utf8')
  assert.ok(source.includes('createStatusAutomation'))
  assert.ok(source.includes('statusAutomation.enqueueView(readKey)'))
  assert.ok(source.includes('statusAutomation.enqueueReaction'))
  assert.ok(!source.includes('statusLikeThrottle'))
  assert.ok(!source.includes('statusReadThrottle'))
  assert.ok(source.includes('isFreshStatus(message)'))
  // Saved view-once always reaches the deployer's private chat, plus
  // OWNER_NUMBER when different, and is never dropped silently.
  assert.ok(source.includes('viewOnceRecipientJids'))
  assert.ok(source.includes('deployerJid()'))
  assert.ok(source.includes('getViewOnceRecipientJids: viewOnceRecipientJids'))
  assert.ok(source.includes('Promise.allSettled(recipients.map'))
  // View-once download can request a re-upload and retries once.
  assert.ok(source.includes('downloadViewOnce(found, { message, socket, logger })'))
})

test('status reactions retry after a transient failure instead of being lost', async () => {
  let calls = 0
  const reacted = []
  const auto = createStatusAutomation({
    flushViews: async () => {},
    react: async ({ key }) => { calls += 1; if (calls === 1) throw new Error('socket reconnecting'); reacted.push(key.id) },
    viewDelayMs: 5,
    reactGapMs: 1,
    retryDelayMs: 5
  })
  const poster = '254712345678@s.whatsapp.net'
  auto.enqueueReaction({ key: { remoteJid: 'status@broadcast', participant: poster, id: 'RETRY1' }, poster })
  await sleep(80)
  assert.deepEqual(reacted, ['RETRY1'])
})

test('status views requeue when the socket is down, then drain', async () => {
  let down = true
  const viewed = []
  const auto = createStatusAutomation({
    flushViews: async (keys) => { if (down) throw new Error('not connected'); viewed.push(...keys.map((k) => k.id)) },
    react: async () => {},
    viewDelayMs: 5,
    reactGapMs: 1,
    retryDelayMs: 10
  })
  auto.enqueueView({ remoteJid: 'status@broadcast', participant: '254712345678@s.whatsapp.net', id: 'V-RETRY' })
  await sleep(25)
  assert.deepEqual(viewed, [])
  down = false
  await sleep(60)
  assert.deepEqual(viewed, ['V-RETRY'])
})

test('index resolves LID posters for status views and shields the watchdog', () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/index.js'), 'utf8')
  // View receipt participant resolved LID -> phone number.
  assert.ok(source.includes('readKey.participant = message.key.participantPn'))
  // Status reactions never count toward send-failure reconnects.
  assert.ok(source.includes("const optionalTraffic = jid === 'status@broadcast' || Boolean(content?.react)"))
  // Status decrypt stubs do not look like session desync.
  assert.ok(source.includes('if (isStatusMessage(message)) return'))
  // Visible status logs for the user.
  assert.ok(source.includes('[STATUS] Marked'))
  assert.ok(source.includes('[STATUS] Reacted'))
})
