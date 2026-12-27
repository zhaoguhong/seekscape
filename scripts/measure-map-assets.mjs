// Measure transfers at the server. Playwright routing would disable the HTTP cache.
import assert from 'node:assert/strict'
import { readFile, realpath } from 'node:fs/promises'
import { createServer } from 'node:http'
import { join, sep } from 'node:path'
import { chromium, webkit } from '@playwright/test'

const root = await realpath(process.argv.slice(2).find(arg => !arg.startsWith('--')) ?? 'dist')
const ephemeral = process.argv.includes('--ephemeral')
const check = process.argv.includes('--check')
const requests = []
const server = createServer(async (request, response) => {
  try {
    const path = new URL(request.url, 'http://localhost').pathname
    assert(/^\/(?:$|(?:data|assets)\/[\w./-]+$)/.test(path))
    const asset = /^\/assets\/.+\.(?:js|css)$/.test(path)
    const file = await realpath(join(root, path === '/' ? 'index.html' : path + (asset ? '.gz' : '')))
    assert(file.startsWith(root + sep))
    const bytes = await readFile(file)
    if (asset && /^\/assets\/(?:maplibre|TravelMap|MapFallback)-/.test(path)) requests.push({ path, bytes: bytes.length })
    response.writeHead(200, {
      'Content-Length': bytes.length,
      'Content-Type': path === '/' ? 'text/html' : path.endsWith('.js') ? 'text/javascript'
        : path.endsWith('.css') ? 'text/css' : 'application/octet-stream',
      'Cache-Control': asset ? 'public, max-age=31536000, immutable' : 'no-cache',
      // No tile traffic. Test the worker with a same-origin script policy.
      ...(path === '/' ? { 'Content-Security-Policy': "connect-src 'self'; script-src 'self'; worker-src 'self' blob:" } : {}),
      ...(asset ? { 'Content-Encoding': 'gzip' } : {}),
    })
    response.end(bytes)
  } catch {
    response.writeHead(404).end()
  }
})

async function measure(engine) {
  const options = engine === chromium ? { args: ['--enable-unsafe-swiftshader'] } : {}
  // An empty profile path creates a fresh temporary profile, never the user's own.
  const browser = ephemeral ? await engine.launch(options) : await engine.launchPersistentContext('', options)
  try {
    const page = await browser.newPage()
    const workers = []
    page.on('worker', worker => workers.push(worker.url()))
    await page.addInitScript(() => {
      const original = window.fetch
      window.fetch = (url, ...args) => String(url).startsWith('https://tiles.openfreemap.org/')
        ? Promise.resolve(Response.json({ version: 8, sources: {}, layers: [{ id: 'bg', type: 'background' }],
          glyphs: location.origin + '/fonts/{fontstack}/{range}.pbf' }))
        : original(url, ...args)
    })
    for (const visit of ['cold', 'warm']) {
      requests.length = 0
      workers.length = 0
      await page.goto('http://127.0.0.1:' + server.address().port + '/?view=saved&lang=en&v=' + visit)
      await page.locator('[data-map-status="ready"]').waitFor()
      await page.waitForLoadState('networkidle')
      if (visit === 'cold') assert(requests.some(r => r.path.includes('maplibre-gl-worker')))
      if (check) {
        assert(!requests.some(r => r.path.includes('/MapFallback-')), engine.name() + ': optional sketch loaded on a healthy map')
        assert(workers.some(url => url.startsWith('blob:')), engine.name() + ': local map worker missing')
        assert.equal(new Set(requests.map(r => r.path)).size, requests.length, engine.name() + ': duplicate transfer')
        if (visit === 'warm') assert.equal(requests.length, 0, engine.name() + ': map assets downloaded again')
      }
      console.log(engine.name(), ephemeral ? 'ephemeral' : 'persistent', visit,
        requests.reduce((sum, r) => sum + r.bytes, 0), 'bytes', requests.map(r => r.path))
    }
  } finally {
    await browser.close()
  }
}

await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
try {
  await measure(chromium)
  await measure(webkit)
} finally {
  server.close()
}
