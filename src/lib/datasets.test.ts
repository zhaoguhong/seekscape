import { test } from 'node:test'
import assert from 'node:assert/strict'
import { gzipSync } from 'node:zlib'
import { applyGradeEnrichments, assembleCatalog, datasetRequest, decodeDatasetResponse, loadDataset, preloadDataset, seedPlaces, type CatalogSeed } from './datasets.ts'
import { validatePlace } from './catalog-validation.ts'
import { mobileMapPadding } from './map-layout.ts'
import type { ScenicArea } from './scenic.ts'

const sample = { name: '九溪十八涧', coordinates: [120.1, 30.2], tags: ['trail', '溪谷'] }

test('grade patches cannot promote internal features, and the roster date retains its actual precision', () => {
  const source: ScenicArea = { slug: 'site', name_zh: '景区', name_en: 'Scenic area', pinyin: 'jing qu',
    province_zh: '浙江省', province_en: 'Zhejiang', city_zh: '杭州市', latitude: 30, longitude: 120,
    grade: null, coordinate_source: 'openstreetmap', profile_url: '', guide_url: '' }
  const patch = { grade: '4A' as const, grade_snapshot: '2026-08', grade_source_url: 'https://ct.zj.gov.cn/list' }
  for (const feature of [{ scope: 'trail' as const }, { subtype: 'peak' }, { subtype: 'pavilion' },
    { subtype: 'cave_entrance' }, { subtype: 'lake' }]) {
    assert.throws(() => applyGradeEnrichments([{ ...source, ...feature }], { site: patch }), /grade target/)
    assert.throws(() => validatePlace({ ...source, ...feature, ...patch }), /grade/)
  }
  const [site] = applyGradeEnrichments([source], { site: patch })
  validatePlace(site)
  assert.equal(site.grade_snapshot, '2026-08')
  validatePlace({ ...site, grade_snapshot: '2024-02-29' })
  for (const value of ['2026-00', '2026-02-29', '2026-06-31', 'pending'])
    assert.throws(() => validatePlace({ ...site, grade_snapshot: value }), /grade/)
})

test('stream loader handles gzip and JSON already decoded by the hosting service', async () => {
  const json = JSON.stringify(sample)
  assert.deepEqual(await decodeDatasetResponse(new Response(gzipSync(json))), sample)
  assert.deepEqual(await decodeDatasetResponse(new Response(json, { headers: { 'content-encoding': 'gzip' } })), sample)
})

test('stream loader recognizes a gzip header split across network chunks', async () => {
  const bytes = gzipSync(JSON.stringify(sample))
  let offset = 0
  const stream = new ReadableStream({ pull(controller) { if (offset === bytes.length) controller.close(); else controller.enqueue(bytes.subarray(offset, ++offset)) } })
  assert.deepEqual(await decodeDatasetResponse(new Response(stream)), sample)
})

test('broken dataset streams reject rather than returning a partial catalog', async () => {
  await assert.rejects(() => decodeDatasetResponse(new Response(null)), /Missing dataset body/)
  await assert.rejects(() => decodeDatasetResponse(new Response(gzipSync('{').subarray(0, 5))))
  await assert.rejects(() => decodeDatasetResponse(new Response('{')))
  const stream = new ReadableStream({ start(controller) { controller.enqueue(new TextEncoder().encode('[{')); controller.error(new Error('Connection lost')) } })
  await assert.rejects(() => decodeDatasetResponse(new Response(stream)), /Connection lost/)
})

test('seed and full catalog preserve identities, language links and dated rating overlays without mutating inputs', () => {
  const place: ScenicArea = { slug: 'lake', name_zh: '西湖', name_en: 'West Lake', pinyin: 'xi hu', province_zh: '浙江省', province_en: 'Zhejiang', city_zh: '杭州市', city_en: 'Hangzhou', latitude: 30.2, longitude: 120.1, grade: '5A', coordinate_source: 'wikidata', profile_url: '', guide_url: '' }
  const seed = { base: [place], extra: [], enrichments: { lake: { guide_links: { zh: { url: 'https://zh.wikipedia.org/wiki/西湖', language: 'zh', provider: 'Wikipedia', kind: 'encyclopedia' } } } }, metadata: { snapshot: '2025-06-03', count: 1, retrievedAt: '2025-06-04' } } satisfies CatalogSeed
  const peak = { ...place, slug: 'peak', name_zh: '五云山', grade: null } as ScenicArea
  const rated = { ...place, slug: 'village', name_zh: '下姜村', grade: null } as ScenicArea
  const before = JSON.stringify({ seed, peak, rated })
  const extras = { index: { version: 1, columns: 'slug,name_zh,name_en,region_id,city_zh,city_en,latitude,longitude,category,scope,subtype,pinyin,district_zh,aliases,name_en_source'.split(','), rows: [] }, additional: [peak], ratedOsm: [rated], voyage: [], voyagePatches: { lake: { guide_links: { en: { url: 'https://en.wikivoyage.org/wiki/Hangzhou', language: 'en' as const, provider: 'Wikivoyage', kind: 'travelGuide' as const } } } }, grades: { village: { grade: '4A' as const, grade_snapshot: '2024-09-01', grade_source_url: 'https://ct.zj.gov.cn/list', grade_official_name: '下姜村' } } }
  assert.equal(seedPlaces(seed)[0].grade_snapshot, '2025-06-03')
  const all = assembleCatalog(seed, extras)
  assert.deepEqual(new Set(all.map(p => p.slug)), new Set(['lake', 'peak', 'village']))
  const lake = all.find(p => p.slug === 'lake')!
  assert.equal(lake.guide_links?.zh?.language, 'zh')
  assert.equal(lake.guide_links?.en?.language, 'en')
  assert.equal(lake.grade_snapshot, '2025-06-03')
  assert.equal(all.find(p => p.slug === 'peak')?.grade, null)
  assert.equal(all.find(p => p.slug === 'village')?.scope, 'site')
  assert.equal(all.find(p => p.slug === 'village')?.grade_source_url, extras.grades.village.grade_source_url)
  assert.equal(JSON.stringify({ seed, peak, rated }), before)
})

test('phone camera padding accounts for panels, safe areas and keyboard-sized viewports', () => {
  const peek = mobileMapPadding(782, false, false)
  const detail = mobileMapPadding(782, false, true)
  const filters = mobileMapPadding(782, true, false)
  assert.ok(peek.bottom < detail.bottom && detail.bottom < filters.bottom)
  assert.equal(mobileMapPadding(782, false, false, 34).bottom - peek.bottom, 34)
  for (const height of [180, 256, 320, 678, 782]) for (const expanded of [true, false]) for (const selected of [true, false]) {
    const padding = mobileMapPadding(height, expanded, selected, 34)
    assert.ok(padding.top + padding.bottom <= height - 48, `${height}/${expanded}/${selected}`)
    assert.ok(padding.top >= 0 && padding.bottom >= 0)
  }
})

test('versioned dataset requests preserve subpath hosting and share the content key across gzip fallback', () => {
  const signal = new AbortController().signal
  const environment = { BASE_URL: '/seekscape/', PROD: true, VITE_DATA_VERSION: 'content-hash' }
  for (const file of ['osm-details/zhejiang.json', 'osm-details/zhejiang.json.gz']) {
    const [url, init] = datasetRequest(file, signal, environment)
    assert.equal(url, `/seekscape/data/${file}?v=content-hash`)
    assert.equal(init.cache, 'force-cache')
    assert.equal(init.signal, signal)
  }
  assert.equal(datasetRequest('metadata.json', undefined, { ...environment, VITE_DATA_VERSION: 'next-version' })[0], '/seekscape/data/metadata.json?v=next-version')
  assert.equal(datasetRequest('metadata.json', undefined, { ...environment, VITE_DATA_VERSION: 'a&b' })[0], '/seekscape/data/metadata.json?v=a%26b')
  const [legacyUrl, legacyInit] = datasetRequest('metadata.json', undefined, { BASE_URL: '/', PROD: true })
  assert.equal(legacyUrl, '/data/metadata.json')
  assert.equal(legacyInit.cache, 'default')
  assert.equal(datasetRequest('metadata.json', undefined, { ...environment, PROD: false })[1].cache, 'no-cache')
  assert.equal(datasetRequest('metadata.json', undefined, {})[0], '/data/metadata.json')
})

test('a preload is consumed once and still checks the file before falling back to uncompressed JSON', async context => {
  const requests: string[] = []
  context.mock.method(globalThis, 'fetch', async (url: string) => {
    requests.push(url)
    return Response.json(url.endsWith('.gz') ? { wrong: true } : sample)
  })
  preloadDataset('regional.json')
  preloadDataset('regional.json')
  const parsed = await loadDataset('regional.json', undefined, row => {
    assert.deepEqual(row, sample)
    return row
  })
  assert.deepEqual(parsed, sample)
  assert.deepEqual(requests, ['/data/regional.json.gz', '/data/regional.json'])
})

test('a reader can abort a pending preload without retrying a second format', async context => {
  const reader = new AbortController()
  const request = context.mock.method(globalThis, 'fetch', (_url: string, init: RequestInit) =>
    new Promise<Response>((_, reject) => init.signal!.addEventListener('abort', () => reject(new DOMException('Cancelled', 'AbortError')))))
  preloadDataset('abort-warm.json')
  const data = loadDataset('abort-warm.json', reader.signal)
  reader.abort()
  await assert.rejects(data, { name: 'AbortError' })
  assert.equal(request.mock.callCount(), 1)
})

test('dataset loader falls back from missing gzip and forwards cancellation without retrying an aborted request', async (context) => {
  const signal = new AbortController().signal
  const requests: { url: string; init?: RequestInit }[] = []
  context.mock.method(globalThis, 'fetch', async (url: string, init?: RequestInit) => {
    requests.push({ url, init })
    return url.endsWith('.gz') ? new Response(null, { status: 404 }) : Response.json(sample)
  })
  assert.deepEqual(await loadDataset('example.json', signal), sample)
  assert.deepEqual(requests.map(request => request.url), ['/data/example.json.gz', '/data/example.json'])
  assert.ok(requests.every(request => request.init?.signal === signal))
  context.mock.restoreAll()
  const controller = new AbortController()
  controller.abort()
  const fetchMock = context.mock.method(globalThis, 'fetch', async (_url: string, init?: RequestInit) => {
    init?.signal?.throwIfAborted()
    throw new Error('Unexpected request')
  })
  await assert.rejects(loadDataset('example.json', controller.signal), { name: 'AbortError' })
  assert.equal(fetchMock.mock.callCount(), 1)
})

test('dataset loader recovers from rejected or corrupt compressed assets using the JSON counterpart', async (context) => {
  for (const failure of ['network', 'corrupt', 'html']) {
    const requests: string[] = []
    context.mock.method(globalThis, 'fetch', async (url: string) => {
      requests.push(url)
      if (!url.endsWith('.gz')) return Response.json(sample)
      if (failure === 'network') throw new TypeError('Failed to fetch archive')
      return new Response(failure === 'corrupt' ? gzipSync(JSON.stringify(sample)).subarray(0, 6) : '<html>Hosting fallback</html>')
    })
    assert.deepEqual(await loadDataset('example.json'), sample, failure)
    assert.deepEqual(requests, ['/data/example.json.gz', '/data/example.json'])
    context.mock.restoreAll()
  }
})

test('an archive read aborted after response headers never retries the plain dataset', async (context) => {
  const controller = new AbortController()
  const fetchMock = context.mock.method(globalThis, 'fetch', async () => {
    const body = new ReadableStream({ start(stream) { controller.abort(); stream.error(new DOMException('Aborted while reading', 'AbortError')) } })
    return new Response(body)
  })
  await assert.rejects(loadDataset('example.json', controller.signal), { name: 'AbortError' })
  assert.equal(fetchMock.mock.callCount(), 1)
})
