'use strict'

const { normalizeStatusEmoji } = require('../lib/status-automation')

module.exports = {
  command: ['statusemoji', 'statusreact'],
  category: 'owner',
  description: 'choose the emoji WhiteMD Beta puts on incoming WhatsApp statuses',

  async execute({ socket, jid, args, message, config, prefix, isOwner }) {
    const sender = message.key.participant || jid
    const senderNumber = sender.split(':')[0].split('@')[0].replace(/[^0-9]/g, '')
    const owner = isOwner || config.isOwner || message.key.fromMe ||
      (config.ownerNumber && senderNumber === String(config.ownerNumber).replace(/[^0-9]/g, ''))
    if (!owner) {
      await socket.sendMessage(jid, { text: 'Only the bot owner can change the status emoji.' })
      return
    }

    const value = (args[0] || '').trim()
    if (!value) {
      const reactOn = config.isAutoLikeStatusEnabled?.() === true
      await socket.sendMessage(jid, {
        text: `Current status emoji: ${config.getStatusEmoji()}\nStatus reactions: ${reactOn ? 'ON' : 'OFF'}\n\nChange it with: ${prefix}statusemoji 🔥`
      })
      return
    }

    const emoji = normalizeStatusEmoji(value)
    if (!emoji) {
      await socket.sendMessage(jid, {
        text: `That is not an emoji I can react with. Send one emoji, like: ${prefix}statusemoji 🔥`
      })
      return
    }

    const saved = config.setStatusEmoji(emoji)
    // Choosing an emoji means they want it used: turn status reactions on too,
    // otherwise the emoji sits saved while nothing ever reacts.
    config.setAutoLikeStatus?.(true)
    await socket.sendMessage(jid, {
      text: `Status emoji is now ${saved}, and status reactions are ON. WhiteMD Beta will react to incoming statuses with ${saved}.`
    })
  }
}
