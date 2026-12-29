'use strict'

module.exports = {
  command: ['antiviewonce', 'autovv', 'autoviewonce', 'antidelete'],
  category: 'owner',
  description: 'owner-only opt-in view-once forwarding and anti-delete recovery',

  async execute({ socket, jid, args, message, command, config, prefix, isOwner }) {
    const sender = message.key.participant || jid
    const senderNumber = sender.split(':')[0].split('@')[0].replace(/[^0-9]/g, '')
    const owner = isOwner || config.isOwner || message.key.fromMe ||
      (config.ownerNumber && senderNumber === String(config.ownerNumber).replace(/[^0-9]/g, ''))
    if (!owner) {
      await socket.sendMessage(jid, { text: 'Only the bot owner can change view-once or anti-delete settings.' })
      return
    }
    const recipients = typeof config.getViewOnceRecipientJids === 'function'
      ? config.getViewOnceRecipientJids()
      : [typeof config.getOwnerInboxJid === 'function' ? config.getOwnerInboxJid() : ''].filter(Boolean)
    const what = command === 'antidelete' ? 'Recovered deleted messages' : 'Saved view-once media'
    const inboxText = recipients.length
      ? `${what} are sent automatically to the deployer's private chat${recipients.length > 1 ? ` and +${recipients[1].split('@')[0]}` : ''} (${recipients.map((jid) => `+${jid.split('@')[0]}`).join(', ')}).`
      : `${what} are sent automatically to the deployer's private chat.`
    const value = (args[0] || '').toLowerCase()
    if (!['on', 'off'].includes(value)) {
      const enabled = command === 'antidelete' ? config.isAntiDeleteEnabled() : config.isAntiViewOnceEnabled()
      await socket.sendMessage(jid, { text: `${command} is ${enabled ? 'ON' : 'OFF'}.\nUsage: ${prefix}${command} on or ${prefix}${command} off\n${inboxText}${command === 'antidelete' ? '\nCovers messages received while it is ON, kept for 72 hours.' : ''}` })
      return
    }
    if (command === 'antidelete') config.setAntiDelete(value === 'on')
    else config.setAntiViewOnce(value === 'on')
    const label = command === 'antidelete' ? 'Anti-delete recovery' : 'Automatic view-once forwarding'
    await socket.sendMessage(jid, {
      text: value === 'on'
        ? `${label} is ON. ${inboxText}`
        : `${label} is OFF.`
    })
  }
}
