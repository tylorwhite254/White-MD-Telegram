'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { createHash } = require('node:crypto')
const hashes = ['0b5fe6a4be09a182dfdcea096900069702ca98c4972ecaa24ee81594638e22e4', '5247e8d1da6222fc4a70a768b2a457db096c432b55d18892d83e266968b8f731', '0a3868ea284d286dbfb504cf9164474a885f8f50a12a49bc6bc32bd7d6d1ceef', '55862808d2c04184194e87b34fb235a0b1bf61eb8c73d96cff0d0bb0c76473d9']
test('default menu contains the exact four downloaded user photos in screenshot order', () => {
  const menu = require('../MENU')
  assert.equal(menu.menuLocalMedia.length, 4)
  for (const [i, name] of menu.menuLocalMedia.entries()) {
    const photo = fs.readFileSync(path.join(__dirname, '../assets', name))
    assert.equal(createHash('sha256').update(photo).digest('hex'), hashes[i])
  }
  for (const name of ['menu-local.jpeg', 'menu-fallback.jpeg', 'menu-quote.jpeg', 'menu-quote-thumb.jpeg'])
    assert.equal(createHash('sha256').update(fs.readFileSync(path.join(__dirname, '../assets', name))).digest('hex'), hashes[0])
})
