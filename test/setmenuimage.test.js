'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const plugin = require('../src/plugins/setmenuimage')

function context(args, config = {}) {
  const sent = []
  const jid = '254712345678@s.whatsapp.net'
  return {
    sent,
    input: {
      socket: { sendMessage: async (_jid, payload) => sent.push(payload.text) },
      jid,
      args,
      prefix: '.',
      isOwner: true,
      message: { key: { remoteJid: jid, participant: jid, fromMe: false } },
      config: { ownerNumber: '', isOwner: true, ...config }
    }
  }
}

test('.setmenuimage <image URL> changes the menu image to that picture', async () => {
  let saved = null
  const ctx = context(['https://files.catbox.moe/newmenu.jpg'], {
    setMenuImage: (url) => { saved = url }
  })
  await plugin.execute(ctx.input)
  assert.equal(saved, 'https://files.catbox.moe/newmenu.jpg')
  assert.match(ctx.sent[0], /Menu image changed/)
  assert.match(ctx.sent[0], /newmenu\.jpg/)
})

test('.setmenuimage add/list/clear manage the rotation', async () => {
  const calls = []
  const addCtx = context(['add', 'https://example.com/a.jpg'], {
    addMenuImage: (url) => { calls.push(['add', url]); return ['x', 'y', url] }
  })
  await plugin.execute(addCtx.input)
  assert.deepEqual(calls, [['add', 'https://example.com/a.jpg']])
  assert.match(addCtx.sent[0], /added to the menu rotation \(3 images\)/)

  const listCtx = context(['list'], {
    getMenuImages: () => ['https://files.catbox.moe/lz5twe.jpg', 'local:menu-1.jpeg']
  })
  await plugin.execute(listCtx.input)
  assert.match(listCtx.sent[0], /Menu image rotation \(2\)/)
  assert.match(listCtx.sent[0], /Bundled photo menu-1\.jpeg/)

  let cleared = null
  const clearCtx = context(['clear'], { setMenuImage: (url) => { cleared = url } })
  await plugin.execute(clearCtx.input)
  assert.equal(cleared, '')
  assert.match(clearCtx.sent[0], /default rotation/)
})

test('.setmenuimage rejects non-URLs and non-owners', async () => {
  let saved = null
  const bad = context(['not-a-url'], { setMenuImage: (url) => { saved = url } })
  await plugin.execute(bad.input)
  assert.equal(saved, null)
  assert.match(bad.sent[0], /valid image URL/)

  const stranger = context(['https://example.com/a.jpg'], { setMenuImage: (url) => { saved = url } })
  stranger.input.isOwner = false
  stranger.input.config.isOwner = false
  await plugin.execute(stranger.input)
  assert.equal(saved, null)
  assert.match(stranger.sent[0], /Only the bot owner/)
})

function menuMediaContext(settings) {
  const source = fs.readFileSync(path.join(__dirname, '../src/index.js'), 'utf8')
  const ctx = {
    fs,
    path,
    __dirname: path.join(__dirname, '../src'),
    dataPath: () => '/nonexistent-custom-menu',
    readMenuImage: (file) => fs.readFileSync(file),
    loadSettings: () => settings,
    saveSettings: (s) => Object.assign(settings, s)
  }
  vm.runInNewContext(source.slice(source.indexOf('async function menuMediaFor('), source.indexOf('// iPhone is appearance only')), ctx)
  return ctx
}

test('a single set image is used every time; saved rotation and default still rotate', async () => {
  const config = require('../MENU')
  const single = { menuImage: 'https://example.com/only.jpg' }
  const singleCtx = menuMediaContext(single)
  for (let i = 0; i < 3; i++) {
    assert.equal((await singleCtx.menuMediaFor(config)).image.url, 'https://example.com/only.jpg')
  }

  const rotation = { menuImages: ['https://example.com/a.jpg', 'local:menu-2.jpeg'] }
  const rotationCtx = menuMediaContext(rotation)
  assert.equal((await rotationCtx.menuMediaFor(config)).image.url, 'https://example.com/a.jpg')
  assert.deepEqual((await rotationCtx.menuMediaFor(config)).image,
    fs.readFileSync(path.join(__dirname, '../assets/menu-2.jpeg')))
  assert.equal((await rotationCtx.menuMediaFor(config)).image.url, 'https://example.com/a.jpg')

  const fallback = {}
  const fallbackCtx = menuMediaContext(fallback)
  assert.equal((await fallbackCtx.menuMediaFor(config)).image.url, config.menuMedia[0])
})
