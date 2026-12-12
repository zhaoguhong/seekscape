import test from 'node:test'
import assert from 'node:assert/strict'
import { createCatalogPool } from './catalog-pool.ts'
import { normalizedPlaceNames } from './search-normalize.ts'
import { matchesExactSearchName, prepareSearchIndex, searchPlaces, sortAreas, sortSearchResults, type ScenicArea } from './scenic.ts'

const sample: ScenicArea = {
  slug: 'b', name_zh: '西湖', name_en: 'Xi Hu', pinyin: 'xi hu', aliases: [], categories: ['water'],
  province_zh: '浙江省', province_en: 'Zhejiang', city_zh: '杭州市', city_en: 'Hangzhou',
  latitude: 30.2, longitude: 120.1, source_id: 'openstreetmap', coordinate_source: 'openstreetmap',
  scope: 'spot', name_en_source: 'transliteration', grade: null, profile_url: '', guide_url: '',
}

test('worker batches share frozen lists without changing names, attributes or multi-valued lists', () => {
  const pool = createCatalogPool()
  const a = structuredClone(sample)
  const b = structuredClone(sample)
  const c: ScenicArea = { ...sample, city_en: 'Hang Zhou', aliases: ['西子湖'], categories: ['water', 'park'] }
  const before = structuredClone([a, b, c])
  pool([a])
  pool([b, c])
  assert.deepEqual([a, b, c], before)
  assert.equal(a.categories, b.categories)
  assert.equal(a.aliases, b.aliases)
  assert.ok(Object.isFrozen(a.categories) && Object.isFrozen(a.aliases))
  assert.notEqual(a.categories, c.categories)
  assert.ok(!Object.isFrozen(sample.categories))
  const reloaded = structuredClone(sample)
  createCatalogPool()([reloaded])
  assert.notEqual(a.categories, reloaded.categories)
})

test('worker and local name indexes agree for duplicate pinyin, distinct English and traditional aliases', () => {
  const places = [sample, { ...sample, slug: 'z', name_zh: '杭州植物园', name_en: 'Garden', pinyin: 'zhi wu yuan', aliases: ['植物園'] }]
  const batch = structuredClone(places)
  const names = places.map(normalizedPlaceNames)
  assert.equal(names[0], '\0西湖\0xihu\0')
  prepareSearchIndex(batch, names)
  for (const [term, id] of [['杭州 Xi Hu', 'b'], ['植物園', 'z'], ['Garden', 'z'], ['zhi wu yuan', 'z']]) {
    const matches = searchPlaces(batch, term)
    assert.deepEqual(matches.map(area => area.slug), [id])
    assert.deepEqual(matches, searchPlaces(places, term))
    assert.ok(matchesExactSearchName(matches[0], term))
  }
  assert.deepEqual(searchPlaces(batch, '园garden'), [])
})

test('equal name and rank keep stable catalog order but search resolves ties by ID', () => {
  const places = [sample, { ...sample, slug: 'a' }]
  assert.deepEqual(sortAreas(places).map(p => p.slug), ['b', 'a'])
  assert.deepEqual(sortSearchResults(places, '西湖').map(p => p.slug), ['a', 'b'])
  assert.equal(places[0], sample)
})
