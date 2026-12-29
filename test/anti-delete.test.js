'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { createAntiDeleteCache, describeMessage, senderLabel } = require('../src/lib/anti-delete')

const msg = (id, message, extra = {}) => ({
  key: { remoteJid: extra.remoteJid || '254700000001@s.whatsapp.net', id, fromMe: false, ...(extra.participant ? { participant: extra.participant } : {}) },
  message,
  pushName: extra.pushName || 'Tester'
})
const tick = () => new Promise((resolve) => setTimeout(resolve, 20))

test('revoke claim returns cached text once, duplicate revoke gets null', () => {
  const cache = createAntiDeleteCache({})
  cache.remember(msg('A1', { conversation: 'secret text' }))
  const entry = cache.claimRevoke({ remoteJid: '254700000001@s.whatsapp.net', id: 'A1' })
  assert.equal(describeMessage(entry).text, 'secret text')
  assert.equal(cache.claimRevoke({ remoteJid: '254700000001@s.whatsapp.net', id: 'A1' }), null)
  assert.equal(cache.claimRevoke({ remoteJid: '254700000001@s.whatsapp.net', id: 'UNKNOWN' }), null)
})

test('media is downloaded proactively and readable after delete', async () => {
  let downloads = 0
  const cache = createAntiDeleteCache({
    downloadMedia: async () => { downloads += 1; return Buffer.from('fake-image-bytes') }
  })
  cache.remember(msg('IMG1', { imageMessage: { caption: 'look', fileLength: 100 } }))
  await tick()
  assert.equal(downloads, 1)
  const entry = cache.claimRevoke({ remoteJid: '254700000001@s.whatsapp.net', id: 'IMG1' })
  assert.equal((await cache.readMedia(entry)).toString(), 'fake-image-bytes')
  assert.equal(describeMessage(entry).text, 'look')
})

test('oversized media is not downloaded; failed download keeps text entry', async () => {
  const cache = createAntiDeleteCache({
    maxMediaItemBytes: 10,
    downloadMedia: async () => { throw new Error('gone') }
  })
  cache.remember(msg('BIG', { videoMessage: { caption: 'big', fileLength: 9999 } }))
  cache.remember(msg('FAIL', { imageMessage: { caption: 'small', fileLength: 5 } }))
  await tick()
  assert.equal(cache.get({ remoteJid: '254700000001@s.whatsapp.net', id: 'BIG' }).mediaState, 'too-large')
  const entry = cache.claimRevoke({ remoteJid: '254700000001@s.whatsapp.net', id: 'FAIL' })
  assert.equal(describeMessage(entry).text, 'small')
  assert.equal(await cache.readMedia(entry), null)
})

test('TTL expiry and message-count bound evict oldest', () => {
  let t = 1000000
  const cache = createAntiDeleteCache({ ttlMs: 1000, maxMessages: 2, now: () => t })
  cache.remember(msg('1', { conversation: 'one' }))
  cache.remember(msg('2', { conversation: 'two' }))
  cache.remember(msg('3', { conversation: 'three' }))
  assert.equal(cache.size(), 2)
  assert.equal(cache.claimRevoke({ remoteJid: '254700000001@s.whatsapp.net', id: '1' }), null)
  t += 2000
  cache.evict()
  assert.equal(cache.size(), 0)
})

test('media byte budget evicts oldest media but keeps entries', async () => {
  const cache = createAntiDeleteCache({
    maxMediaBytes: 10,
    downloadMedia: async () => Buffer.alloc(8)
  })
  cache.remember(msg('M1', { imageMessage: { fileLength: 8 } }))
  await tick()
  cache.remember(msg('M2', { imageMessage: { fileLength: 8 } }))
  await tick()
  assert.ok(cache.mediaBytes() <= 10)
  assert.equal(cache.size(), 2)
})

test('describe covers contact, location, poll, sticker, audio, document', () => {
  assert.match(describeMessage(msg('c', { contactMessage: { displayName: 'Ann', vcard: 'BEGIN:VCARD' } })).text, /Contact: Ann/)
  assert.match(describeMessage(msg('l', { locationMessage: { degreesLatitude: -1.29, degreesLongitude: 36.82, name: 'Nairobi' } })).text, /maps\.google\.com/)
  assert.match(describeMessage(msg('p', { pollCreationMessage: { name: 'Lunch?', options: [{ optionName: 'Yes' }] } })).text, /Poll: Lunch\?/)
  assert.equal(describeMessage(msg('s', { stickerMessage: {} })).kind, 'stickerMessage')
  assert.equal(describeMessage(msg('a', { audioMessage: { ptt: true } })).text, '[voice note]')
  assert.match(describeMessage(msg('d', { documentMessage: { fileName: 'x.pdf' } })).text, /x\.pdf/)
  assert.equal(describeMessage(msg('e', { ephemeralMessage: { message: { conversation: 'temp' } } })).text, 'temp')
  assert.equal(describeMessage(msg('v', { viewOnceMessageV2: { message: { imageMessage: { caption: 'vo' } } } })).text, 'vo')
})

test('sender attribution: group participant, LID resolved and unresolved', () => {
  assert.equal(senderLabel({ remoteJid: '123@g.us', participant: '254711111111@s.whatsapp.net' }, 'Bob'), '+254711111111 (Bob)')
  assert.equal(senderLabel({ remoteJid: '123@g.us', participant: '999@lid', participantPn: '254722222222@s.whatsapp.net' }, ''), '+254722222222')
  assert.match(senderLabel({ remoteJid: '999@lid' }, ''), /hidden id 999/)
})

test('edit updates cached message and reports before/after', () => {
  const cache = createAntiDeleteCache({})
  cache.remember(msg('E1', { conversation: 'before' }))
  const result = cache.updateEdited({ remoteJid: '254700000001@s.whatsapp.net', id: 'E1' }, { conversation: 'after' })
  assert.equal(result.before.text, 'before')
  assert.equal(result.after.text, 'after')
  const entry = cache.claimRevoke({ remoteJid: '254700000001@s.whatsapp.net', id: 'E1' })
  assert.equal(describeMessage(entry).text, 'after')
})

test('disk cache survives restart (new instance, same dir)', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'antidelete-'))
  const first = createAntiDeleteCache({ dir, downloadMedia: async () => Buffer.from('bytes') })
  first.remember(msg('R1', { imageMessage: { caption: 'keep', fileLength: 5 } }))
  await tick()
  await new Promise((resolve) => setTimeout(resolve, 3200)) // persist debounce
  const second = createAntiDeleteCache({ dir })
  const entry = second.claimRevoke({ remoteJid: '254700000001@s.whatsapp.net', id: 'R1' })
  assert.ok(entry)
  assert.equal((await second.readMedia(entry)).toString(), 'bytes')
  fs.rmSync(dir, { recursive: true, force: true })
})

test('.antidelete command: owner-only, status, on/off', async () => {
  const plugin = require('../src/plugins/antiviewonce')
  let enabled = false
  const sent = []
  const socket = { sendMessage: async (jid, payload) => sent.push(payload.text) }
  const config = {
    ownerNumber: '254700000000',
    isAntiDeleteEnabled: () => enabled,
    setAntiDelete: (v) => { enabled = v },
    isAntiViewOnceEnabled: () => false,
    setAntiViewOnce: () => {},
    getViewOnceRecipientJids: () => ['254700000000@s.whatsapp.net']
  }
  const base = { socket, jid: '254700000001@s.whatsapp.net', command: 'antidelete', prefix: '.', config }
  await plugin.execute({ ...base, args: ['on'], isOwner: false, message: { key: { participant: '254700000001@s.whatsapp.net' } } })
  assert.equal(enabled, false)
  assert.match(sent.at(-1), /Only the bot owner/)
  await plugin.execute({ ...base, args: [], isOwner: true, message: { key: { fromMe: true } } })
  assert.match(sent.at(-1), /antidelete is OFF/)
  await plugin.execute({ ...base, args: ['on'], isOwner: true, message: { key: { fromMe: true } } })
  assert.equal(enabled, true)
  assert.match(sent.at(-1), /Anti-delete recovery is ON/)
  await plugin.execute({ ...base, args: ['off'], isOwner: true, message: { key: { fromMe: true } } })
  assert.equal(enabled, false)
})

test('index wiring: proactive cache, revoke/edit, fallback, status cached', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'index.js'), 'utf8')
  assert.match(src, /createAntiDeleteCache/)
  assert.match(src, /claimRevoke\(protocol\.key\)/)
  assert.match(src, /MESSAGE_EDIT/)
  assert.match(src, /media could not be recovered/)
  assert.match(src, /ANTI_DELETE_TTL_HOURS/)
  const media = fs.readFileSync(path.join(__dirname, '..', 'src', 'lib', 'media-recovery.js'), 'utf8')
  assert.match(media, /stickerMessage: 'sticker'/)
  assert.match(media, /reuploadRequest/)
})
