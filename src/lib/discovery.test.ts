import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { assembleCatalog } from './datasets.ts'
import { rankPlaceSuggestions } from './home-search.ts'
import { searchCard } from './local-catalog.ts'
import { REGIONS, getRegion } from './regions.ts'
import { isTravelPlace, matchesExactPlaceName, readDiscoveryMode, visibleInDiscovery } from './discovery.ts'
import { matchesSearch, searchPlaces, sortSearchResults } from './scenic.ts'
import type { ScenicArea } from './scenic.ts'
const read = (name: string) => JSON.parse(readFileSync(new URL(`../../public/data/${name}.json`, import.meta.url), 'utf8'))
const places = assembleCatalog({base:read('scenic-areas'),extra:read('open-places'),enrichments:read('enrichments'),metadata:read('metadata')},{index:read('osm-index'),additional:read('additional-places'),ratedOsm:read('rated-osm-places'),grades:read('grade-enrichments'),voyage:read('wikivoyage-places'),voyagePatches:read('additional-enrichments')})
const example = places.find(p => p.name_zh === '白沙岭' && p.province_zh === '浙江省')!

test('default visitor coverage retains every region and every recorded scenic grade', () => {
  const travel = places.filter(isTravelPlace)
  assert.ok(travel.length > 10000 && travel.length < places.length / 2)
  for (const region of REGIONS) assert.ok(travel.some(p => getRegion(p.province_zh)?.id === region.id), region.id)
  for (const p of places.filter(p => p.grade)) assert.ok(isTravelPlace(p), p.slug)
  for (const name of ['九溪烟树', '北高峰', '宝石山', '南高峰', '灵隐寺', '西湖风景名胜区']) assert.ok(travel.some(p => p.name_zh === name && p.province_zh === '浙江省'), name)
})

test('geographic features and ordinary trail segments do not imply visitor appeal', () => {
  assert.ok(example)
  assert.equal(isTravelPlace(example), false)
  for (const p of places.filter(p => p.source_id === 'geonames' && !p.grade && !p.has_guide && !p.guide_links)) assert.equal(isTravelPlace(p), false, p.slug)
  for (const name of ['十里琅珰', '九溪十八涧']) assert.ok(places.some(p => p.name_zh === name && p.scope === 'trail' && !isTravelPlace(p)))
  const sourceOnly = { ...example, guide_links: { zh: { url: 'https://www.openstreetmap.org/node/1', language: 'zh', provider: 'OSM', kind: 'sourceInfo' } } } as ScenicArea
  assert.equal(isTravelPlace(sourceOnly), false)
  assert.equal(isTravelPlace({ ...sourceOnly, has_guide: true }), true)
})

test('exact names and favorites remain discoverable without flooding city searches', () => {
  assert.equal(visibleInDiscovery(example, 'travel', '杭州'), false)
  assert.equal(visibleInDiscovery(example, 'travel', example.name_zh), true)
  assert.equal(visibleInDiscovery(example, 'travel', example.pinyin), true)
  assert.equal(visibleInDiscovery(example, 'travel', '', true), true)
  assert.ok(places.every(p => visibleInDiscovery(p, 'all')))
  assert.equal(readDiscoveryMode(null), 'travel')
  assert.equal(readDiscoveryMode('invalid'), 'travel')
  assert.equal(readDiscoveryMode('all'), 'all')
})

test('qualified exact searches reveal small places while keeping general city searches focused', () => {
  for (const query of ['杭州 白沙岭', '杭州市白沙岭', '浙江杭州白沙岭', '白沙岭 杭州', 'Hangzhou Bai Sha Ling']) {
    assert.ok(matchesSearch(example, query), query)
    assert.ok(matchesExactPlaceName(example, query), query)
    assert.ok(visibleInDiscovery(example, 'travel', query), query)
  }
  for (const query of ['杭州', '杭州市', '杭州 白沙', '北京白沙岭', '白沙岭 北京']) assert.equal(visibleInDiscovery(example, 'travel', query), false, query)
})

test('bundled catalog returns the Hangzhou West Lake destination first for joined queries', () => {
  for (const query of ['杭州西湖', '杭州市西湖', '杭州 西湖']) {
    const found = places.filter(place => matchesSearch(place, query) && visibleInDiscovery(place, 'travel', query))
    assert.equal(sortSearchResults(found, query)[0]?.slug, 'west-lake', query)
  }
})

test('whole-location searches and joined spellings agree across the home and nationwide paths', () => {
  const all: ScenicArea[] = [...places, ...read('world-places')]
  assert.equal(searchPlaces(all, '___'), all)
  assert.deepEqual(rankPlaceSuggestions('——', all, [], ''), [])
  for (const [term, id] of [
    ['hangzhouxihu', 'osm-r2308774'], ['蘇州博物館西館', 'osm-r17918221'],
    ['suzhoubowuguanxiguan', 'osm-r17918221'], ['Paris', 'wd-q243'], ['法国', 'wd-q243'],
    ['巴黎铁塔', 'wd-q243'], ['南京路步行街', 'osm-w27041875'], ['吉林省博物院', 'osm-w235016362'],
  ]) {
    const rows = searchPlaces(all, term)
    assert.deepEqual(rows, all.filter(area => matchesSearch(area, term)), term)
    const results = sortSearchResults(rows.filter(place => visibleInDiscovery(place, 'travel', term)), term)
    assert.equal(results[0]?.slug, id, term)
    assert.equal(rankPlaceSuggestions(term, all, [], '')[0]?.slug, id, term)
    if (term === 'Paris') assert.ok(results.some(p => p.slug === 'osm-w442462675'))
    if (term === '法国') assert.ok(results.some(p => p.slug === 'osm-w1456261874'))
    if (term === 'hangzhouxihu') {
      const city = { region: 'zhejiang', city: '杭州市' }
      const local = all.filter(p => p.city_zh === city.city)
      const other = rows.filter(p => p.name_zh === '杭州西湖' && p.city_zh !== city.city).map(p => searchCard(p))
      assert.ok(other.length > 1)
      assert.equal(rankPlaceSuggestions(term, local, other, '', city)[0]?.slug, id)
    }
  }
})

test('a namesake from the first city partition cannot take the lead while local results are incomplete', () => {
  const city = { region: 'zhejiang', city: '杭州市' }
  const otherLake = places.find(p => p.slug === 'osm-w765145034')!
  const westLake = places.find(p => p.slug === 'west-lake')!
  const term = '杭州西湖'
  assert.deepEqual(rankPlaceSuggestions(term, [otherLake], [], '', city, 'travel', undefined, true), [])
  assert.equal(rankPlaceSuggestions(term, [otherLake, westLake], [], '', city)[0].slug, westLake.slug)
})

test('home suggestions merge local and exact candidates with the national ranking', () => {
  const hangzhou = places.filter(p => p.city_zh === '杭州市')
  const elsewhere = places.filter(p => p.name_zh === '杭州西湖' && p.city_zh !== '杭州市').map(p => searchCard(p))
  const city = { region: 'zhejiang', city: '杭州市' }
  for (const term of ['杭州西湖', '杭州市西湖', '杭州 西湖', 'Hangzhou West Lake']) {
    const exact = term === '杭州西湖' || term === '杭州 西湖' ? elsewhere : []
    const results = rankPlaceSuggestions(term, hangzhou, exact, '', city)
    assert.equal(results[0].slug, 'west-lake', term)
    assert.equal(new Set(results.map(p => p.slug)).size, results.length)
    const nation = places.filter(p => matchesSearch(p, term) && visibleInDiscovery(p, 'travel', term))
    assert.equal(sortSearchResults(nation, term)[0].slug, results[0].slug)
    for (const card of exact) assert.ok(results.some(p => p.slug === card[0]))
  }
  for (const [id, term, cityName] of [
    ['huizhou-west-lake-tourist-scenic-area', '惠州西湖', '惠州市'],
    ['slender-west-lake', '瘦西湖', '扬州市'],
    ['wd-q998042', '苏州博物馆', '苏州市'],
    ['osm-r17918221', '苏州博物馆西馆', '苏州市'],
  ]) {
    const local = places.filter(p => p.city_zh === cityName)
    const cards = local.filter(p => p.name_zh === term || p.aliases?.includes(term)).map(p => searchCard(p))
    assert.equal(rankPlaceSuggestions(term, local, cards, '')[0]?.slug, id, term)
  }
})

test('commercial gallery category alone is not treated as a visitor venue', () => {
  const base = { ...example, source_id: 'overture', subtype: 'gallery', name_zh: '苹果才艺工作室', name_en: 'Apple Art Studio' }
  assert.equal(isTravelPlace(base), false)
  assert.equal(isTravelPlace({ ...base, name_zh: '浙江美术馆' }), true)
  assert.equal(isTravelPlace({ ...base, grade: '3A' }), true)
})

test('country-scale name groups keep totals and favorites while reducing label density', async () => {
  const { makeNameGroups, inBounds } = await import('./scenic.ts')
  const travel = places.filter(isTravelPlace)
  const bounds: [number, number, number, number] = [73, 18, 135, 54]
  const groups = makeNameGroups(travel, new Set(), 'zh', 3, undefined, bounds, false)
  assert.ok(groups.features.length < 60)
  assert.equal(groups.features.reduce((n, f) => n + Number(f.properties!.count), 0), travel.filter(p => inBounds(p, bounds)).length)
  const favorite = travel.find(p => p.slug === 'west-lake')!
  const preserved = makeNameGroups(travel, new Set([favorite.slug]), 'en', 3, undefined, bounds, false)
  assert.ok(preserved.features.some(f => f.properties!.slug === favorite.slug && f.properties!.count === 1 && f.properties!.favorite))
  for (const f of groups.features) {
    const b = JSON.parse(f.properties!.bounds)
    const [lng, lat] = f.geometry.coordinates
    assert.ok(lng >= b[0] && lng <= b[2] && lat >= b[1] && lat <= b[3])
  }
})

test('West Lake discovery distinguishes outings, interests, and verified landmarks while retaining raw points', async () => {
  const { nearbyPlaces } = await import('./scenic.ts')
  const { recommendNearby, siteHighlights } = await import('./nearby-discovery.ts')
  const westLake = places.find(place => place.slug === 'west-lake')!
  const center = { latitude: westLake.latitude, longitude: westLake.longitude }
  const around = nearbyPlaces(center, places, Infinity)
  const picks = recommendNearby(around)
  assert.equal(picks.length, 5)
  assert.equal(picks[0].slug, 'west-lake')
  assert.ok(picks.some(place => place.name_zh === '浙江美术馆'))
  assert.equal(picks.filter(place => place.name_zh === '中国丝绸博物馆').length, 1)
  assert.ok(around.filter(place => place.name_zh === '中国丝绸博物馆').length > 1)
  assert.ok(recommendNearby(around, 'museum').every(place => place.categories?.includes('museum')))
  assert.ok(recommendNearby(around, 'walk').some(place => place.name_zh === '苏堤春晓'))
  const highlights = siteHighlights(westLake, around)
  assert.equal(highlights.filter(place => place.name_zh === '三潭印月').length, 1)
  assert.ok(highlights.some(place => place.name_zh === '西泠印社'))
  const other = recommendNearby(around, undefined, westLake)
  assert.ok(other.every(place => !highlights.some(child => child.slug === place.slug) && place.name_zh !== '西湖'))
  assert.deepEqual(recommendNearby([]), [])
})

test('nearby discovery outside the pilot uses catalog evidence and does not fill a sparse area with trail segments', async () => {
  const { recommendNearby } = await import('./nearby-discovery.ts')
  const base = { ...example, slug: 'local-museum', name_zh: '地方博物馆', categories: ['museum'] as ScenicArea['categories'], source_id: 'openstreetmap', subtype: 'museum', distance_km: 2 }
  const park = { ...base, slug: 'local-park', scope: 'site' as const, categories: ['park'] as ScenicArea['categories'], subtype: 'park', name_zh: '城市公园' }
  const trail = { ...park, slug: 'segment', name_zh: '步道分段', scope: 'trail' as const, trail_kind: 'segment' as const }
  const around = [trail, park, base]
  assert.equal(recommendNearby(around).length, 2)
  assert.deepEqual(recommendNearby(around, 'museum').map(p => p.slug), [base.slug])
  assert.deepEqual(recommendNearby(around, 'walk').map(p => p.slug), [park.slug])
  assert.deepEqual(recommendNearby(around, 'heritage'), [])
})

test('Potala Palace recommends distinct outings and retains the original nearby records', async () => {
  const { nearbyPlaces } = await import('./scenic.ts')
  const { recommendNearby } = await import('./nearby-discovery.ts')
  const palace = places.find(place => place.slug === 'potala-palace')!
  const records = nearbyPlaces(palace, places, Infinity)
  const picks = recommendNearby(records, undefined, palace)
  assert.equal(picks.length, 5)
  assert.ok(picks.some(place => place.name_zh === '大昭寺'))
  assert.ok(!picks.some(place => ['Jokhang Monastery', '布达拉宫'].includes(place.name_zh)))
  assert.ok(records.some(place => place.slug === 'osm-w226201282'))
})

test('city-qualified landmarks, traditional names and short names resolve in both search views', () => {
  for (const [term, id] of [['西安兵马俑', 'mausoleum-of-qin-shi-huang'], ['陝歷博', 'wd-q1151210']]) {
    const matches = places.filter(p => matchesSearch(p, term) && visibleInDiscovery(p, 'travel', term))
    assert.equal(sortSearchResults(matches, term)[0]?.slug, id)
    assert.equal(rankPlaceSuggestions(term, matches, [], '')[0]?.slug, id)
  }
  const ids = (term: string) => places.filter(p => matchesSearch(p, term)).map(p => p.slug)
  assert.ok(ids('台北故宫').length)
  assert.deepEqual(ids('臺北故宮'), ids('台北故宫'))
})

test('every region offers a bounded overview and each displayed interest has eligible outings', async () => {
  const { regionalOutings } = await import('./nearby-discovery.ts')
  for (const region of REGIONS) {
    const overview = regionalOutings(places.filter(p => p.province_zh === region.name_zh), 'zh', true)
    const picks = overview.select()
    assert.ok(picks.length > 0 && picks.length <= 8, region.id)
    assert.ok(picks.every(p => !p.duplicate_of && p.trail_kind !== 'segment' && p.coordinate_status !== 'unverified'))
    for (const interest of overview.interests) assert.ok(overview.select(interest).length > 0)
  }
})

test('sparse scopes keep distinct branches, omit internal details and can return no recommendations', async () => {
  const { regionalOutings } = await import('./nearby-discovery.ts')
  const museum: ScenicArea = { ...example, source_id: 'openstreetmap', subtype: 'museum', scope: 'site', categories: ['museum'], name_zh: '本馆', name_en: 'Main museum', slug: 'main' }
  const branch = { ...museum, slug: 'branch', name_zh: '西馆', longitude: museum.longitude + .05 }
  const hidden = [
    { ...museum, slug: 'duplicate', duplicate_of: museum.slug }, { ...museum, slug: 'pending', coordinate_status: 'unverified' as const },
    { ...museum, slug: 'segment', trail_kind: 'segment' as const }, { ...museum, slug: 'private', access: 'private' },
    { ...museum, slug: 'pavilion', subtype: 'pavilion' }, { ...museum, slug: 'pass', subtype: 'saddle' },
  ]
  const overview = regionalOutings([museum, ...hidden, branch], 'en')
  assert.deepEqual(overview.select('museum').map(p => p.slug).sort(), ['branch', 'main'])
  assert.deepEqual(overview.select('walk'), [])
  assert.deepEqual(regionalOutings(hidden, 'zh').select(), [])
})

test('documented site membership can cross the nearby radius without inheriting ratings', async () => {
  const { missingHighlightIds, siteHighlights } = await import('./nearby-discovery.ts')
  const site = places.find(p => p.slug === 'shen-nong-jia-sheng-tai-tourist-area')!
  assert.equal(missingHighlightIds(site, new Map()).length, 2)
  const highlights = siteHighlights(site, places)
  assert.equal(highlights.length, 2)
  assert.ok(highlights.every(p => p.distance_km > 10 && !p.grade))
})

test('reviewed polygons preserve old IDs, city searches, separate banks and ungraded features', () => {
  const review = JSON.parse(readFileSync(new URL('../../scripts/data/location-review.json', import.meta.url), 'utf8'))
  const placesById = new Map(places.map(place => [place.slug, place]))
  for (const row of review.corrections) {
    const place = placesById.get(row.slug)!
    assert.equal(place.grade, '5A')
    if (row.slug === 'hongze-lake') {
      assert.equal(place.coordinate_source, 'wikivoyage')
      assert.deepEqual([place.latitude, place.longitude], [33.2474, 118.32896])
      assert.equal(place.coordinate_review_url, row.identityUrl)
      continue
    }
    if (!row.osmSlug) {
      assert.equal(place.coordinate_status, 'unverified')
      assert.deepEqual([place.latitude, place.longitude], row.previous)
      continue
    }
    const feature = placesById.get(row.osmSlug)!
    assert.equal(feature.grade, null)
    assert.equal(feature.duplicate_of, row.component ? undefined : row.slug)
    assert.deepEqual([place.latitude, place.longitude], row.representative)
    assert.equal(feature.district_zh, row.district)
    assert.equal(place.coordinate_source_url, row.coordinateUrl)
    assert.ok(visibleInDiscovery(feature, 'travel', '', true))
  }
  const search = (term: string) => sortSearchResults(searchPlaces(places, term).filter(p => visibleInDiscovery(p, 'travel', term)), term)[0]
  const east = search('山西壶口瀑布'), west = search('陕西壶口瀑布')
  assert.equal(east.city_zh, '临汾市')
  assert.equal(west.city_zh, '延安市')
  assert.notEqual(east.longitude, west.longitude)
  assert.equal(search('茶峒').slug, review.township.slug)
  assert.equal(search('八泉峡').slug, 'taihang-mountains')
  assert.equal(search('Helan Mountain Rock Art').slug, 'osm-w687881233')
  assert.equal(placesById.get(review.rockArtHold.slug)?.coordinate_status, 'unverified')
  const haikou = [
    ['海口西天庙', 'wikivoyage-xitian-temple', '龙华区'],
    ['Haikou Hainan Planning Exhibition Hall', 'wikivoyage-hainan-planning-exhibition-hall', '美兰区'],
    ['海口海南省图书馆', 'wikivoyage-hainan-provincial-library', '琼山区'],
  ]
  for (const [term, slug, district] of haikou) {
    const place = search(term)
    assert.equal(place.slug, slug)
    assert.equal(place.district_zh, district)
    assert.equal(place.grade, null)
    assert.equal(place.coordinate_source, 'wikivoyage')
    assert.equal(place.guide_links?.en?.url, 'https://en.wikivoyage.org/wiki/Haikou')
  }
  assert.equal(placesById.get('osm-n14024249186')?.name_zh, '武圣庙')
  assert.equal(placesById.get('wd-q11150077')?.name_zh, '海南省博物馆')
  for (const row of review.profiles) {
    const place = placesById.get(row.slug)!
    assert.equal(place.description_zh, row.zh)
    assert.equal(place.description_en, row.en)
    assert.equal(place.description_sources?.en?.translation_by, 'Seekscape')
  }
})
