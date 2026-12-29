'use strict'

module.exports = {
  command: ['autoviewstatus', 'autostatus'],
  category: 'owner',
  description: 'configure automatic status views and reactions',

  async execute({ socket, jid, args, message, config, prefix, isOwner }) {
    const sender = message.key.participant || jid
    const senderNumber = sender.split(':')[0].split('@')[0].replace(/[^0-9]/g, '')
    const owner = isOwner || config.isOwner || message.key.fromMe ||
      (config.ownerNumber && senderNumber === String(config.ownerNumber).replace(/[^0-9]/g, ''))
    if (!owner) {
      await socket.sendMessage(jid, { text: 'Only the bot owner can change autoviewstatus.' })
      return
    }

    const value = String(args[0] || '').toLowerCase()
    if (!value) {
      const viewEnabled = config.isAutoViewStatusEnabled?.() === true
      const reactEnabled = config.isAutoLikeStatusEnabled?.() === true
      const emoji = config.getStatusEmoji?.() || '❤️'
      await socket.sendMessage(jid, {
        text: `*Auto Status Settings*\n\nAuto status view: ${viewEnabled ? 'ON' : 'OFF'}\nStatus reactions: ${reactEnabled ? 'ON' : 'OFF'} (${emoji})\n\n${prefix}autostatus on|off\n${prefix}autostatus react on|off\n${prefix}statusemoji 🔥`
      })
      return
    }

    const reactionSetting = value === 'react'
    const setting = reactionSetting ? String(args[1] || '').toLowerCase() : value
    if (!['on', 'off'].includes(setting)) {
      await socket.sendMessage(jid, {
        text: `Usage: ${prefix}autostatus on|off or ${prefix}autostatus react on|off`
      })
      return
    }

    const enabled = setting === 'on'
    let privacyWarning = ''
    if (reactionSetting) {
      config.setAutoLikeStatus(enabled)
    } else {
      if (enabled) {
        // Status-view receipts only show when read receipts are on. If the
        // privacy lookup itself fails or hangs, still enable the feature and
        // warn, instead of refusing forever on a transient WhatsApp error.
        let privacy = null
        try {
          let timer
          privacy = await Promise.race([
            socket.fetchPrivacySettings(true).finally(() => clearTimeout(timer)),
            new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Privacy lookup timed out')), 8000); timer.unref?.() })
          ])
        } catch {
          privacyWarning = `\nI could not verify your read-receipts setting; if views do not show, run ${prefix}readreceipts all.`
        }
        if (privacy && privacy.readreceipts !== 'all') {
          await socket.sendMessage(jid, {
            text: `Autoviewstatus needs WhatsApp read receipts enabled to send status-view receipts. Run ${prefix}readreceipts all, then ${prefix}autostatus on.`
          }, { quoted: message })
          return
        }
      }
      config.setAutoViewStatus(enabled)
    }
    await socket.sendMessage(jid, {
      text: (enabled
        ? reactionSetting
          ? `Status reactions are now ON (${config.getStatusEmoji?.() || '❤️'}).`
          : 'Autoviewstatus is now ON. WhiteMD Beta will mark incoming statuses as viewed.'
        : reactionSetting
          ? 'Status reactions are now OFF.'
          : 'Autoviewstatus is now OFF.') + privacyWarning
    })
  }
}
