import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { TOPICS, findThemes, regionIds, themeRoute, usesExplorer, type ThemeAtlas } from './themes.ts'
import { countryLabels, getRegion, REGIONS } from './regions.ts'
import { chooseGuide, makeGeoJSON, matchesSearch, type ScenicArea } from './scenic.ts'

const atlas: ThemeAtlas = JSON.parse(readFileSync(new URL('../../public/data/theme-atlas.json', import.meta.url), 'utf8'))
test('OSM theme members offer the published guide in each available language', () => {
  for (const region of REGIONS) {
    const members = Object.values(atlas.places).filter(p => p.source_id === 'openstreetmap' && getRegion(p.province_zh)?.id === region.id)
    if (!members.length) continue
    const details: Record<string, Partial<ScenicArea>> = JSON.parse(readFileSync(
      new URL('../../public/data/osm-details/' + region.id + '.json', import.meta.url), 'utf8'))
    for (const place of members) for (const language of ['zh', 'en'] as const) {
      const link = details[place.slug]?.guide_links?.[language]
      if (!link) continue
      const guide = chooseGuide(place, language)
      assert.equal(guide?.language, language, place.slug)
      assert.notEqual(guide?.kind, 'sourceInfo', place.slug)
    }
  }
  assert.equal(chooseGuide(atlas.places['osm-w492154541'], 'en')?.url, 'https://en.wikipedia.org/wiki/Canglang_Pavilion')
  assert.equal(chooseGuide(atlas.places['osm-w433830824'], 'zh')?.provider, 'Wikipedia')
})

test('every theme has a complete bilingual introduction and an independent point for every member', () => {
  const regions = new Set<string>()
  for (const theme of atlas.themes) {
    assert.ok(theme.name.zh && theme.name.en && theme.description.zh && theme.description.en)
    const members = theme.members.map(id => atlas.places[id])
    assert.ok(members.length >= 2)
    assert.deepEqual(members.map(p => p.slug), theme.members)
    assert.equal(new Set(members.map(p => [p.longitude, p.latitude].join(','))).size, members.length, theme.id)
    for (const p of members) assert.ok(p.description_zh && p.description_en && p.name_zh && p.name_en, p.slug)
    if (theme.scope !== 'national' && theme.scope !== 'world') regionIds(theme, atlas).forEach(id => regions.add(id))
    if (theme.kind === 'documented') assert.equal(new URL(theme.source!).protocol, 'https:')
    const mapped = makeGeoJSON(members, new Set(), 'zh')
    assert.deepEqual(mapped.features.map(feature => feature.properties?.slug), theme.members)
  }
  assert.deepEqual([...regions].sort(), REGIONS.map(region => region.id).sort())
})
test('named sets keep their membership, and a regional search may find a complete cross-region theme', () => {
  const counts = { 'west-lake-ten': 10, 'five-peaks': 5, 'three-mountains': 3, 'buddhist-mountains': 4, 'grottoes': 4, 'suzhou-gardens': 9, 'river-towers': 3, 'water-towns': 6, danxia: 6 }
  for (const [id, n] of Object.entries(counts)) assert.equal(atlas.themes.find(t => t.id === id)?.members.length, n)
  assert.ok(findThemes(atlas, 'Hangzhou', 'zhejiang', 'city').some(t => t.id === 'west-lake-ten'))
  assert.ok(findThemes(atlas, '断桥残雪', '', '').some(t => t.id === 'west-lake-ten'))
  assert.equal(findThemes(atlas, '江南三大名楼', 'hubei', 'national')[0]?.members.length, 3)
  assert.deepEqual(findThemes(atlas, '无此景点XYZ', '', ''), [])
})
test('theme links and existing place, search, and saved URLs keep distinct entry points', () => {
  for (const q of ['?view=saved','?view=explore','?place=west-lake','?q=杭州','?region=taiwan']) assert.ok(usesExplorer(new URL('https://example.test/' + q)))
  for (const q of ['', '?lang=en', '?theme=west-lake-ten&member=osm-n1468743791']) assert.equal(usesExplorer(new URL('https://example.test/' + q)), false)
  assert.deepEqual(themeRoute(new URL('https://example.test/?theme=west-lake-ten&member=x')), { themeId: 'west-lake-ten', member: 'x' })
})

test('topic, region and colloquial searches preserve complete groups and put local themes first', () => {
  assert.ok(findThemes(atlas, '中国十大古镇', '', '', 'town').some(t => t.id === 'china-towns'))
  assert.equal(findThemes(atlas, '山西古建筑', 'shanxi', 'region', 'architecture')[0]?.id, 'shanxi-timber')
  assert.ok(findThemes(atlas, '杭州看水', '', '', 'water').some(t => t.id === 'westlake-hills'))
  const gardens = findThemes(atlas, '', 'jiangsu', '', 'garden')
  assert.ok(gardens.some(t => t.scope === 'national'))
  const firstCrossRegion = gardens.findIndex(t => t.scope === 'national')
  assert.ok(firstCrossRegion > 0 && gardens.slice(firstCrossRegion).every(t => t.scope === 'national' || t.scope === 'world'))
  assert.equal(findThemes(atlas, '四大古桥', 'guangdong', '', 'engineering')[0]?.members.length, 4)
  for (const [id, count] of Object.entries({ 'westlake-hills': 10, 'four-academies': 4, 'lingnan-gardens': 4, 'qufu-three': 3, 'jiangnan-gardens': 4, 'three-gorges': 3, 'huangshan-peaks': 3, 'allied-towers': 6 })) {
    assert.equal(atlas.themes.find(theme => theme.id === id)?.members.length, count)
  }
  for (const theme of atlas.themes) assert.ok(theme.topics.length && theme.topics.every(topic => Object.hasOwn(TOPICS, topic)), theme.id)
})

test('Hong Kong long-distance trails retain the official section order and bilingual endpoints', () => {
  const enrichments = JSON.parse(readFileSync(new URL('../../public/data/additional-enrichments.json', import.meta.url), 'utf8'))
  const routes = [
    ['hong-kong-trail', 'hk', 8], ['lantau-trail', 'lt', 12],
    ['maclehose-trail', 'mc', 10], ['wilson-trail', 'ws', 10],
  ] as const
  for (const [themeId, prefix, count] of routes) {
    const route = atlas.themes.find(theme => theme.id === themeId)!
    assert.equal(route.members.length, count)
    for (const [index, slug] of route.members.entries()) {
      const endpoints = enrichments[slug].trail_endpoints
      assert.equal(endpoints.id, prefix + '_' + (index + 1))
      assert.ok(atlas.places[slug].description_zh?.includes(endpoints.finish.zh))
      assert.ok(atlas.places[slug].description_en?.includes(endpoints.finish.en))
      assert.equal(new URL(endpoints.source_url).hostname, 'www.hiking.gov.hk')
    }
  }
})

test('international themes resolve shared IDs and cross-border places in both languages', () => {
  const world = findThemes(atlas, '', '', 'world')
  const waterfall = world.find(t => t.id === 'world-waterfalls')!
  assert.ok(waterfall.members.includes('huangguoshu-waterfall'))
  assert.ok(findThemes(atlas, '巴西', '', 'world').includes(waterfall))
  const iguazu = atlas.places['wd-q36332']
  for (const language of ['zh', 'en'] as const) {
    for (const country of countryLabels(iguazu.country_codes, language)) assert.ok(matchesSearch(iguazu, country))
  }
  assert.deepEqual(iguazu.country_codes, ['AR','BR'])
  assert.ok(findThemes(atlas, '巴黎铁塔', '', 'world').some(t => t.id === 'world-icons'))
  assert.ok(findThemes(atlas, '', 'guizhou', 'world').includes(waterfall))
  assert.equal(findThemes(atlas, '', 'beijing', 'world').includes(waterfall), false)
})
