'use strict'

const fs = require('node:fs')
const { dataPath } = require('../lib/storage')

const customMenuFile = () => dataPath('menu-custom.jpeg')

function quotedImage(message) {
  const context = message?.message?.extendedTextMessage?.contextInfo
  let quoted = context?.quotedMessage
  quoted = quoted?.viewOnceMessage?.message || quoted?.viewOnceMessageV2?.message || quoted
  if (!quoted?.imageMessage) return null
  return { key: { remoteJid: message.key.remoteJid, id: context.stanzaId, participant: context.participant }, message: quoted }
}

function describeEntry(entry) {
  return String(entry).startsWith('local:')
    ? `Bundled photo ${String(entry).slice('local:'.length)}`
    : entry
}

module.exports = {
  command: 'setmenuimage',
  category: 'owner',
  description: 'change the menu image with an image URL, or manage the menu image rotation',

  async execute({ socket, message, jid, args, config, prefix, isOwner }) {
    const sender = message.key.participant || jid
    const senderNumber = sender.split(':')[0].split('@')[0].replace(/[^0-9]/g, '')
    const owner = isOwner || config.isOwner || message.key.fromMe ||
      (config.ownerNumber && senderNumber === String(config.ownerNumber).replace(/[^0-9]/g, ''))
    if (!owner) {
      await socket.sendMessage(jid, { text: 'Only the bot owner can change the menu image.' })
      return
    }

    const replied = quotedImage(message)
    if (replied && !args.length) {
      const { downloadMediaMessage } = require('@whiskeysockets/baileys')
      const buffer = await downloadMediaMessage(replied, 'buffer', {})
      fs.writeFileSync(customMenuFile(), buffer)
      config.setMenuImage('')
      await socket.sendMessage(jid, { text: `Menu picture updated. Send ${prefix}menu to see it.` })
      return
    }

    const action = (args[0] || '').toLowerCase()
    const isPoolAction = ['add', 'list', 'clear'].includes(action)
    const value = isPoolAction ? args[1] : args[0]

    if (action === 'list') {
      const images = config.getMenuImages()
      await socket.sendMessage(jid, {
        text: images.length
          ? `Menu image rotation (${images.length}):\n${images.map((entry, index) => `${index + 1}. ${describeEntry(entry)}`).join('\n')}\n\nChange to one image: ${prefix}setmenuimage <image URL>\nAdd to rotation: ${prefix}setmenuimage add <image URL>\nBack to default rotation: ${prefix}setmenuimage clear`
          : `No menu images saved. Change it with: ${prefix}setmenuimage <image URL>`
      })
      return
    }

    if (action === 'clear' || value?.toLowerCase() === 'off' || value?.toLowerCase() === 'reset') {
      config.setMenuImage('')
      fs.rmSync(customMenuFile(), { force: true })
      await socket.sendMessage(jid, {
        text: `Menu image reset to the default rotation (linked photos + bundled photos). Send ${prefix}menu to see it.`
      })
      return
    }

    if (!value) {
      await socket.sendMessage(jid, {
        text: [
          `Change the menu image: ${prefix}setmenuimage <image URL>`,
          `Example: ${prefix}setmenuimage https://files.catbox.moe/example.jpg`,
          `Add to the rotation: ${prefix}setmenuimage add <image URL>`,
          `Show rotation: ${prefix}setmenuimage list`,
          `Back to default rotation: ${prefix}setmenuimage clear`,
          `Or reply to a picture with ${prefix}setmenuimage`
        ].join('\n')
      })
      return
    }

    let parsed
    try {
      parsed = new URL(value)
    } catch {
      await socket.sendMessage(jid, { text: `Send a valid image URL. Example: ${prefix}setmenuimage https://files.catbox.moe/example.jpg` })
      return
    }
    if (!['http:', 'https:'].includes(parsed.protocol)) {
      await socket.sendMessage(jid, { text: 'Only HTTP and HTTPS image URLs are supported.' })
      return
    }

    if (action === 'add') {
      const images = config.addMenuImage(value)
      fs.rmSync(customMenuFile(), { force: true })
      await socket.sendMessage(jid, {
        text: `Image added to the menu rotation (${images.length} images). Send ${prefix}menu a few times to see them rotate, or ${prefix}setmenuimage list to view the rotation.`
      })
      return
    }

    // .setmenuimage <image URL>: this one picture becomes the menu image,
    // used on every .menu and on the "White MD is now running" message.
    config.setMenuImage(value)
    fs.rmSync(customMenuFile(), { force: true })
    const isVideo = /\.(mp4|webm|mov|mkv)(?:[?#].*)?$/i.test(value)
    await socket.sendMessage(jid, {
      text: `Menu ${isVideo ? 'video' : 'image'} changed to:\n${value}\n\nSend ${prefix}menu to see it. To rotate several images instead: ${prefix}setmenuimage add <image URL>\nBack to the default rotation: ${prefix}setmenuimage clear`
    })
  }
}
