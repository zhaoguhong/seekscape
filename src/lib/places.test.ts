import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { REGIONS, getRegion, regionName } from './regions.ts'
import { LANGUAGE_KEY, readLanguage, t } from './i18n.ts'
import { chooseGuide, getCategories, makeGeoJSON, makeNameGroups, matchesSearch, placeName, type ScenicArea } from './scenic.ts'
const load = async (file: string) => JSON.parse(await readFile(new URL(`../../public/data/${file}`, import.meta.url), 'utf8'))
const base: ScenicArea[] = await load('scenic-areas.json')
const extra: ScenicArea[] = await load('open-places.json')
const enrichments = await load('enrichments.json')
const areas = [...base, ...extra].map((area) => ({ ...area, ...enrichments[area.slug] }))

test('region catalog always contains all 34 unique regions, including Hong Kong, Macao and Taiwan', () => {
  assert.equal(REGIONS.length, 34)
  assert.equal(new Set(REGIONS.map((region) => region.id)).size, 34)
  for (const input of ['香港', 'Hong Kong', '澳門', 'Macau', '台湾省', '臺灣', 'Taiwan']) assert.ok(getRegion(input), input)
  assert.equal(regionName(getRegion('taiwan')!, 'en'), 'Taiwan')
  for (const region of REGIONS) assert.ok(region.bounds[0][0] < region.bounds[1][0] && region.bounds[0][1] < region.bounds[1][1])
})
test('combined dataset preserves original identities and sources without inventing scenic ratings', () => {
  assert.equal(new Set(areas.map((area) => area.slug)).size, areas.length)
  assert.ok(extra.length > 200)
  assert.equal(new Set(extra.map((area) => area.wikidata_id)).size, extra.length)
  const baseIds = new Set(areas.filter((area) => area.grade === '5A').map((area) => area.wikidata_id).filter(Boolean))
  for (const area of extra) {
    assert.equal(area.grade, null)
    assert.ok(area.name_zh && area.name_en && area.source_url && area.wikidata_id)
    assert.ok(getRegion(area.province_zh))
    assert.ok(area.latitude >= 18 && area.latitude <= 54 && area.longitude >= 73 && area.longitude <= 136)
    assert.equal(baseIds.has(area.wikidata_id), false)
    assert.ok(area.guide_links?.zh || area.guide_links?.en)
  }
  for (const region of ['hong-kong', 'macao', 'taiwan']) assert.ok(extra.filter((area) => getRegion(area.province_zh)?.id === region).length > 10)
  assert.ok(extra.some((area) => area.coordinate_source === 'taiwan-tourism'))
})
test('Chinese is the first-visit default and explicit language choices persist independently of browser language', () => {
  assert.equal(readLanguage({ getItem: () => null }), 'zh')
  assert.equal(readLanguage({ getItem: (key) => { assert.equal(key, LANGUAGE_KEY); return 'en' } }), 'en')
  assert.equal(readLanguage({ getItem: () => 'en' }, 'zh'), 'zh')
  assert.equal(readLanguage({ getItem: () => { throw new Error('Storage blocked') } }), 'zh')
  assert.equal(readLanguage({ getItem: () => { throw new Error('Storage blocked') } }, 'en'), 'en')
  assert.equal(t('en', 'pointCount', { count: 14 }), '14 places')
})
test('language switching chooses a verified matching guide and labels unavoidable fallback languages', () => {
  const palace = areas.find((area) => area.slug === 'forbidden-city-palace-museum')!
  for (const area of areas.filter((place) => place.grade === '5A')) {
    assert.ok(area.guide_links?.zh && area.guide_links?.en, area.slug)
    assert.equal(chooseGuide(area, 'zh')?.language, 'zh', area.slug)
    assert.equal(chooseGuide(area, 'en')?.language, 'en', area.slug)
  }
  assert.equal(chooseGuide(palace, 'zh')?.language, 'zh')
  assert.equal(chooseGuide(palace, 'en')?.language, 'en')
  assert.equal(chooseGuide(palace, 'zh')?.isFallback, false)
  const single = { ...palace, guide_url: '', profile_url: '', guide_links: { en: { url: 'https://en.wikipedia.org/wiki/Forbidden_City', language: 'en' as const, provider: 'Wikipedia', kind: 'encyclopedia' as const } } }
  assert.equal(chooseGuide(single, 'zh')?.isFallback, true)
  const unsafe = { ...single, guide_links: { en: { ...single.guide_links.en, url: 'https://wikipedia.org.evil.example/info' } } }
  assert.equal(chooseGuide(unsafe, 'en'), undefined)
  assert.equal(chooseGuide({ ...unsafe, guide_links: { en: { ...single.guide_links.en, url: 'javascript:alert(1)' } } }, 'en'), undefined)
})
test('search accepts English city names and traditional Chinese aliases across both interface languages', () => {
  const lake = areas.find((area) => area.name_zh.includes('西湖') && area.city_zh.includes('杭州'))!
  assert.ok(matchesSearch(lake, 'Hangzhou'))
  assert.ok(matchesSearch(lake, '西湖 Hangzhou Zhejiang'))
  assert.equal(matchesSearch({ ...lake, name_zh: '边界甲', name_en: '乙边界' }, '甲乙'), false, 'Terms must not accidentally match across separate fields')
  const xian = areas.find((area) => area.city_en === 'Xi’an')!
  assert.ok(xian)
  assert.ok(matchesSearch(xian, 'Xian'))
  assert.ok(matchesSearch(xian, "Xi'an"))
  const taipei = extra.find((area) => area.wikidata_id === 'Q83101')!
  assert.ok(matchesSearch(taipei, 'Taipei Taiwan'))
  assert.ok(matchesSearch(taipei, '臺灣'))
  assert.equal(placeName(taipei, 'en'), 'Taipei 101')
  assert.equal(makeGeoJSON([taipei], new Set(), 'en').features[0].properties?.name, 'Taipei 101')
})
test('name aggregation retains every located destination, exposes individual places on zoom and prioritizes saved places', () => {
  const favorite = areas[0]
  const selected = areas[1]
  const grouped = makeNameGroups(areas, new Set([favorite.slug]), 'zh', 3, selected.slug)
  const memberships = grouped.features.flatMap((feature) => JSON.parse(feature.properties!.slugs) as string[])
  const located = areas.filter(area => area.coordinate_status !== 'unverified')
  assert.equal(memberships.length, located.length)
  assert.deepEqual(new Set(memberships), new Set(located.map(area => area.slug)))
  for (const area of [favorite, selected]) assert.equal(grouped.features.find((feature) => feature.properties!.slug === area.slug)?.properties!.count, 1)
  assert.ok(grouped.features.length < areas.length)
  const detailed = makeNameGroups(areas, new Set(), 'en', 16)
  assert.equal(detailed.features.length, located.length)
  assert.ok(detailed.features.every((feature) => feature.properties!.count === 1))
  assert.equal(getCategories(extra.find((area) => area.wikidata_id === 'Q17541')!).includes('hiking'), false)
})

test('an unverified coordinate keeps its place ID but cannot appear as a pin, distance or viewport hit', async () => {
  const { inBounds, nearbyPlaces } = await import('./scenic.ts')
  const place = { ...base[0], slug: 'unverified', coordinate_status: 'unverified' as const }
  assert.equal(makeGeoJSON([place], new Set()).features.length, 0)
  assert.equal(makeNameGroups([place], new Set(), 'zh', 12).features.length, 0)
  assert.equal(inBounds(place, [-180, -90, 180, 90]), false)
  assert.deepEqual(nearbyPlaces(base[0], [place]), [])
  assert.deepEqual(nearbyPlaces(place, [base[0]]), [])
})
