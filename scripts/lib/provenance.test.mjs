import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createRecorder } from './provenance.mjs'

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'seekscape-provenance-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  return createRecorder(root)
}
async function history(r) {
  const names = await readdir(r.absolute('data-records/history'))
  return Promise.all(names.map(name => r.json(`data-records/history/${name}`)))
}

test('cache reuse does not fetch again or change the original acquisition time', async t => {
  const r = await fixture(t)
  let calls = 0
  const args = { path: 'raw/places.json', url: 'https://example.test/places?version=1', sourceId: 'sample', validate: bytes => JSON.parse(bytes), fetcher: async () => { calls++; return new Response('{"value":1}') } }
  const first = await r.acquire(args)
  const second = await r.acquire(args)
  assert.equal(calls, 1)
  assert.equal(second.cacheHit, true)
  assert.equal(second.downloadedAt, first.downloadedAt)
  const events = await history(r)
  assert.equal(events.filter(e => e.mode === 'network').length, 1)
  assert.equal(events.filter(e => e.mode === 'cache-reuse').length, 1)
})

test('refresh preserves old bytes and version snapshots resist in-place writes', async t => {
  const r = await fixture(t)
  let version = 1
  const args = { path: 'raw/places.json', url: 'https://example.test/data', sourceId: 'sample', fetcher: async () => new Response(JSON.stringify({ version: version++ })) }
  await r.acquire(args)
  await r.acquire({ ...args, refresh: true })
  const events = await history(r)
  const old = events.find(e => e.mode === 'network' && e.artifact.sha256 === e.previousArtifact?.sha256) ?? events.find(e => e.mode === 'network' && !e.previousArtifact)
  await writeFile(r.absolute('raw/places.json'), 'edited in place')
  assert.equal((await readFile(r.absolute(old.artifact.storedPath))).toString(), '{"version":1}')
  assert.equal(events.filter(e => e.mode === 'network').length, 2)
})

test('request changes and checksum changes invalidate a cache', async t => {
  const r = await fixture(t)
  let calls = 0
  const args = { path: 'raw/places.json', sourceId: 'sample', url: 'https://example.test/data?q=a', fetcher: async () => { calls++; return new Response(`{"value":${calls}}`) } }
  await r.acquire(args)
  await r.acquire({ ...args, url: 'https://example.test/data?q=b' })
  await writeFile(r.absolute('raw/places.json'), '{"tampered":true}')
  await r.acquire({ ...args, url: 'https://example.test/data?q=b' })
  assert.equal(calls, 3)
  assert.equal((await history(r)).filter(e => e.type === 'cache-validation').length, 2)
})

test('failed or malformed responses leave a valid cache intact and record failure', async t => {
  const r = await fixture(t)
  const args = { path: 'raw/places.json', sourceId: 'sample', url: 'https://example.test/data', validate: bytes => JSON.parse(bytes), fetcher: async () => new Response('{"valid":true}') }
  await r.acquire(args)
  await assert.rejects(r.acquire({ ...args, refresh: true, fetcher: async () => new Response('outage', { status: 503 }) }), /503/)
  await assert.rejects(r.acquire({ ...args, refresh: true, fetcher: async () => new Response('not json') }))
  assert.equal((await readFile(r.absolute(args.path))).toString(), '{"valid":true}')
  assert.equal((await history(r)).filter(e => e.status === 'failed').length, 2)
})

test('legacy caches retain an unknown fetch date, including when re-used', async t => {
  const r = await fixture(t)
  await r.atomic('raw/old.json', '{"old":true}')
  const result = await r.acquire({ path: 'raw/old.json', url: 'https://example.test/data', sourceId: 'sample', fetcher: () => { throw new Error('Network must not be used') } })
  assert.equal(result.downloadedAt, null)
  assert.equal((await history(r))[0].downloadTimeEvidence, 'unrecorded-legacy-cache')
})

test('concurrent events and processing runs retain independent logs and lineage', async t => {
  const r = await fixture(t)
  await Promise.all(Array.from({ length: 12 }, (_, index) => r.event({ type: 'sample', index })))
  assert.equal((await history(r)).length, 12)
  await r.atomic('input.txt', 'input')
  await r.atomic('transform.mjs', '/* revision */')
  await r.atomic('data-records/pipeline.json', JSON.stringify({ steps: [{ id: 'sample-step', inputs: ['input.txt'], outputs: ['output.txt'], reports: ['output.txt'], code: ['transform.mjs'], rules: ['example transform'] }] }))
  await r.runStep('sample-step', process.execPath, ['-e', "require('fs').writeFileSync('output.txt', require('fs').readFileSync('input.txt')); console.log('processed')"])
  await assert.rejects(r.runStep('sample-step', process.execPath, ['-e', 'process.exit(2)']), /exited 2/)
  const events = await history(r)
  const start = events.find(e => e.type === 'processing-start')
  const ends = events.filter(e => e.type === 'processing-end')
  assert.equal(start.inputs[0].path, 'input.txt')
  assert.ok(start.code[0].storedPath)
  assert.equal(ends.filter(e => e.status === 'success').length, 1)
  assert.equal(ends.filter(e => e.status === 'failed').length, 1)
  const success = ends.find(e => e.status === 'success')
  assert.equal(success.outputs[0].sha256, start.inputs[0].sha256)
  assert.match(await readFile(r.absolute(success.log.path), 'utf8'), /processed/)
})
