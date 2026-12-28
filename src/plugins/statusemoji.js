module.exports = {
  command: ['statusemoji', 'statusreact'],
  description: 'choose the emoji WhiteMD Beta puts on incoming WhatsApp statuses',

  async execute({ socket, jid, args, message, config, prefix }) {
    const sender = message.key.participant || jid
    const senderNumber = sender.split(':')[0].split('@')[0]
    const isOwner = message.key.fromMe || (config.ownerNumber && senderNumber === config.ownerNumber)
    if (!isOwner) {
      await socket.sendMessage(jid, { text: 'Only the bot owner can change the status emoji.' })
      return
    }

    const value = (args[0] || '').trim()
    if (!value) {
      await socket.sendMessage(jid, {
        text: `Current status emoji: ${config.getStatusEmoji()}\n\nChange it with: ${prefix}statusemoji 🔥`
      })
      return
    }

    const emoji = config.setStatusEmoji(value)
    await socket.sendMessage(jid, {
      text: `Status emoji is now ${emoji}. WhiteMD Beta will react to incoming statuses with it while autolikestatus is ON.`
    })
  }
}
