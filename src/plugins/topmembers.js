'use strict'

const { getTopMembers } = require('../lib/group-activity')

module.exports = {
  command: 'topmembers',
  aliases: ['topmember', 'topmem'],
  category: 'group',
  description: 'show the most active group members by message count',

  async execute({ socket, jid, message }) {
    if (!jid.endsWith('@g.us')) {
      return socket.sendMessage(jid, { text: 'This command is only available in groups.' }, { quoted: message })
    }

    const leaders = getTopMembers(jid, 5)
    if (!leaders.length) {
      return socket.sendMessage(jid, {
        text: 'No group activity has been recorded yet. New incoming messages will be counted.'
      }, { quoted: message })
    }

    const text = `🏆 *Top active members*\n\n${leaders
      .map((entry, index) => `${index + 1}. @${entry.jid.split('@')[0]} — ${entry.count} messages`)
      .join('\n')}`
    return socket.sendMessage(jid, {
      text,
      mentions: leaders.map((entry) => entry.jid)
    }, { quoted: message })
  }
}
