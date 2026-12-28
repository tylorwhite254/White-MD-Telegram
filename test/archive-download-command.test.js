'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { bestMp4, findMovie } = require('../src/lib/archive-download')
const downloadmovie = require('../src/plugins/downloadmovie')

function jsonResponse(body) {
  return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
}

test('bestMp4 prefers height, then width, then file size', () => {
  const best = bestMp4([
    { name: 'small.mp4', width: 640, height: 360, size: 100 },
    { name: 'hd.mp4', width: 1280, height: 720, size: 200 },
    { name: 'full-hd.mp4', width: 1920, height: 1080, size: 300 },
    { name: 'notes.txt', width: 9999, height: 9999, size: 9999 }
  ])
  assert.equal(best.name, 'full-hd.mp4')
})

test('movie metadata requests run concurrently and preserve search ranking', async (t) => {
  const originalFetch = global.fetch
  const metadataCalls = []
  let release
  const gate = new Promise((resolve) => { release = resolve })
  global.fetch = async (input) => {
    const url = new URL(input)
    if (url.pathname === '/advancedsearch.php') {
      return jsonResponse({ response: { docs: [
        { identifier: 'first', title: 'First Film' },
        { identifier: 'second', title: 'Second Film' }
      ] } })
    }
    const identifier = decodeURIComponent(url.pathname.slice('/metadata/'.length))
    metadataCalls.push(identifier)
    await gate
    return jsonResponse({ files: [{ name: `${identifier}.mp4`, height: 1080, width: 1920, size: 1000 }] })
  }
  t.after(() => { global.fetch = originalFetch })

  const pending = findMovie('Film')
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(metadataCalls.sort(), ['first', 'second'])
  release()
  const film = await pending
  assert.equal(film.identifier, 'first')
  assert.equal(film.url, 'https://archive.org/download/first/first.mp4')
})

test('an exact movie title wins over a trailer or interview', async (t) => {
  const originalFetch = global.fetch
  global.fetch = async (input) => {
    const url = new URL(input)
    if (url.pathname === '/advancedsearch.php') {
      return jsonResponse({ response: { docs: [
        { identifier: 'trailer', title: 'Night of the Living Dead Trailer' },
        { identifier: 'movie', title: 'Night of the Living Dead' }
      ] } })
    }
    const identifier = url.pathname.endsWith('/trailer') ? 'trailer' : 'movie'
    return jsonResponse({ files: [{ name: `${identifier}.mp4`, height: 1080, size: 1000 }] })
  }
  t.after(() => { global.fetch = originalFetch })
  const film = await findMovie('Night of the Living Dead')
  assert.equal(film.identifier, 'movie')
})

test('downloadmovie searches the uploaded title and sends the best MP4', async (t) => {
  const originalFetch = global.fetch
  const requests = []
  global.fetch = async (input) => {
    const url = new URL(input)
    requests.push(url)
    if (url.pathname === '/advancedsearch.php') {
      assert.match(url.searchParams.get('q'), /title:\("Night of the Living Dead"\) AND mediatype:movies/)
      return jsonResponse({ response: { docs: [{ identifier: 'night', title: 'Night of the Living Dead', year: 1968 }] } })
    }
    if (url.pathname === '/metadata/night') {
      return jsonResponse({ files: [
        { name: 'night-720.mp4', width: 1280, height: 720, size: 2000 },
        { name: 'night-1080.mp4', width: 1920, height: 1080, size: 3000 }
      ] })
    }
    throw new Error(`Unexpected request: ${url}`)
  }
  t.after(() => { global.fetch = originalFetch })

  const sent = []
  await downloadmovie.execute({
    socket: { sendMessage: async (_jid, payload) => { sent.push(payload) } },
    message: { key: { id: 'test' } },
    jid: 'test-chat',
    args: ['Night', 'of', 'the', 'Living', 'Dead'],
    logger: { error: (...args) => { throw new Error(JSON.stringify(args)) } }
  })

  const document = sent.find((payload) => payload.document)
  assert.ok(document)
  assert.equal(document.document.url, 'https://archive.org/download/night/night-1080.mp4')
  assert.equal(document.fileName, 'night-1080.mp4')
  assert.equal(document.mimetype, 'video/mp4')
  assert.match(document.caption, /Night of the Living Dead \(1968\)/)
  assert.match(document.caption, /1920×1080/)
})

test('downloadmovie returns a direct link when the MP4 exceeds the send limit', async (t) => {
  const originalFetch = global.fetch
  global.fetch = async (input) => {
    const url = new URL(input)
    if (url.pathname === '/advancedsearch.php') {
      return jsonResponse({ response: { docs: [{ identifier: 'large', title: 'Large Film' }] } })
    }
    return jsonResponse({ files: [{ name: 'large.mp4', height: 2160, size: 800 * 1024 * 1024 }] })
  }
  t.after(() => { global.fetch = originalFetch })

  const sent = []
  await downloadmovie.execute({
    socket: { sendMessage: async (_jid, payload) => { sent.push(payload) } },
    message: {}, jid: 'test-chat', args: ['Large', 'Film']
  })
  assert.equal(sent.some((payload) => payload.document), false)
  assert.match(sent.at(-1).text, /https:\/\/archive\.org\/download\/large\/large\.mp4/)
  assert.match(sent.at(-1).text, /above the 700\.0 MB send limit/)
})
