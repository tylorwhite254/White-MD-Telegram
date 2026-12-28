'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { Writable, Readable } = require('node:stream')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { configuredBanner, ART } = require('../src/lib/neon-console')
const { askTelegramSetup } = require('../src/lib/startup-setup')
const { blackjackSvg, renderBlackjackCard } = require('../src/lib/blackjack-card')
const { createTable } = require('../src/lib/blackjack')
test('configuration artwork follows credentials and never prints the token', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'neon-setup-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const token = '12345:' + 'Z'.repeat(30)
  let text = ''
  await askTelegramSetup({ env: { DATA_DIR: dir }, input: Readable.from([token+'\n', '123\n']), output: new Writable({ write(c,e,done) { text += c; done() } }) })
  assert.ok(text.indexOf('CONFIGURATION COMPLETE') > text.indexOf('Enter Telegram Admin ID'))
  assert.ok(text.includes(ART))
  assert.ok(text.includes('\x1b[1;38;2;0;243;255m'))
  assert.ok(text.includes('\x1b[1;38;2;255;30;66m'))
  assert.ok(!text.includes(token))
  assert.ok(!configuredBanner({ NO_COLOR: '1' }).includes('\x1b'))
})
test('live blackjack card renders a PNG and hides the dealer second card until settlement', () => {
  const table = { ...createTable(), active: true, dealerCards: [{ rank: '5', suit: '♦' }, { rank: 'K', suit: '♠' }], playerCards: [{ rank: '2', suit: '♣' }, { rank: '5', suit: '♦' }] }
  assert.ok(!blackjackSvg(table).includes('>K</text>'))
  assert.ok(blackjackSvg({ ...table, active: false }).includes('>K</text>'))
  assert.equal(renderBlackjackCard(table).subarray(1,4).toString(), 'PNG')
})
test('live games menu works without the optional download service', async () => {
  const old = process.env.BUTTONS
  process.env.BUTTONS = 'off'
  try {
    const sent = []
    await require('../src/plugins/game-service').execute({ socket: { sendMessage: async (jid, content) => { sent.push(content) } }, jid: 'test', args: [], command: 'games', prefix: '!' })
    assert.equal(sent.length, 1)
    for (const cmd of ['!blackjack', '!hangman start', '!rps', '!games downloads']) assert.ok(sent[0].text.includes(cmd))
  } finally { if (old === undefined) delete process.env.BUTTONS; else process.env.BUTTONS = old }
})
test('blackjack command sends the live table image and playable choices', async () => {
  const old = process.env.BUTTONS
  process.env.BUTTONS = 'off'
  try {
    const sent = []
    await require('../src/plugins/blackjack').execute({ socket: { sendMessage: async (jid, content) => { sent.push(content) } }, jid: 'test-live', message: { key: { remoteJid: 'player' } }, args: [], prefix: '.' })
    assert.equal(sent[0].image.subarray(1,4).toString(), 'PNG')
    for (const cmd of ['.blackjack deal', '.blackjack bet 10', '.blackjack bet 500']) assert.ok(sent[0].caption.includes(cmd))
  } finally { if (old === undefined) delete process.env.BUTTONS; else process.env.BUTTONS = old }
})
