'use strict'

// WhatsApp account and chat settings: pin, clear, archive, mute, bio, privacy and more.
const { findContextInfo } = require('../lib/view-once')

const PRIVACY = {
  lastseen: { fn: 'updateLastSeenPrivacy', values: ['all', 'contacts', 'contact_blacklist', 'none'] },
  online: { fn: 'updateOnlinePrivacy', values: ['all', 'match_last_seen'] },
  ppprivacy: { fn: 'updateProfilePicturePrivacy', values: ['all', 'contacts', 'contact_blacklist', 'none'] },
  statusprivacy: { fn: 'updateStatusPrivacy', values: ['all', 'contacts', 'contact_blacklist', 'none'] },
  readreceipts: { fn: 'updateReadReceiptsPrivacy', values: ['all', 'none'] },
  groupadd: { fn: 'updateGroupsAddPrivacy', values: ['all', 'contacts', 'contact_blacklist'] }
}
const DURATIONS = { off: 0, '24h': 86400, '7d': 604800, '90d': 7776000 }

function lastMessages(message, jid) {
  return [{ key: { ...message.key, remoteJid: jid }, messageTimestamp: message.messageTimestamp }]
}

module.exports = {
  command: ['pin', 'unpin', 'pinchat', 'unpinchat', 'clearchat', 'archivechat', 'unarchivechat', 'mutechat', 'unmutechat',
    'markread', 'markunread', 'setbio', 'bio', 'disappear', 'privacy', 'wasettings', ...Object.keys(PRIVACY)],
  category: 'owner',
  description: 'WhatsApp settings: pin, clear chat, archive, mute, bio, privacy, disappearing messages',

  async execute({ socket, message, jid, args, command, prefix, isOwner }) {
    const reply = (text) => socket.sendMessage(jid, { text }, { quoted: message })
    if (!isOwner) return reply('Only the bot owner can change WhatsApp settings.')
    const value = (args[0] || '').toLowerCase()
    const last = lastMessages(message, jid)
    try {
      switch (command) {
        case 'pin':
        case 'unpin': {
          const ctx = findContextInfo(message.message)
          if (ctx?.stanzaId) {
            // Pin / unpin the replied message (24h by default, or 7d / 30d).
            const time = { '7d': 604800, '30d': 2592000 }[value] || 86400
            const key = { remoteJid: jid, id: ctx.stanzaId, participant: ctx.participant, fromMe: false }
            await socket.sendMessage(jid, { pin: key, type: command === 'pin' ? 1 : 2, time })
            return reply(command === 'pin' ? '📌 Message pinned.' : '📌 Message unpinned.')
          }
          await socket.chatModify({ pin: command === 'pin' }, jid)
          return reply(command === 'pin' ? '📌 Chat pinned.' : '📌 Chat unpinned.')
        }
        case 'pinchat':
        case 'unpinchat':
          await socket.chatModify({ pin: command === 'pinchat' }, jid)
          return reply(command === 'pinchat' ? '📌 Chat pinned.' : '📌 Chat unpinned.')
        case 'clearchat':
          await socket.chatModify({ delete: true, lastMessages: last }, jid)
          return socket.sendMessage(jid, { text: '🧹 Chat cleared on the bot\'s phone.' })
        case 'archivechat':
        case 'unarchivechat':
          await socket.chatModify({ archive: command === 'archivechat', lastMessages: last }, jid)
          return reply(command === 'archivechat' ? '🗄️ Chat archived.' : '🗄️ Chat unarchived.')
        case 'mutechat': {
          const hours = Number(args[0]) || 8
          await socket.chatModify({ mute: Date.now() + hours * 3600 * 1000 }, jid)
          return reply(`🔕 Chat muted for ${hours}h.`)
        }
        case 'unmutechat':
          await socket.chatModify({ mute: null }, jid)
          return reply('🔔 Chat unmuted.')
        case 'markread':
        case 'markunread':
          await socket.chatModify({ markRead: command === 'markread', lastMessages: last }, jid)
          return reply(command === 'markread' ? '✅ Marked as read.' : '🔵 Marked as unread.')
        case 'setbio':
        case 'bio': {
          const text = args.join(' ').trim()
          if (!text) return reply(`Usage: ${prefix}setbio <new about text>`)
          await socket.updateProfileStatus(text.slice(0, 139))
          return reply(`✏️ Bio updated to:\n${text.slice(0, 139)}`)
        }
        case 'disappear': {
          if (!(value in DURATIONS)) return reply(`Usage: ${prefix}disappear off | 24h | 7d | 90d`)
          await socket.sendMessage(jid, { disappearingMessagesInChat: DURATIONS[value] || false })
          return reply(`⏳ Disappearing messages: ${value}.`)
        }
        case 'privacy':
        case 'wasettings': {
          const p = await socket.fetchPrivacySettings(true).catch(() => ({}))
          const lines = Object.entries(p || {}).map(([k, v]) => `• ${k}: ${v}`)
          return reply([
            '⚙️ *WhatsApp settings*', ...(lines.length ? lines : ['(could not read current values)']), '',
            '*Change privacy:*',
            ...Object.entries(PRIVACY).map(([k, s]) => `${prefix}${k} ${s.values.join(' | ')}`), '',
            '*Chat tools:*',
            `${prefix}pin / ${prefix}unpin (reply to a message to pin it, or use in a chat to pin the chat)`,
            `${prefix}clearchat · ${prefix}archivechat · ${prefix}unarchivechat`,
            `${prefix}mutechat <hours> · ${prefix}unmutechat · ${prefix}markread · ${prefix}markunread`,
            `${prefix}disappear off|24h|7d|90d · ${prefix}setbio <text>`,
            `${prefix}block · ${prefix}unblock · ${prefix}setbotpp · ${prefix}setbotname`
          ].join('\n'))
        }
        default: {
          const setting = PRIVACY[command]
          if (!setting) return
          if (!setting.values.includes(value)) return reply(`Usage: ${prefix}${command} ${setting.values.join(' | ')}`)
          await socket[setting.fn](value)
          return reply(`🔒 ${command} set to *${value}*.`)
        }
      }
    } catch (error) {
      return reply(`Could not change that setting: ${error?.message || 'WhatsApp refused the request.'}`)
    }
  }
}
