module.exports = {
  command: ['autoviewstatus', 'autostatus'],
  description: 'configure automatic status views and reactions',

  async execute({ socket, jid, args, message, config, prefix }) {
    const sender = message.key.participant || jid
    const senderNumber = sender.split(':')[0].split('@')[0]
    const isOwner = message.key.fromMe || (config.ownerNumber && senderNumber === config.ownerNumber)
    if (!isOwner) {
      await socket.sendMessage(jid, { text: 'Only the bot owner can change autoviewstatus.' })
      return
    }

    const value = String(args[0] || '').toLowerCase()
    if (!value) {
      const viewEnabled = config.isAutoViewStatusEnabled?.() === true
      const reactEnabled = config.isAutoLikeStatusEnabled?.() === true
      await socket.sendMessage(jid, {
        text: `*Auto Status Settings*\n\nAuto status view: ${viewEnabled ? 'ON' : 'OFF'}\nStatus reactions: ${reactEnabled ? 'ON' : 'OFF'}\n\n${prefix}autostatus on|off\n${prefix}autostatus react on|off`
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
    if (reactionSetting) {
      config.setAutoLikeStatus(enabled)
    } else {
      if (enabled) {
        const privacy = await socket.fetchPrivacySettings(true)
        if (privacy.readreceipts !== 'all') {
          await socket.sendMessage(jid, {
            text: `Autoviewstatus needs WhatsApp read receipts enabled to send status-view receipts. Run ${prefix}readreceipts all, then ${prefix}autostatus on.`
          }, { quoted: message })
          return
        }
      }
      config.setAutoViewStatus(enabled)
    }
    await socket.sendMessage(jid, {
      text: enabled
        ? reactionSetting
          ? `Status reactions are now ON (${config.getStatusEmoji?.() || '❤️'}).`
          : 'Autoviewstatus is now ON. WhiteMD Beta will mark incoming statuses as viewed.'
        : reactionSetting
          ? 'Status reactions are now OFF.'
          : 'Autoviewstatus is now OFF.'
    })
  }
}
