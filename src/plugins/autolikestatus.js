'use strict'

module.exports = {
  command: ['autolikestatus', 'autoreact'],
  category: 'owner',
  description: 'automatically react to incoming WhatsApp statuses',

  async execute({ socket, jid, args, message, config, prefix, isOwner }) {
    const sender = message.key.participant || jid
    const senderNumber = sender.split(':')[0].split('@')[0].replace(/[^0-9]/g, '')
    const owner = isOwner || config.isOwner || message.key.fromMe ||
      (config.ownerNumber && senderNumber === String(config.ownerNumber).replace(/[^0-9]/g, ''))
    if (!owner) {
      await socket.sendMessage(jid, { text: 'Only the bot owner can change autolikestatus.' })
      return
    }

    const emoji = config.getStatusEmoji?.() || '❤️'
    const value = (args[0] || '').toLowerCase()
    if (!['on', 'off'].includes(value)) {
      const enabled = config.isAutoLikeStatusEnabled?.() === true
      await socket.sendMessage(jid, {
        text: `Autolikestatus is ${enabled ? 'ON' : 'OFF'} (emoji: ${emoji}).\nUsage: ${prefix}autolikestatus on or ${prefix}autolikestatus off\nChange the emoji with ${prefix}statusemoji 🔥`
      })
      return
    }

    const enabled = value === 'on'
    config.setAutoLikeStatus(enabled)
    await socket.sendMessage(jid, {
      text: enabled
        ? `Autolikestatus is now ON. WhiteMD Beta will react to incoming statuses with ${emoji}.`
        : 'Autolikestatus is now OFF.'
    })
  }
}
