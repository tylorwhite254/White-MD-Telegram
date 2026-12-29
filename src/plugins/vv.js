'use strict'

const { findViewOnce, findContextInfo, quotedMessageKey, isExpiredMediaError, downloadViewOnce, buildPayload } = require('../lib/view-once')

module.exports = {
  command: 'vv',
  aliases: ['viewonce', 'view-once', 'vv2'],
  description: 'recover quoted view-once media',

  async execute({ socket, message, jid, logger, download = downloadViewOnce }) {
    const context = findContextInfo(message.message)
    const quoted = context?.quotedMessage
    if (!quoted) {
      await socket.sendMessage(jid, { text: 'Reply to a view-once image, video or voice note with .vv' }, { quoted: message })
      return
    }
    // Some WhatsApp versions drop the view-once flag on quotes, so accept any quoted media.
    const found = findViewOnce(quoted, { requireFlag: false })
    if (!found) {
      await socket.sendMessage(jid, { text: 'The replied message has no image, video or voice note.' }, { quoted: message })
      return
    }
    // Rebuild the quoted message with its key so Baileys can ask the sender's
    // phone to re-upload the media: view-once download links expire quickly,
    // and downloading the raw URL alone is why .vv said "could not recover".
    const meJid = socket.user?.id || ''
    const key = quotedMessageKey(context, jid, meJid)
    const quotedMessage = key ? { key, message: quoted } : null
    let buffer
    try {
      buffer = await download(found, {
        message: quotedMessage,
        socket,
        logger,
        timeoutMs: 45000,
        retries: 1
      })
    } catch (error) {
      logger?.error?.({ err: error, expired: isExpiredMediaError(error) }, 'View-once media recovery failed')
      console.log(`[VV] Could not recover quoted view-once media: ${error?.message || error}`)
      await socket.sendMessage(jid, {
        text: isExpiredMediaError(error)
          ? 'That view-once media has expired or was already opened on this phone, so WhatsApp will not send it again. Ask the sender to resend it, then reply .vv straight away (or turn on .antiviewonce so it is saved automatically).'
          : 'I could not download that media just now. Check the bot connection and reply .vv again in a moment.'
      }, { quoted: message })
      return
    }
    try {
      await socket.sendMessage(jid, buildPayload(found, buffer), { quoted: message })
    } catch (error) {
      logger?.error?.({ err: error }, 'Recovered view-once media could not be sent')
      await socket.sendMessage(jid, { text: 'I recovered the media but WhatsApp refused to send it here. Try .vv again in a moment.' }, { quoted: message })
    }
  }
}
