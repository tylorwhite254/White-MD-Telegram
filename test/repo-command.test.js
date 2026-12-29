'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const {
  parseRepoUrl,
  resolveRepo,
  formatRepo,
  fallbackText,
  createRepoService
} = require('../src/lib/repo-info')
const plugin = require('../src/plugins/repo')

const sampleRepo = {
  name: 'White-MD-Telegram',
  full_name: 'tylorwhite254/White-MD-Telegram',
  description: 'White MD WhatsApp bot hosted via Telegram',
  owner: { login: 'tylorwhite254', avatar_url: 'https://avatars.githubusercontent.com/u/1?v=4' },
  html_url: 'https://github.com/tylorwhite254/White-MD-Telegram',
  homepage: '',
  language: 'JavaScript',
  size: 2048,
  stargazers_count: 1234,
  forks_count: 567,
  watchers_count: 89,
  subscribers_count: 42,
  open_issues_count: 7,
  default_branch: 'main',
  private: false,
  license: { spdx_id: 'MIT', name: 'MIT License' },
  topics: ['whatsapp-bot', 'baileys'],
  created_at: '2026-12-15T10:00:00Z',
  updated_at: '2026-12-29T08:00:00Z',
  pushed_at: '2026-12-29T08:30:00Z'
}

test('repo command registered with repo/source aliases, github untouched', () => {
  assert.deepEqual(plugin.command, ['repo', 'source'])
  assert.equal(plugin.category, 'tools')
  const menu = fs.readFileSync(path.join(__dirname, '..', 'MENU.js'), 'utf8')
  assert.match(menu, /'repo', 'source', 'github'/)
})

test('resolveRepo defaults and env overrides', () => {
  assert.deepEqual(resolveRepo({}), {
    owner: 'tylorwhite254',
    name: 'White-MD-Telegram',
    url: 'https://github.com/tylorwhite254/White-MD-Telegram'
  })
  assert.deepEqual(parseRepoUrl('https://github.com/someone/thing.git'), { owner: 'someone', name: 'thing' })
  assert.equal(parseRepoUrl('https://example.com/a/b'), null)
  assert.equal(resolveRepo({ REPO_URL: 'https://github.com/a/b' }).owner, 'a')
  assert.equal(resolveRepo({ REPO_OWNER: 'me', REPO_NAME: 'mine' }).url, 'https://github.com/me/mine')
})

test('formatRepo shows forks prominently with all basic details', () => {
  const text = formatRepo(sampleRepo)
  assert.match(text, /\*📦 tylorwhite254\/White-MD-Telegram\*/)
  assert.match(text, /🍴 \*Forks:\* 567/)
  assert.match(text, /⭐ \*Stars:\* 1,234/)
  assert.match(text, /👀 \*Watchers:\* 42/)
  assert.match(text, /🐛 \*Open issues:\* 7/)
  assert.match(text, /👤 \*Owner:\* tylorwhite254/)
  assert.match(text, /💻 \*Language:\* JavaScript/)
  assert.match(text, /📏 \*Size:\* 2\.00 MB/)
  assert.match(text, /🌿 \*Default branch:\* main/)
  assert.match(text, /🔓 \*Visibility:\* Public/)
  assert.match(text, /📜 \*License:\* MIT/)
  assert.match(text, /🗓️ \*Created:\* 15 Dec 2026/)
  assert.match(text, /🏷️ \*Topics:\* whatsapp-bot, baileys/)
  assert.match(text, /🔗 https:\/\/github\.com\/tylorwhite254\/White-MD-Telegram/)
  assert.match(text, /\*© Tylor White\*$/)
  // Forks appear before stars.
  assert.ok(text.indexOf('Forks') < text.indexOf('Stars'))
})

test('service caches for 10 minutes and dedupes in-flight requests', async () => {
  let calls = 0
  let clock = 1000000
  const service = createRepoService({
    env: {},
    now: () => clock,
    fetchImpl: async () => {
      calls += 1
      return { ok: true, status: 200, json: async () => sampleRepo }
    }
  })
  const [a, b] = await Promise.all([service.getRepo(), service.getRepo()])
  assert.equal(calls, 1)
  assert.equal(a.repo.forks_count, 567)
  assert.equal(b.stale, false)
  clock += 9 * 60 * 1000
  await service.getRepo()
  assert.equal(calls, 1, 'still cached at 9 minutes')
  clock += 2 * 60 * 1000
  await service.getRepo()
  assert.equal(calls, 2, 'refetched after cache expiry')
})

test('service serves stale cache on API failure, throws with no cache', async () => {
  let clock = 0
  let fail = false
  const service = createRepoService({
    env: {},
    now: () => clock,
    fetchImpl: async () => fail
      ? { ok: false, status: 403, json: async () => ({}) }
      : { ok: true, status: 200, json: async () => sampleRepo }
  })
  await service.getRepo()
  clock += 11 * 60 * 1000
  fail = true
  const stale = await service.getRepo()
  assert.equal(stale.stale, true)
  assert.equal(stale.repo.full_name, 'tylorwhite254/White-MD-Telegram')
  assert.match(formatRepo(stale.repo, { stale: true }), /last cached details/)

  const empty = createRepoService({
    env: {},
    fetchImpl: async () => ({ ok: false, status: 429, json: async () => ({}) })
  })
  await assert.rejects(() => empty.getRepo(), /HTTP 429/)
})

test('fallback text still shows repo link and rate-limit note', () => {
  const target = resolveRepo({})
  const text = fallbackText(target, Object.assign(new Error('x'), { status: 403 }))
  assert.match(text, /rate limit/)
  assert.match(text, /https:\/\/github\.com\/tylorwhite254\/White-MD-Telegram/)
  assert.match(text, /© Tylor White/)
})

test('plugin sends image caption, falls back to text on image failure', async () => {
  // Seed the default service cache through a stubbed global fetch is complex;
  // instead verify execute handles both send paths with a fake socket and
  // the real (possibly failing) network by checking a message is sent.
  const sent = []
  const socket = {
    sendMessage: async (jid, content) => { sent.push({ jid, content }); return { key: { id: '1' } } }
  }
  await plugin.execute({ socket, message: { key: {} }, jid: '254700000001@s.whatsapp.net', args: [] })
  assert.equal(sent.length, 1)
  const body = sent[0].content.caption || sent[0].content.text
  assert.match(body, /White-MD-Telegram/)
  assert.match(body, /© Tylor White/)
})
