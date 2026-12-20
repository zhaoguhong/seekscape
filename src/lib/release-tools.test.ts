import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readAtlasVisit } from './atlas-visit.ts'
import { decodeSharedList, encodeSharedList } from './shared-list.ts'
import { nearbyPlaces, nearbyBounds } from './geo.ts'
import { validatePlace } from './catalog-validation.ts'
import { placeMapLinks } from './place-maps.ts'
import { exportEntry, serializeCollection } from './collection-export.ts'
import type { ScenicArea } from './place-types.ts'

const lake: ScenicArea = { slug: 'sample', name_zh: '湖', name_en: 'Lake', pinyin: 'hu', province_zh: '浙江省', province_en: 'Zhejiang',
  city_zh: '杭州市', grade: null, longitude: 120.2, latitude: 30.3, coordinate_source: 'wikidata', source_id: 'wikidata', profile_url: '', guide_url: '' }

test('representative map pins use each provider’s coordinate order and omit unverified locations', () => {
  const urls = placeMapLinks(lake, 'en').map(link => new URL(link.url))
  assert.equal(urls[0].searchParams.get('position'), '120.2,30.3')
  assert.equal(urls[0].searchParams.get('coordinate'), 'wgs84')
  assert.equal(urls[1].searchParams.get('location'), '30.3,120.2')
  assert.equal(urls[1].searchParams.get('coord_type'), 'wgs84')
  assert.equal(urls[2].searchParams.get('ll'), '30.3,120.2')
  assert.equal(urls[3].searchParams.get('query'), '30.3,120.2')
  assert.deepEqual(placeMapLinks({ ...lake, coordinate_status: 'unverified' }, 'zh'), [])
})

test('collection exports preserve attribution, escape XML and list unlocated members without coordinates', () => {
  const source = [{ id: 'wikidata', url: 'https://www.wikidata.org/', name: 'Wikidata', license: 'CC0', count: 1 }]
  const a = exportEntry(lake.slug, lake, 'Tea & <cake>', source, 'en')
  const b = exportEntry('pending', { ...lake, name_en: 'Pending', coordinate_status: 'unverified' }, '', source, 'en')
  const features = JSON.parse(serializeCollection('geojson', [a, b], 'Trip', 'en')).features
  assert.deepEqual(features[0].geometry.coordinates, [120.2, 30.3])
  assert.equal(features[1].geometry, null)
  for (const format of ['gpx', 'kml'] as const) {
    const xml = serializeCollection(format, [a, b], 'Trip', 'en')
    assert.match(xml, /Wikidata.*CC0/)
    assert.match(xml, /Pending/)
    assert.ok(!xml.includes('<cake>'))
    assert.equal(xml.split(format === 'gpx' ? '<wpt ' : '<Point>').length - 1, 1)
  }
})

test('shared lists round-trip 100 IDs and reject oversized or malformed links', async () => {
  const list = { ids: Array.from({ length: 100 }, (_, i) => 'osm-r' + (123423 + i)), name: '周末 trip' }
  const token = await encodeSharedList(list)
  assert.ok(token.length < 2000)
  assert.deepEqual(await decodeSharedList(token), list)
  assert.deepEqual(await decodeSharedList(await encodeSharedList({ ...list, notes: { [list.ids[0]]: '周六出发' } })), { ...list, notes: { [list.ids[0]]: '周六出发' } })
  await assert.rejects(encodeSharedList({ ...list, ids: [...list.ids, 'extra'] }))
  await assert.rejects(decodeSharedList('1g.' + 'A'.repeat(13000)))
  await assert.rejects(decodeSharedList('1u.' + btoa('{"ids":["__proto__"],"name":"trip"}').replaceAll('=', '')))
})

test('historical theme visits validate filters and camera before restoring', () => {
  const old = { query: '湖', region: 'bad', scope: 'world', topic: 'bad', top: 12, directoryTop: 3, camera: { center: [] } }
  const visit = readAtlasVisit({ atlasReturn: old })
  assert.equal(visit?.region, '')
  assert.equal(visit?.camera, undefined)
  assert.deepEqual(readAtlasVisit({ seekscape: { version: 2, view: 'themes', snapshot: old } }), visit)
})

test('radius searches include nearby places on the other side of the date line', () => {
  const origin = { latitude: 0, longitude: 179.98 }
  const other = { ...lake, longitude: -179.98, latitude: 0 }
  assert.equal(nearbyBounds(origin, 5).length, 2)
  assert.equal(nearbyPlaces(origin, [other], 10, 3).length, 0)
  assert.equal(nearbyPlaces(origin, [other], 10, 5)[0].slug, other.slug)
})

test('release checks reject ratings without evidence, inherited grades and unattributed prose', () => {
  validatePlace(lake)
  assert.throws(() => validatePlace({ ...lake, grade: '4A' }), /grade/)
  assert.throws(() => validatePlace({ ...lake, grade: '5A', grade_snapshot: '2026-01-01', scope: 'trail' }), /grade/)
  assert.throws(() => validatePlace({ ...lake, description_zh: '文字' }), /description source/)
})

test('concurrent file reads cancel independently and successful hits refresh LRU order', async () => {
  const { fileCache } = await import('./file-cache.ts')
  const cache = fileCache<string>(2, true)
  const one = new AbortController(), two = new AbortController()
  let complete!: (result: string) => void
  let calls = 0
  const load = () => { calls++; return new Promise<string>(resolve => { complete = resolve }) }
  const first = cache.read('A', one.signal, load)
  const second = cache.read('A', two.signal, load)
  one.abort()
  complete('alpha')
  await assert.rejects(first, { name: 'AbortError' })
  assert.equal(await second, 'alpha')
  assert.equal(calls, 1)
  await cache.read('B', two.signal, async () => 'beta')
  assert.equal(cache.peek('A'), 'alpha')
  await cache.read('C', two.signal, async () => 'gamma')
  assert.equal(cache.peek('B'), undefined)
})

test('list connections break on missing coordinates and cross the date line on the short side', async () => {
  const { connectionLines } = await import('./collection-lines.ts')
  const east = { ...lake, longitude: 179 }, west = { ...lake, longitude: -179 }
  const lines = connectionLines([east, west, undefined, east, { ...west, coordinate_status: 'unverified' }, west])
  assert.equal(lines.features.length, 1)
  assert.deepEqual(lines.features[0].geometry.coordinates.map(point => point[0]), [179, 181])
})

test('distance summary only compares adjacent pairs with confirmed locations', async () => {
  const { widestGap } = await import('./collection-lines.ts')
  const places = new Map<string, ScenicArea>([['a', lake], ['b', { ...lake, longitude: 120 }],
    ['c', { ...lake, longitude: 10 }], ['d', { ...lake, longitude: 10.5 }],
    ['pending', { ...lake, coordinate_status: 'unverified' }]])
  for (const id of ['pending', 'missing']) {
    assert.equal(widestGap(['a', id, 'c', 'd'], places), undefined)
    const gap = widestGap(['a', 'b', id, 'c', 'd'], places)!
    assert.equal(gap.index, 4)
    assert.ok(gap.km > 40 && gap.km < 50)
  }
  assert.equal(widestGap(['a', 'b', 'c', 'd'], places)?.index, 2)
})
