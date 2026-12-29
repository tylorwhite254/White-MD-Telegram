'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const path = require('node:path')
const { resolveMenuStyle, collectMenuStats, statsHeader, iphoneMenu } = require('../src/lib/menu-presentation')
const system = { totalmem: () => 100 * 1048576, freemem: () => 25 * 1048576, cpus: () => [{ model: 'Test CPU' }], platform: () => 'linux' }
const input = { menuConfig: { ownerName: 'Tylor White', timezone: 'UTC' }, requester: 'Tester', prefix: '!', mode: 'private', version: '0.1.0', commands: 7, env: {}, now: new Date('2026-12-18T14:55:00Z'), system, uptime: 6956 }
test('iPhone appearance resolves by name or fourth choice without accepting invalid styles', () => {
  assert.equal(resolveMenuStyle('iphone'), 'iphone')
  assert.equal(resolveMenuStyle(' IPHONE '), 'iphone')
  assert.equal(resolveMenuStyle('4'), 'iphone')
  assert.equal(resolveMenuStyle('private'), null)
  assert.equal(resolveMenuStyle('toString'), null)
  assert.equal(resolveMenuStyle('__proto__'), null)
  assert.equal(resolveMenuStyle('1'), 'buttons')
})
test('screenshot header uses actual time, uptime, host memory and configured values', () => {
  const stats = collectMenuStats(input)
  assert.equal(stats.Time, '14:55:00 (UTC)')
  assert.equal(stats.Today, 'Friday')
  assert.equal(stats.Date, '18/12/2026')
  assert.equal(stats.Uptime, '0d 1h 55m 56s')
  assert.equal(stats.RAM, '75MB / 100MB (75.0%)')
  assert.equal(stats.Commands, 7)
  assert.equal(stats.Plan, 'Not configured')
  assert.equal(stats.Mode, 'Private')
  assert.equal(stats.CPU, 'Test CPU')
  assert.equal(stats.Prefix, '!')
})
test('invalid timezone and missing CPU do not stop menu generation', () => {
  const stats = collectMenuStats({ ...input, env: { TZ: 'Not/AZone' }, system: { ...system, cpus: () => [] } })
  assert.equal(stats.Time, '14:55:00 (UTC)')
  assert.equal(stats.CPU, 'Unavailable')
})
test('iPhone card matches the compact reference without drawing controls or listing all commands', () => {
  const text = iphoneMenu({ name: 'WhiteMD Beta', stats: collectMenuStats(input) })
  for (const value of ['Tylor White', '*Prefix:* !', '*Version:* 0.1.0', '*Uptime:* 0d 1h 55m 56s', '*RAM:* 75MB / 100MB']) assert.ok(text.includes(value))
  assert.ok(!text.includes('DYNAMIC ISLAND'))
  assert.ok(!text.includes('!ping'))
})
function menuContextForTest() {
  const calls = [], chats = new Map(), photo = Buffer.from('test-photo')
  return { calls, chats, photo, context: {
    menuQuote: () => undefined, getMenuStyle: () => 'iphone', loadMenu: () => ({ categories: { tools: ['ping'] } }),
    liveMenuStats: () => collectMenuStats(input), iphoneMenu, BOT_NAME: 'WhiteMD Beta', commandPrefix: '!',
    menuCategoryRows: () => [{ id: '!category:tools', title: 'Tools' }],
    menuHeaderImage: async () => photo, menuReplyChats: chats,
    logger: { warn() {}, info() {}, debug() {}, error() {} },
    withTimeout: (promise) => promise,
    resolveMenuChannel: async () => null, menuChannelUrl: () => 'https://whatsapp.com/channel/test',
    menuProfileText: () => 'profile', tiny: (t) => t, menuTreeText: () => 'tree',
    menuContext: () => ({}), categoryLabel: (c) => c,
    menuMediaFor: async () => ({ image: photo }),
    sendButtons: async (socket, jid, opts) => calls.push({ jid, opts }),
    socket: { sendMessage: async (jid, content) => calls.push({ jid, opts: content }) }
  } }
}
test('actual iPhone sendMenu path sends a photo with category picker, Ping and Owner', async () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/index.js'), 'utf8')
  const { calls, chats, photo, context } = menuContextForTest()
  vm.runInNewContext(source.slice(source.indexOf('async function sendMenu('), source.indexOf('// Chats that recently got the menu')), context)
  await context.sendMenu('test@s.whatsapp.net', 'Tester')
  assert.equal(calls.length, 1)
  assert.equal(calls[0].opts.image, photo)
  assert.equal(calls[0].opts.list.rows[0].id, '!category:tools')
  assert.equal(calls[0].opts.buttons[0].id, '!ping')
  assert.equal(calls[0].opts.buttons[1].id, '!owner')
  assert.ok(chats.has('test@s.whatsapp.net'))
})
test('iPhone menu falls back to the photo menu when buttons are rejected', async () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/index.js'), 'utf8')
  const { calls, context } = menuContextForTest()
  context.sendButtons = async () => { throw new Error('relay rejected') }
  vm.runInNewContext(source.slice(source.indexOf('async function sendMenu('), source.indexOf('// Chats that recently got the menu')), context)
  await context.sendMenu('test@s.whatsapp.net', 'Tester')
  assert.ok(calls.some((c) => c.opts.caption && c.opts.caption.includes('tree')), 'photo menu with command tree still sent')
})
test('fresh or invalid settings default to iPhone; explicit saved styles remain intact', () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/index.js'), 'utf8')
  const { MENU_STYLE_NAMES } = require('../src/lib/menu-presentation')
  for (const [settings, env, expected] of [[{}, {}, 'iphone'], [{ menuStyle: 'invalid' }, { MENU_STYLE: 'invalid' }, 'iphone'], [{ menuStyle: 'number', botMode: 'private' }, {}, 'number'], [{}, { MENU_STYLE: 'list' }, 'list']]) {
    const context = { MENU_STYLE_NAMES, process: { env }, loadSettings: () => settings }
    vm.runInNewContext(source.slice(source.indexOf('function getMenuStyle()'), source.indexOf('function setMenuStyle(')), context)
    assert.equal(context.getMenuStyle(), expected)
  }
})
test('linked menu photos rotate together with the bundled photos, custom keeps priority', async () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/index.js'), 'utf8')
  const settings = {}, config = require('../MENU'), photos = config.menuLocalMedia.map((f) => fs.readFileSync(path.join(__dirname, '../assets', f)))
  let custom = false
  const context = { fs, path, __dirname: path.join(__dirname, '../src'), dataPath: () => custom ? path.join(__dirname, '../assets/menu-3.jpeg') : '/nonexistent-custom-menu', readMenuImage: (f) => fs.readFileSync(f), loadSettings: () => settings, saveSettings: (s) => Object.assign(settings, s) }
  vm.runInNewContext(source.slice(source.indexOf('async function menuMediaFor('), source.indexOf('// iPhone is appearance only')), context)
  // The three owner-linked photos first, then the four bundled photos, wrapping.
  assert.equal(config.menuMedia.length, 3)
  for (const url of config.menuMedia) assert.equal((await context.menuMediaFor(config)).image.url, url)
  for (let i = 0; i < 4; i++) assert.deepEqual((await context.menuMediaFor(config)).image, photos[i])
  assert.equal((await context.menuMediaFor(config)).image.url, config.menuMedia[0])
  custom = true
  assert.deepEqual((await context.menuMediaFor(config)).image, photos[2])
})

test('startup notice sends White MD is now running to the deployer once per start', () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/index.js'), 'utf8')
  assert.ok(source.includes('White MD is now running'))
  assert.ok(source.includes('sendStartupNotice().catch'))
  assert.ok(source.includes('const recipient = deployerJid()'))
  assert.ok(source.includes('startupNoticeSent'))
  assert.ok(source.includes('const media = await menuMediaFor(loadMenu())'))
})
test('unsupported interactive controls retain photo and all actionable choices', async () => {
  const { sendButtons } = require('../src/lib/buttons')
  const previous = process.env.BUTTONS
  process.env.BUTTONS = 'off'
  try {
    const sent = [], image = Buffer.from('photo')
    await sendButtons({ sendMessage: async (jid, content) => sent.push(content) }, 'test', { image, text: 'Welcome', list: { rows: [{ id: '!category:tools', title: 'Tools' }] }, buttons: [{ id: '!ping', text: 'Ping' }, { id: '!owner', text: 'Owner' }] })
    assert.equal(sent[0].image, image)
    for (const command of ['!category:tools', '!ping', '!owner']) assert.ok(sent[0].caption.includes(command))
  } finally { if (previous === undefined) delete process.env.BUTTONS; else process.env.BUTTONS = previous }
})
test('saved iPhone choice is restored without changing saved private/public access', () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/index.js'), 'utf8')
  const { MENU_STYLE_NAMES } = require('../src/lib/menu-presentation')
  const { writeJsonAtomic, readJsonSafe } = require('../src/lib/storage')
  const os = require('node:os')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'iphone-settings-'))
  try {
    for (const mode of ['private', 'public']) {
      const file = path.join(dir, 'settings.json')
      writeJsonAtomic(file, { botMode: mode, prefix: '!' })
      const context = { MENU_STYLE_NAMES, process: { env: {} }, loadSettings: () => readJsonSafe(file), saveSettings: (s) => writeJsonAtomic(file, s) }
      vm.runInNewContext(source.slice(source.indexOf('function getMenuStyle()'), source.indexOf('function ownDmJid()')), context)
      context.setMenuStyle('iphone')
      const restarted = { MENU_STYLE_NAMES, process: { env: {} }, loadSettings: () => readJsonSafe(file) }
      vm.runInNewContext(source.slice(source.indexOf('function getMenuStyle()'), source.indexOf('function setMenuStyle(')), restarted)
      assert.equal(restarted.getMenuStyle(), 'iphone')
      assert.equal(readJsonSafe(file).botMode, mode)
    }
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})
test('actual menustyle command lets the owner select iPhone and rejects non-owners', async () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/index.js'), 'utf8')
  const block = source.slice(source.indexOf("    case 'menustyle': {"), source.indexOf("    case 'ping':", source.indexOf("    case 'menustyle': {")))
  const { MENU_STYLE_NAMES, menustyleDecision } = require('../src/lib/menu-presentation')
  for (const owner of [true, false]) {
    const styles = [], sent = [], views = []
    const context = { resolveMenuStyle, menustyleDecision, MENU_STYLE_NAMES, ownerOrSudo: owner, commandPrefix: '.', isOwnerMessage: () => owner,
      setMenuStyle: (s) => styles.push(s), requesterJid: () => 'owner', sendMenu: async (...a) => views.push(a),
      sendMenuStyleChoice: async () => { throw new Error('unexpected picker') }, menuStyleChoicePending: {}, withMenuLoader: async (_jid, _message, _command, send) => send(),
      socket: { sendMessage: async (jid, content) => sent.push(content) } }
    vm.runInNewContext(`async function run(message,jid,args) { switch('menustyle') {${block}} }`, context)
    await context.run({ key: { fromMe: owner } }, 'owner', ['iphone'])
    assert.deepEqual(styles, owner ? ['iphone'] : [])
    assert.equal(views.length, owner ? 1 : 0)
    assert.equal(sent.length, 1) // owner gets confirmation; non-owner gets an explanation, never silence
    if (!owner) assert.match(sent[0].text, /Only the bot owner/)
  }
})
test('single and multi convenience launch commands pass through the supervisor', () => {
  for (const mode of ['single', 'multi']) {
    const env = {}, calls = []
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, `../src/start-${mode}.js`), 'utf8'), { process: { env }, require: (id) => calls.push(id) })
    assert.equal(env.BOT_MODE, mode)
    assert.deepEqual(calls, ['./start'])
  }
})
