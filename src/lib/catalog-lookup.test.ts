import assert from 'node:assert/strict'
import test from 'node:test'
import { appendCatalogLookup, createCatalogLookup } from './catalog-lookup.ts'
import type { ScenicArea } from './scenic.ts'

const place = (slug: string, overrides: Partial<ScenicArea> = {}): ScenicArea => ({ slug, name_zh: slug, name_en: slug, pinyin: '', province_zh: '浙江省', province_en: 'Zhejiang', city_zh: '杭州市', latitude: 30, longitude: 120, grade: null, coordinate_source: 'wikidata', profile_url: '', guide_url: '', ...overrides })

test('catalog lookup preserves source order and city translations across incoming chunks', () => {
  const a = place('a', { city_en: 'Hangzhou', grade: '5A' })
  const b = place('b')
  const c = place('c', { province_zh: '香港特别行政区', city_zh: '', source_id: 'wikidata' })
  const lookup = createCatalogLookup([a])
  appendCatalogLookup(lookup, [b, c, a])
  assert.equal(lookup.byId.get('a'), a)
  assert.deepEqual(lookup.byRegion.get('zhejiang'), [a, b])
  assert.equal(lookup.citiesByRegion.get('zhejiang')?.get('杭州市'), 'Hangzhou')
  assert.deepEqual(lookup.travelAreas, [a, c])
  assert.equal(lookup.byRegion.get('hong-kong')?.[0], c)
  assert.equal(lookup.byId.size, 3)
})
