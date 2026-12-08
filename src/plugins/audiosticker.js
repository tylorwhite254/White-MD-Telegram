'use strict'

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFile } = require('node:child_process')
const { downloadContentFromMessage } = require('@whiskeysockets/baileys')
const { unwrap, findContextInfo } = require('../lib/view-once')

const MAX_SECONDS = Number(process.env.AUDIOSTICKER_MAX_SECONDS || 300)

// Picks video / round video note / audio / video-or-audio document from one message.
function pick(content) {
  if (!content) return null
  if (content.videoMessage) return { media: content.videoMessage, type: 'video' }
  if (content.ptvMessage) return { media: content.ptvMessage, type: 'video' }
  if (content.audioMessage) return { media: content.audioMessage, type: 'audio' }
  const doc = content.documentMessage
  if (doc && /^(video|audio)\//i.test(doc.mimetype || '')) return { media: doc, type: 'document' }
  return null
}

// Looks in the replied/tagged message first, then the message itself.
function findMedia(message) {
  const quoted = findContextInfo(message?.message)?.quotedMessage
  return pick(unwrap(quoted).content) || pick(unwrap(message?.message).content)
}

// Uses the server's ffmpeg, or the bundled ffmpeg-static when the host has none.
function ffmpegPath() {
  if (process.env.FFMPEG_PATH) return process.env.FFMPEG_PATH
  try { return require('ffmpeg-static') || 'ffmpeg' } catch { return 'ffmpeg' }
}

function toVoiceNote(input, output) {
  return new Promise((resolve, reject) => execFile(ffmpegPath(),
    ['-y', '-i', input, '-vn', '-map', '0:a:0', '-t', String(MAX_SECONDS), '-c:a', 'libopus', '-b:a', '64k', '-ar', '48000', '-ac', '1', '-application', 'voip', output],
    { timeout: 120000, maxBuffer: 1024 * 1024 * 8 },
    (err, _o, stderr) => {
      if (!err) return resolve()
      if (/ENOENT/.test(err.message)) return reject(new Error('ffmpeg is not installed on the server (run npm install to get ffmpeg-static)'))
      if (/matches no streams|does not contain any stream/i.test(stderr || '')) return reject(new Error('that video has no sound'))
      reject(new Error(String(stderr || err.message).trim().split('\n').pop().slice(0, 200)))
    }))
}

// Sticker-with-sound: a short square clip (no bubble look) that keeps its audio.
function toSoundSticker(input, output) {
  return new Promise((resolve, reject) => execFile(ffmpegPath(),
    ['-y', '-i', input, '-t', '10', '-vf', "crop='min(iw,ih)':'min(iw,ih)',scale=512:512,fps=24,format=yuv420p",
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '28', '-c:a', 'aac', '-b:a', '96k', '-movflags', '+faststart', output],
    { timeout: 120000, maxBuffer: 1024 * 1024 * 8 },
    (err, _o, stderr) => (err ? reject(new Error(/ENOENT/.test(err.message) ? 'ffmpeg is not installed on the server' : String(stderr || err.message).trim().split('\n').pop().slice(0, 200))) : resolve())))
}

module.exports = {
  command: ['audiosticker', 'astick', 'tovn', 'tovoice'],
  category: 'media',
  description: 'reply to a video to make a square sticker clip with sound (.tovn gives a voice note)',

  async execute({ socket, message, jid, prefix, command }) {
    const voiceOnly = ['tovn', 'tovoice'].includes(command)
    const target = findMedia(message)
    if (!target) {
      await socket.sendMessage(jid, { text: `🎧 Reply to (tag) a video or audio with *${prefix}audiosticker*` }, { quoted: message })
      return
    }
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'astk-'))
    try {
      try { await socket.sendMessage(jid, { react: { text: '🎧', key: message.key } }) } catch {}
      const stream = await downloadContentFromMessage(target.media, target.type)
      const chunks = []
      for await (const chunk of stream) chunks.push(chunk)
      const buffer = Buffer.concat(chunks)
      if (!buffer.length) throw new Error('could not download the media (it may have expired, ask them to resend it)')
      const input = path.join(dir, 'in')
      fs.writeFileSync(input, buffer)
      if (!voiceOnly && target.type !== 'audio') {
        const clip = path.join(dir, 'sticker.mp4')
        await toSoundSticker(input, clip)
        await socket.sendMessage(jid, { video: fs.readFileSync(clip), mimetype: 'video/mp4', caption: '' }, { quoted: message })
      } else {
        const output = path.join(dir, 'out.ogg')
        await toVoiceNote(input, output)
        await socket.sendMessage(jid, { audio: fs.readFileSync(output), mimetype: 'audio/ogg; codecs=opus', ptt: true }, { quoted: message })
      }
      try { await socket.sendMessage(jid, { react: { text: '✅', key: message.key } }) } catch {}
    } catch (error) {
      await socket.sendMessage(jid, { text: `❌ Could not make the audio sticker: ${error.message}` }, { quoted: message })
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  }
}
