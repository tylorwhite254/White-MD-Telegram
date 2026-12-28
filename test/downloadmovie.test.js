'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { archiveFile, searchFree1080pArchive, searchFree1080pCommons, isReusableArchiveLicense } = require('../src/lib/movies')

test('only explicit public-domain and permissive Creative Commons licenses qualify', () => {
  assert.equal(isReusableArchiveLicense('https://creativecommons.org/publicdomain/mark/1.0/'), true)
  assert.equal(isReusableArchiveLicense('https://creativecommons.org/publicdomain/zero/1.0/'), true)
  assert.equal(isReusableArchiveLicense('https://creativecommons.org/licenses/by/4.0/'), true)
  assert.equal(isReusableArchiveLicense('https://creativecommons.org/licenses/by-sa/4.0/'), true)
  assert.equal(isReusableArchiveLicense('https://creativecommons.org/licenses/by-nc/4.0/'), false)
  assert.equal(isReusableArchiveLicense('https://example.com/license'), false)
})

test('movie search returns only explicitly licensed 1080p-or-better MP4 files', async (t) => {
  const originalFetch = global.fetch
  const calls = []
  global.fetch = async (input) => {
    const url = new URL(input)
    calls.push(url)
    if (url.hostname === 'archive.org' && url.pathname === '/advancedsearch.php') {
      return new Response(JSON.stringify({
        response: {
          docs: [
            { identifier: 'authorized-film', title: 'Authorized Film', year: '1940', licenseurl: 'https://creativecommons.org/licenses/by/4.0/' },
            { identifier: 'restricted-film', title: 'Restricted Film', licenseurl: 'https://example.com/license' }
          ]
        }
      }), { status: 200 })
    }
    if (url.pathname === '/metadata/authorized-film') {
      return new Response(JSON.stringify({
        metadata: {
          title: 'Authorized Film',
          licenseurl: 'https://creativecommons.org/licenses/by/4.0/'
        },
        files: [
          { name: 'film-720.mp4', size: '1200', width: '1280', height: '720' },
          { name: 'film-1080.mp4', size: '3400', width: '1920', height: '1080' }
        ]
      }), { status: 200 })
    }
    throw new Error(`Unexpected request: ${url}`)
  }
  t.after(() => { global.fetch = originalFetch })

  const results = await searchFree1080pArchive('Authorized Film', { limit: 1 })

  assert.equal(results.length, 1)
  assert.equal(results[0].name, 'film-1080.mp4')
  assert.equal(results[0].width, 1920)
  assert.equal(results[0].height, 1080)
  assert.equal(results[0].licenseUrl, 'https://creativecommons.org/licenses/by/4.0/')
  assert.equal(calls.length, 2)
})

test('Commons movie search requires a reusable license, 1080p dimensions, and Wikimedia-hosted media', async (t) => {
  const originalFetch = global.fetch
  global.fetch = async () => new Response(JSON.stringify({
    query: {
      pages: [
        {
          title: 'File:Licensed Film.webm',
          imageinfo: [{
            url: 'https://upload.wikimedia.org/commons/a/ab/licensed.webm',
            mime: 'video/webm',
            size: 4000,
            width: 1920,
            height: 1080,
            extmetadata: {
              LicenseShortName: { value: 'CC BY-SA 4.0' },
              LicenseUrl: { value: 'https://creativecommons.org/licenses/by-sa/4.0/' }
            }
          }]
        },
        {
          title: 'File:Small Film.webm',
          imageinfo: [{
            url: 'https://upload.wikimedia.org/commons/a/ab/small.webm',
            mime: 'video/webm',
            size: 2000,
            width: 1280,
            height: 720,
            extmetadata: { LicenseShortName: { value: 'Public domain' } }
          }]
        }
      ]
    }
  }), { status: 200 })
  t.after(() => { global.fetch = originalFetch })

  const results = await searchFree1080pCommons('Licensed Film', { limit: 1 })

  assert.equal(results.length, 1)
  assert.equal(results[0].title, 'Licensed Film.webm')
  assert.equal(results[0].mimetype, 'video/webm')
  assert.equal(results[0].licenseLabel, 'CC BY-SA 4.0')
  assert.equal(results[0].width, 1920)
  assert.equal(results[0].height, 1080)
})

test('existing Archive downloads still accept MP4 metadata without dimensions', async (t) => {
  const originalFetch = global.fetch
  global.fetch = async () => new Response(JSON.stringify({
    metadata: { title: 'Old Film' },
    files: [{ name: 'film.mp4', size: '1234' }]
  }), { status: 200 })
  t.after(() => { global.fetch = originalFetch })

  const film = await archiveFile('old-film')
  assert.equal(film.name, 'film.mp4')
  assert.equal(film.width, 0)
  assert.equal(film.height, 0)
})
