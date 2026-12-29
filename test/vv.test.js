'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { findViewOnce, findContextInfo, quotedMessageKey, isExpiredMediaError, downloadViewOnce, buildPayload } = require('../src/lib/view-once')
const vvPlugin = require('../src/plugins/vv')

const poster = '254712345678@s.whatsapp.net'
const quotedImage = { viewOnceMessageV2: { message: { imageMessage: { url: 'https://mmg.whatsapp.net/expired', mediaKey: 'k', caption: 'hi' } } } }

function vvMessage(quoted = quotedImage) {
  return {
    key: { remoteJid: poster, id: 'CMD1', fromMe: true },
    message: {
      extendedTextMessage: {
        text: '.vv',
        contextInfo: { stanzaId: 'VO1', participant: poster, remoteJid: poster, quotedMessage: quoted }
      }
    }
  }
}

test('.vv quoted extraction covers caption replies and wrappers', () => {
  // .vv sent as an image caption replying to view-once
  const caption = findContextInfo({ imageMessage: { caption: '.vv', contextInfo: { stanzaId: 'A', quotedMessage: quotedImage } } })
  assert.ok(caption.quotedMessage)
  // deviceSentMessage wrapper (sent from a linked device)
  const device = findContextInfo({ deviceSentMessage: { message: { extendedTextMessage: { text: '.vv', contextInfo: { stanzaId: 'B', quotedMessage: quotedImage } } } } })
  assert.ok(device.quotedMessage)
  assert.ok(findViewOnce(quotedImage, { requireFlag: false }))
  assert.equal(findViewOnce({ conversation: 'hello' }, { requireFlag: false }), null)
})

test('quotedMessageKey rebuilds the key Baileys needs for re-upload', () => {
  const key = quotedMessageKey({ stanzaId: 'VO1', participant: poster, remoteJid: poster }, poster, '254700000001@s.whatsapp.net')
  assert.deepEqual(key, { remoteJid: poster, id: 'VO1', participant: poster, fromMe: false })
  assert.equal(quotedMessageKey({}, poster), null)
  assert.equal(quotedMessageKey({ stanzaId: 'X', participant: '254700000001:3@s.whatsapp.net' }, poster, '254700000001@s.whatsapp.net').fromMe, true)
})

test('downloadViewOnce uses re-upload request, falls back to stream, retries', async () => {
  const found = findViewOnce(quotedImage, { requireFlag: false })
  const socket = { updateMediaMessage: async () => {} }
  const message = { key: { remoteJid: poster, id: 'VO1', participant: poster }, message: quotedImage }

  // Expired URL: Baileys re-upload path succeeds.
  let seenReupload = null
  const baileysOk = {
    downloadMediaMessage: async (msg, type, opts, ctx) => { seenReupload = ctx.reuploadRequest; return Buffer.from('img') },
    downloadContentFromMessage: async () => { throw new Error('should not stream') }
  }
  assert.equal((await downloadViewOnce(found, { message, socket, baileys: baileysOk })).toString(), 'img')
  assert.equal(seenReupload, socket.updateMediaMessage)

  // Re-upload path fails, stream fallback succeeds.
  const baileysStream = {
    downloadMediaMessage: async () => { throw new Error('reupload refused') },
    downloadContentFromMessage: async () => (async function* () { yield Buffer.from('str'); yield Buffer.from('eam') })()
  }
  assert.equal((await downloadViewOnce(found, { message, socket, baileys: baileysStream })).toString(), 'stream')

  // Both fail once, retry succeeds; expired error is preserved when all fail.
  let calls = 0
  const baileysFlaky = {
    downloadMediaMessage: async () => { calls += 1; if (calls === 1) throw Object.assign(new Error('404'), { output: { statusCode: 404 } }); return Buffer.from('ok') },
    downloadContentFromMessage: async () => { throw new Error('stream dead') }
  }
  assert.equal((await downloadViewOnce(found, { message, socket, baileys: baileysFlaky, retries: 1, retryDelayMs: 1 })).toString(), 'ok')

  const baileysDead = {
    downloadMediaMessage: async () => { throw Object.assign(new Error('media expired'), { output: { statusCode: 410 } }) },
    downloadContentFromMessage: async () => { throw new Error('stream dead') }
  }
  await assert.rejects(
    downloadViewOnce(found, { message, socket, baileys: baileysDead }),
    (error) => isExpiredMediaError(error)
  )
  assert.equal(isExpiredMediaError(new Error('socket hang up')), false)
})

test('.vv sends recovered media, and explains expiry vs download failure', async () => {
  const run = async (download) => {
    const sent = []
    await vvPlugin.execute({
      socket: { user: { id: '254700000001@s.whatsapp.net' }, sendMessage: async (jid, payload) => sent.push(payload) },
      message: vvMessage(),
      jid: poster,
      logger: { error: () => {} },
      download
    })
    return sent
  }
  // Success: download receives the rebuilt quoted message + socket.
  let received = null
  const ok = await run(async (found, opts) => { received = opts; return Buffer.from('img') })
  assert.equal(ok[0].image.toString(), 'img')
  assert.equal(ok[0].caption, 'hi')
  assert.equal(received.message.key.id, 'VO1')
  assert.equal(received.message.key.participant, poster)
  assert.ok(received.socket)
  assert.equal(received.retries, 1)

  const expired = await run(async () => { throw Object.assign(new Error('gone'), { output: { statusCode: 410 } }) })
  assert.match(expired[0].text, /expired or was already opened/)

  const transient = await run(async () => { throw new Error('socket hang up') })
  assert.match(transient[0].text, /could not download that media just now/)

  // No quote / no media: helpful reply, never silence.
  const sent = []
  const socket = { sendMessage: async (jid, payload) => sent.push(payload.text) }
  await vvPlugin.execute({ socket, message: { key: { remoteJid: poster }, message: { conversation: '.vv' } }, jid: poster, logger: {} })
  await vvPlugin.execute({ socket, message: vvMessage({ conversation: 'hi' }), jid: poster, logger: {} })
  assert.match(sent[0], /Reply to a view-once/)
  assert.match(sent[1], /no image, video or voice note/)
})

test('buildPayload keeps type, caption and ptt', () => {
  assert.equal(buildPayload({ type: 'audioMessage', media: { ptt: true } }, Buffer.from('a')).ptt, true)
  assert.equal(buildPayload({ type: 'videoMessage', media: { caption: 'c' } }, Buffer.from('v')).caption, 'c')
  assert.equal(buildPayload({ type: 'documentMessage', media: { fileName: 'x.pdf' } }, Buffer.from('d')).fileName, 'x.pdf')
})

test('vv plugin wires socket + quoted key into the download', () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/plugins/vv.js'), 'utf8')
  assert.ok(source.includes('quotedMessageKey(context, jid, meJid)'))
  assert.ok(source.includes('message: quotedMessage'))
  assert.ok(source.includes('socket,'))
  assert.ok(!source.includes('downloadViewOnce(found)'))
})
