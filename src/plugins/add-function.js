'use strict'

const { isOwner } = require('../lib/owner')

async function documentSource(message) {
  const current = message?.message?.documentMessage
  const quoted = message?.message?.extendedTextMessage?.contextInfo?.quotedMessage?.documentMessage
  const document = current || quoted
  if (!document) return ''
  const { downloadContentFromMessage } = require('@whiskeysockets/baileys')
  const stream = await downloadContentFromMessage(document, 'document')
  const chunks = []
  let size = 0
  for await (const chunk of stream) {
    size += chunk.length
    if (size > 200 * 1024) throw new Error('The JavaScript document is larger than 200 KB.')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks).toString('utf8')
}

function inlineSource(text) {
  const raw = String(text || '').trim()
  const newline = raw.indexOf('\n')
  const firstLine = newline >= 0 ? raw.slice(0, newline) : raw
  const rest = newline >= 0 ? raw.slice(newline + 1) : ''
  if (rest.trim()) return rest
  return firstLine.split(/\s+/).slice(2).join(' ')
}

module.exports = {
  command: ['addfunc', 'addfunction', 'addplugin'],
  category: 'owner',
  description: 'owner-only JavaScript plugin installer with compatibility checks, duplicate detection and removal',

  async execute({ socket, jid, message, args, command, config, prefix, text }) {
    const reply = (value) => socket.sendMessage(jid, { text: value }, { quoted: message })
    if (!isOwner(message, jid, config?.ownerNumber)) return reply('Only the WhiteMD Beta owner can install plugins.')
    const strictDuplicates = command === 'addplugin'
    const action = String(args[0] || '').toLowerCase()
    if (!action || action === 'help') {
      return reply(`*Add a JavaScript plugin*\n\n1. Reply to a .js document:\n${prefix}${command} commandname\n\n2. Or paste plugin source after the command name.\n\nAccepted formats: CommonJS \`module.exports\`, \`export default\`, or a plugin with \`command\` and \`execute(context)\` / \`handler(sock, message, args, context)\`. ES-module default exports and the handler signature are adapted for WhiteMD.\n\nOther actions:\n${prefix}${command} list\n${prefix}${command} remove commandname\n\n${strictDuplicates ? 'An existing command is left unchanged and reported as already installed.' : 'Use .addplugin to reject duplicates; .addfunc may replace an existing custom plugin after tests.'}\n\nPlugins run with the bot process permissions. Only install source you trust.`)
    }
    if (action === 'list') {
      const list = config.listCustomFunctions()
      return reply(list.length ? `*Installed custom functions*\n${list.map((name) => `• ${prefix}${name}`).join('\n')}` : 'No custom functions are installed.')
    }
    if (action === 'remove' || action === 'delete') {
      const target = String(args[1] || '').toLowerCase()
      if (!target) return reply(`Usage: ${prefix}${command} remove commandname`)
      return reply(config.removeCustomFunction(target) ? `Removed ${prefix}${target}. It will not load after restart.` : 'That custom function was not found.')
    }
    if (typeof config.addCustomFunction !== 'function') return reply('Custom plugins are unavailable in this process.')
    if (strictDuplicates && (config.isCommandRegistered?.(action) || config.listCustomFunctions().includes(action))) {
      return reply(`Plugin already exists: ${prefix}${action}. Nothing was changed.`)
    }
    try {
      await reply(`Testing ${prefix}${action} before installation…`)
      const source = await documentSource(message) || inlineSource(text)
      const installed = await config.addCustomFunction(action, source, { rejectDuplicates: strictDuplicates })
      return reply(`✅ *${prefix}${installed.command}* passed the syntax and plugin-loading tests and is active now.\n\nIt is stored in the persistent data folder and will load again after restart. Test its WhatsApp response once; external APIs or permissions used by the code still need their own live test.`)
    } catch (error) {
      return reply(`Plugin was not installed:\n${error.message}\n\nFix the JavaScript and send ${prefix}${command} ${action} again. The previous working bot was left unchanged.`)
    }
  }
}
