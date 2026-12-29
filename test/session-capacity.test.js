'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const {
  sessionCapacity, cgroupMemoryLimitBytes, sessionJitterMs, staggerDelayMs, childRestartDelayMs
} = require('../src/lib/session-capacity')

const GB = 1024 ** 3
const ROOT = path.resolve(__dirname, '..')

test('capacity derives from RAM at ~200MB/session plus reserve', () => {
  assert.equal(sessionCapacity({ env: {}, totalMemBytes: 1 * GB, cgroupLimitBytes: null }).maxSessions, 2)
  assert.equal(sessionCapacity({ env: {}, totalMemBytes: 2 * GB, cgroupLimitBytes: null }).maxSessions, 7)
  assert.equal(sessionCapacity({ env: {}, totalMemBytes: 4 * GB, cgroupLimitBytes: null }).maxSessions, 17)
  assert.equal(sessionCapacity({ env: {}, totalMemBytes: 8 * GB, cgroupLimitBytes: null }).maxSessions, 38)
})

test('container limit wins over host RAM (Pterodactyl)', () => {
  const cap = sessionCapacity({ env: {}, totalMemBytes: 64 * GB, cgroupLimitBytes: 2 * GB })
  assert.equal(cap.maxSessions, 7)
  assert.equal(cap.containerLimited, true)
})

test('explicit MAX_SESSIONS wins; tiny hosts are not promised 5 bots', () => {
  assert.equal(sessionCapacity({ env: { MAX_SESSIONS: '50' }, totalMemBytes: 1 * GB, cgroupLimitBytes: null }).maxSessions, 50)
  assert.equal(sessionCapacity({ env: {}, totalMemBytes: 512 * 1024 ** 2, cgroupLimitBytes: null }).maxSessions, 1)
  assert.equal(sessionCapacity({ env: { SESSION_MEMORY_MB: '100', SESSION_RESERVE_MB: '0' }, totalMemBytes: 1 * GB, cgroupLimitBytes: null }).maxSessions, 10)
})

test('cgroup limit parsing handles max/unlimited/missing', () => {
  assert.equal(cgroupMemoryLimitBytes(() => 'max\n'), null)
  assert.equal(cgroupMemoryLimitBytes(() => String(2 * GB)), 2 * GB)
  assert.equal(cgroupMemoryLimitBytes(() => { throw new Error('nope') }), null)
  assert.equal(cgroupMemoryLimitBytes(() => String(2 ** 63 - 4096)), null)
})

test('per-session jitter is stable, bounded and spreads sessions out', () => {
  const phones = Array.from({ length: 50 }, (_, i) => '2547000000' + String(i).padStart(2, '0'))
  const jitters = phones.map((p) => sessionJitterMs(p, 600000))
  assert.ok(jitters.every((j) => j >= 0 && j < 600000))
  assert.equal(sessionJitterMs(phones[0], 600000), jitters[0])
  assert.ok(new Set(jitters).size > 40, 'sessions should not share one phase')
  assert.equal(sessionJitterMs('x', 0), 0)
})

test('stagger and restart delays grow and carry jitter', () => {
  assert.equal(staggerDelayMs(0, 2000), 0)
  assert.equal(staggerDelayMs(9, 2000), 18000)
  assert.equal(staggerDelayMs(9, 0), 0)
  assert.ok(childRestartDelayMs(1, '2547') >= 1000)
  assert.ok(childRestartDelayMs(10, '2547') > childRestartDelayMs(1, '2547'))
  assert.notEqual(childRestartDelayMs(3, '254700000001'), childRestartDelayMs(3, '254700000002'))
})

test('managers wire capacity, staggering, pairing cap and orphan guard', () => {
  const tg = fs.readFileSync(path.join(ROOT, 'src/telegram-manager.js'), 'utf8')
  const mgr = fs.readFileSync(path.join(ROOT, 'src/manager.js'), 'utf8')
  const idx = fs.readFileSync(path.join(ROOT, 'src/index.js'), 'utf8')
  assert.match(tg, /sessionCapacity\(\)/)
  assert.match(tg, /startSessionStaggered/)
  assert.match(tg, /MAX_CONCURRENT_PAIRINGS/)
  assert.match(tg, /childRestartDelayMs\(entry\.restarts, phone\)/)
  assert.match(mgr, /sessionCapacity\(\)/)
  assert.match(mgr, /staggerDelayMs\(i, SESSION_START_INTERVAL_MS\)/)
  assert.match(idx, /sessionJitterMs\(SESSION_STORE_KEY/)
  assert.match(idx, /WHITE_MD_CHILD.*orphanGuard|orphanGuard/)
  assert.doesNotMatch(tg, /130 \* 1024/)
})
