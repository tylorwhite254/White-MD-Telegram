const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { MENU_STYLES, resolveMenuStyle, menustyleDecision, iphoneMenu, referenceListMenu, collectMenuStats } = require('../src/lib/menu-presentation')

test('menustyle never stays silent: non-owner is denied with an explanation path', () => {
  assert.deepEqual(menustyleDecision({ isOwner: false, arg: '' }), { action: 'deny', style: null })
  assert.deepEqual(menustyleDecision({ isOwner: false, arg: '2' }), { action: 'deny', style: null })
})

test('owner with no/unknown argument gets the picker, valid picks set the style', () => {
  assert.equal(menustyleDecision({ isOwner: true, arg: '' }).action, 'picker')
  assert.equal(menustyleDecision({ isOwner: true, arg: 'banana' }).action, 'picker')
  for (const [arg, style] of [['1', 'buttons'], ['2', 'list'], ['3', 'number'], ['4', 'iphone'],
    ['buttons', 'buttons'], ['list', 'list'], ['number', 'number'], ['iphone', 'iphone'], [' 2 ', 'list']]) {
    assert.deepEqual(menustyleDecision({ isOwner: true, arg }), { action: 'set', style }, arg)
    assert.equal(resolveMenuStyle(arg), style, arg)
  }
  assert.deepEqual(Object.values(MENU_STYLES), ['buttons', 'list', 'number', 'iphone'])
})

test('iphone and list menu text render with the real MENU categories', () => {
  const menuConfig = require('../MENU.js')
  const categories = Object.entries(menuConfig.categories)
    .filter(([, entries]) => Array.isArray(entries) && entries.length)
    .map(([name, entries]) => ({ label: name, count: entries.length }))
  const total = categories.reduce((sum, c) => sum + c.count, 0)
  assert.ok(total > 100)
  const stats = collectMenuStats({ menuConfig, requester: '254700000000', prefix: '.', mode: 'public', version: 'test', commands: total })
  assert.match(iphoneMenu({ name: 'WhiteMD', stats }), /WhiteMD/)
  const list = referenceListMenu({ name: 'WhiteMD', ownerName: menuConfig.ownerName, prefix: '.', version: 'test', library: 'Baileys', categories, total })
  assert.match(list, /Menu List/)
  assert.ok(list.length > 200)
})

test('index wires menustyle through computed owner context with a deny reply', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'index.js'), 'utf8')
  assert.match(source, /menustyleDecision\(\{ isOwner: ownerOrSudo, arg: args\[0\] \}\)/)
  assert.doesNotMatch(source, /case 'menustyle': \{\s*\n\s*if \(!isOwnerMessage\(message, jid\)\) break/)
  assert.match(source, /Only the bot owner\/deployer can change the menu style/)
  // Deployer (linked account) counts as owner even without OWNER_NUMBER.
  assert.match(source, /const deployer = deployerJid\(\)\.split\('@'\)\[0\]/)
  // Numbered picker reply resolves a hidden-id owner before deciding.
  assert.match(source, /isOwnerMessage\(await messageForCommands\(message, jid\), jid\)/)
  // Picker and iPhone menu cannot hang or throw without a fallback.
  assert.match(source, /'Menu style picker'\)/)
  assert.match(source, /iPhone menu failed; sending the photo menu instead/)
  assert.match(source, /Style picker buttons failed; sending text picker/)
})
