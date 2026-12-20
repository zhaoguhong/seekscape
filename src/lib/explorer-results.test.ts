import test from 'node:test'
import assert from 'node:assert/strict'
import { createCatalogLookup } from './catalog-lookup.ts'
import { discoveryResults, filterExplorerAreas, matchesExplorerFilters } from './explorer-results.ts'
import { emptyExplorerSnapshot } from './navigation.ts'
import { mergePlaceDetails } from './place-details.ts'
import { PLACE_CATEGORIES, SCENIC_GRADES, type ScenicArea } from './place-types.ts'
import { appendSearchBatch } from './scenic.ts'
import { emptySavedPlans } from './saved-plans.ts'

const garden: ScenicArea = {
  slug: 'garden', name_zh: '湖边公园', name_en: 'Lake Park', pinyin: '', city_zh: '杭州市',
  province_zh: '浙江省', province_en: 'Zhejiang', grade: '4A', latitude: 30, longitude: 120,
  categories: ['park'], scope: 'site', source_id: 'openstreetmap', subtype: 'park',
  coordinate_source: 'openstreetmap', profile_url: '', guide_url: '',
  guide_links: { zh: { language: 'zh', provider: 'Example', kind: 'officialInfo', url: 'https://example.org/zh' } },
}
const pavilion: ScenicArea = {
  ...garden, slug: 'pavilion', name_zh: '湖边亭', name_en: 'Lake Pavilion', grade: null,
  subtype: 'pavilion', scope: 'spot', guide_links: undefined,
}

test('saved searches require both a current favorite and membership in the selected collection', () => {
  const plans = emptySavedPlans()
  plans.collections.push({ id: 'trip', name: 'Trip' })
  plans.places.garden = { note: '', collectionIds: ['trip'] }
  const filters = { ...emptyExplorerSnapshot('saved'), plans, favorites: new Set(['garden', 'pavilion']),
    selectedCollection: 'trip', province: 'zhejiang', city: '杭州市', grade: 'rated' }
  assert.equal(matchesExplorerFilters(garden, filters, 'Lake'), true)
  assert.equal(matchesExplorerFilters(garden, filters, 'Museum'), false)
  assert.equal(matchesExplorerFilters(garden, { ...filters, city: '宁波市' }, ''), false)
  assert.equal(matchesExplorerFilters(garden, { ...filters, grade: '5A' }, ''), false)
  assert.equal(matchesExplorerFilters(pavilion, { ...filters, grade: '' }, '湖边'), false)
  assert.equal(matchesExplorerFilters(garden, { ...filters, favorites: new Set() }, ''), false)
})

test('travel mode reuses the index while keeping exact search hits and saved details', () => {
  const rows = [garden, pavilion]
  const lookup = createCatalogLookup(rows)
  const none = new Set<string>()
  assert.equal(discoveryResults(rows, rows, lookup, 'explore', 'travel', '', none), lookup.travelAreas)
  assert.deepEqual(lookup.travelAreas, [garden])
  assert.deepEqual(discoveryResults(rows, rows, lookup, 'explore', 'travel', '', new Set(['pavilion'])), rows)
  assert.deepEqual(discoveryResults([pavilion], rows, lookup, 'explore', 'travel', '湖边亭', none), [pavilion])
  assert.equal(discoveryResults(rows, rows, lookup, 'saved', 'travel', '', none), rows)
  assert.equal(discoveryResults(rows, rows, lookup, 'explore', 'all', '', none), rows)
})

test('indexed category, scope and grade combinations retain reference matches in catalog order', () => {
  const rows: ScenicArea[] = [
    garden, pavilion,
    { ...pavilion, slug: 'foreign', country_codes: ['FR'], categories: ['culture', 'viewpoint'] },
    { ...pavilion, slug: 'walk', scope: undefined, categories: ['hiking', 'water'] },
    { ...garden, slug: 'fallback', grade: null, scope: undefined, categories: undefined },
    ...PLACE_CATEGORIES.map((category, i) => ({
      ...garden, slug: category, categories: [category], grade: SCENIC_GRADES[i % SCENIC_GRADES.length],
    })),
  ]
  const staged: ScenicArea[] = []
  appendSearchBatch(staged, rows.slice(0, 4))
  appendSearchBatch(staged, rows.slice(4))
  const base = { ...emptyExplorerSnapshot('explore'), plans: emptySavedPlans(), favorites: new Set<string>() }
  assert.equal(filterExplorerAreas(staged, base, '  '), staged)
  for (const category of ['', ...PLACE_CATEGORIES] as const) {
    for (const scope of ['', 'site', 'spot', 'trail'] as const) {
      for (const grade of ['', 'rated', 'unrated', ...SCENIC_GRADES]) {
        for (const query of ['', '杭州湖边', 'Lake Park', '亭', 'unmatched']) {
          const criteria = { ...base, category, scope, grade }
          const expected = rows.filter(row => matchesExplorerFilters(row, criteria, query))
          assert.deepEqual(filterExplorerAreas(staged, criteria, query), expected)
          if (!query) assert.deepEqual(filterExplorerAreas(rows, criteria, query), expected)
        }
      }
    }
  }
})

test('late detail replies never cross selections or erase the other guide language', () => {
  const fields: Partial<ScenicArea> = { description_en: 'Garden',
    guide_links: { en: { language: 'en', provider: 'Example', kind: 'officialInfo', url: 'https://example.org/en' } } }
  const reply = { slug: garden.slug, fields }
  assert.equal(mergePlaceDetails(undefined, reply), undefined)
  assert.equal(mergePlaceDetails(pavilion, reply)?.description_en, undefined)
  assert.equal(mergePlaceDetails(pavilion, reply)?.guide_links?.en, undefined)
  const enriched = mergePlaceDetails(garden, reply)
  assert.equal(enriched?.description_en, 'Garden')
  assert.equal(enriched?.guide_links?.zh, garden.guide_links?.zh)
  assert.equal(enriched?.guide_links?.en, fields.guide_links?.en)
  assert.equal(garden.guide_links?.en, undefined)
})
