import assert from 'node:assert/strict'
import test from 'node:test'
import { checkDirectory, idFiles, loadNames, readIdCatalog, readRows, spatialFiles } from './catalog-files.ts'
import { lookupShard, packPlaces, searchCard, type LocalDirectory, type PlaceFile } from './local-catalog.ts'
import { BROWSE_REGIONS } from './regions.ts'
import type { ScenicArea } from './place-types.ts'

const place = (slug: string): ScenicArea => ({ slug, name_zh: slug, name_en: slug, pinyin: '', province_zh: '浙江省',
  province_en: 'Zhejiang', city_zh: '杭州市', latitude: 30, longitude: 120, grade: null,
  coordinate_source: 'wikidata', profile_url: '', guide_url: '' })
const source = (file: string, count: number): PlaceFile => ({ file, count, bounds: [119, 29, 121, 31] })

test('the release directory needs every region and complete, distinct city files', () => {
  const fixture = (): LocalDirectory => ({
    metadata: { snapshot: null, count: 0, retrievedAt: '', totalCount: BROWSE_REGIONS.length }, spatial: [],
    regions: Object.fromEntries(BROWSE_REGIONS.map(region => [region.id, [{ ...source(region.id, 1), city: '', en: '' }]])),
  })
  const valid = fixture()
  assert.equal(checkDirectory(valid), valid)
  const guide = fixture()
  const label = { zh: '看水景', en: 'Pond views' }
  guide.guides = { queries: { 看水景: 0 },
    results: [{ title: label, label, theme: 'gardens', ids: ['garden'] }] }
  assert.equal(checkDirectory(guide), guide)
  guide.guides.queries.看水景 = 1
  assert.throws(() => checkDirectory(guide), /Invalid theme guides/)
  guide.guides.queries.看水景 = 0
  guide.guides.results[0].ids.push('garden')
  assert.throws(() => checkDirectory(guide), /Invalid theme guides/)
  const absent = fixture()
  delete absent.regions.taiwan
  assert.throws(() => checkDirectory(absent))
  const inconsistent = fixture()
  inconsistent.regions.beijing[0].parts = [source('one', 1), source('two', 1)]
  assert.throws(() => checkDirectory(inconsistent))
  const duplicate = fixture()
  duplicate.regions['hong-kong'][0].file = 'macao'
  assert.throws(() => checkDirectory(duplicate))
})

test('malformed successful indexes retry through the JSON copy and reload only the bad response', async t => {
  const { signal } = new AbortController()
  const calls: [string, RequestCache | undefined][] = []
  const valid = { park: [searchCard(place('park'), 'city')] }
  let broken = true
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    calls.push([url, init.cache])
    if (url.startsWith('/data/names-test')) return Response.json(broken && url.endsWith('.gz') ? { park: [null] } : valid)
    if (url.includes('near-120-30')) return Response.json({ west: [[120, 500]] })
    if (url.includes('ids-')) return Response.json({ a: 12 })
    return Response.json(packPlaces([place('a')]))
  })
  assert.deepEqual(await loadNames('names-test', signal), valid)
  assert.deepEqual(calls.map(row => row[0]), ['/data/names-test.gz', '/data/names-test'])
  broken = false
  await loadNames('names-test', signal)
  assert.equal(calls.at(-1)?.[1], 'reload')
  await loadNames('names-test', signal)
  assert.equal(calls.at(-1)?.[1], 'no-cache')
  const failure = { failed: true, files: new Set() }
  assert.deepEqual(await idFiles(['a'], signal), failure)
  assert.deepEqual(await spatialFiles({ spatial: ['local/v2/near-120-30.json'] }, place('a'), signal), failure)
  await assert.rejects(readRows({ file: 'city', count: 2 }, signal), /incomplete/)
  assert.deepEqual(await readRows({ file: 'city', count: 1 }, signal), [place('a')])
  assert.equal(calls.at(-1)?.[1], 'reload')
})

test('malformed preview fields cannot be passed to location, sorting or filter code', async t => {
  const card = searchCard(place('park'), 'city')
  let data: unknown = {}
  t.mock.method(globalThis, 'fetch', async () => Response.json(data))
  const signal = new AbortController().signal
  for (const [field, bad] of [[4, {}], [6, -181], [7, 91], [10, '5 stars'], [13, 'park'], [19, ['US']], [20, {}]] as const) {
    const copy = [...card]
    data = { park: [Object.assign(copy, { [field]: bad })] }
    await assert.rejects(loadNames('preview-' + field, signal), /Invalid local index/)
  }
  data = { park: [[...card, null, '西湖区', 'Xihu District']] }
  assert.deepEqual(await loadNames('preview-good', signal), data)
})

test('nearby and highlight indexes keep surviving files and distinguish cancelled reads from failures', async t => {
  const { signal } = new AbortController()
  const directory = { spatial: ['local/v2/near-119-30.json', 'local/v2/near-120-30.json'] }
  const center = { latitude: 30.25, longitude: 120 }
  let offline = true
  t.mock.method(globalThis, 'fetch', async (input: string) => {
    if (input.includes('near-119-')) return Response.json({ west: [[119.99, 30.25]], far: [[119.01, 30.1]] })
    if (input.includes('ids-' + lookupShard('a') + '.')) return Response.json({ a: 'west' })
    if (offline) return new Response(null, { status: 503 })
    if (input.includes('near-120-')) return Response.json({ east: [[120.01, 30.25]], west: [[120, 30.25]] })
    return Response.json({ b: 'east' })
  })
  const partial = { files: new Set(['west']), failed: true }
  assert.deepEqual(await spatialFiles(directory, center, signal), partial)
  assert.deepEqual(await idFiles(['a', 'b'], signal), partial)
  offline = false
  const complete = { files: new Set(['west', 'east']), failed: false }
  assert.deepEqual(await spatialFiles(directory, center, signal), complete)
  assert.deepEqual(await idFiles(['a', 'b'], signal), complete)
  assert.deepEqual(await spatialFiles({ spatial: [] }, center, signal), { files: new Set(), failed: false })
  await assert.rejects(spatialFiles(directory, center, AbortSignal.abort()), { name: 'AbortError' })
  await assert.rejects(idFiles(['a', 'b'], AbortSignal.abort()), { name: 'AbortError' })
})

test('an ID selection keeps the requested rows, reuses them across removals, and retries incomplete files', async t => {
  const signal = new AbortController().signal
  const files = new Map([['ok', source('ok', 3)], ['broken', source('broken', 1)]])
  let broken = true
  const reads: string[] = []
  t.mock.method(globalThis, 'fetch', async (input: string) => {
    const file = input.replace(/^\/data\//, '').replace(/\.gz$/, '')
    reads.push(file)
    if (file === 'broken') {
      if (broken) return new Response(null, { status: 503 })
      return Response.json(packPlaces([place('c')]))
    }
    if (file === 'ok') return Response.json(packPlaces(['a', 'b', 'unrelated'].map(place)))
    return Response.json({ a: 'ok', b: 'ok', c: 'broken', wrong: 'unknown' })
  })
  const initial = await readIdCatalog(['a', 'b', 'c', 'legacy'], files, new Map(), signal, () => {})
  assert.equal(initial.failed, true)
  assert.deepEqual([...initial.found.keys()], ['a', 'b'])
  assert.equal(reads.filter(file => file === 'ok').length, 1)
  reads.length = 0
  broken = false
  const next = await readIdCatalog(['b', 'c'], files, initial.found, signal, rows => assert.deepEqual(rows, [place('b')]))
  assert.equal(next.failed, false)
  assert.deepEqual([...next.found.keys()], ['b', 'c'])
  assert.deepEqual(reads, ['local/v2/ids-' + lookupShard('c') + '.json', 'broken'])
  reads.length = 0
  await readIdCatalog(['b'], files, next.found, signal, () => {})
  assert.deepEqual(reads, [])
  assert.equal((await readIdCatalog(['legacy'], files, next.found, signal, () => {})).failed, false)
  assert.equal((await readIdCatalog(['wrong'], files, next.found, signal, () => {})).failed, true)
})

test('a cancelled multi-city selection stops dequeuing and never publishes late results', async t => {
  const controller = new AbortController()
  let reads = 0
  t.mock.method(globalThis, 'fetch', async () => {
    reads++
    await Promise.resolve()
    controller.abort()
    return Response.json({})
  })
  const ids = Array.from({ length: 500 }, (_, index) => 'item-' + index)
  await assert.rejects(readIdCatalog(ids, new Map(), new Map(), controller.signal, () => assert.fail('late rows')), { name: 'AbortError' })
  assert.ok(reads > 0 && reads <= 8)
})
