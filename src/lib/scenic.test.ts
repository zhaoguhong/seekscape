import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { appendSearchBatch, FAVORITES_KEY, makeGeoJSON, matchesExactSearchName, matchesSearch, nearbyPlaces, prepareSearchIndex, readFavorites, safeGuideUrl, searchPlaces, shortProvince, sortAreas, sortSearchResults } from './scenic.ts'
import { REGIONS } from './regions.ts'
import type { ScenicArea } from './scenic.ts'

const areas: ScenicArea[] = JSON.parse(await readFile(new URL('../../public/data/scenic-areas.json', import.meta.url), 'utf8'))

test('bundled data has unique identities and valid 5A point coordinates', () => {
  assert.ok(areas.length >= 300)
  assert.equal(new Set(areas.map((area) => area.slug)).size, areas.length)
  for (const area of areas) {
    assert.equal(area.grade, '5A')
    assert.ok(area.name_zh && area.city_zh && area.province_zh)
    assert.ok(area.latitude >= 18 && area.latitude <= 54)
    assert.ok(area.longitude >= 73 && area.longitude <= 136)
  }
})

test('search finds destinations by city, province, Chinese name and pinyin', () => {
  const westLake = areas.find((area) => area.name_zh.includes('西湖') && area.city_zh.includes('杭州'))!
  assert.ok(westLake)
  assert.ok(matchesSearch(westLake, '杭州'))
  assert.ok(matchesSearch(westLake, '浙江 西湖'))
  assert.ok(matchesSearch(westLake, 'XI HU'))
  assert.ok(matchesSearch(westLake, '  '))
  assert.equal(matchesSearch(westLake, '北京'), false)
})

test('search understands location-prefixed Chinese without requiring spaces', () => {
  const westLake = areas.find(area => area.slug === 'west-lake')!
  for (const query of ['杭州西湖', '杭州市西湖', '浙江杭州西湖', '浙江省杭州市西湖', '西湖 杭州']) {
    assert.ok(matchesSearch(westLake, query), query)
  }
  assert.equal(matchesSearch(westLake, '北京西湖'), false)
  assert.equal(matchesSearch(westLake, '杭州不存在的山峰'), false)
  const districtLake = { ...westLake, district_zh: '西湖区', aliases: ['西湖'] }
  assert.ok(matchesSearch(districtLake, '杭州西湖'), 'district names must not swallow the requested place name')
})

test('search ranks exact local names ahead of other matches without removing same-name records', () => {
  const base = areas.find(area => area.slug === 'west-lake')!
  const exact = { ...base, slug: 'local-lake', name_zh: '西湖', grade: null, source_id: 'openstreetmap' } as ScenicArea
  const museum = { ...base, slug: 'local-museum', name_zh: '西湖博物馆', name_en: 'West Lake Museum' }
  const elsewhere = { ...base, slug: 'elsewhere', name_zh: '杭州西湖', city_zh: '桃园市', province_zh: '台湾省', province_en: 'Taiwan', grade: null } as ScenicArea
  const input = [museum, elsewhere, exact]
  assert.ok(input.every(area => matchesSearch(area, '杭州西湖')))
  assert.deepEqual(sortSearchResults(input, '杭州西湖').map(area => area.slug), ['local-lake', 'elsewhere', 'local-museum'])
  assert.deepEqual(input.map(area => area.slug), ['local-museum', 'elsewhere', 'local-lake'])
  assert.deepEqual(sortSearchResults(input, '  '), sortAreas(input))
})

test('location-qualified institution names outrank nearby stops without replacing a source title', () => {
  const museum = Object.freeze({ ...areas[0], name_zh: '国立台湾博物馆', name_en: 'National Taiwan Museum',
    province_zh: '台湾省', province_en: 'Taiwan', city_zh: '台北市', city_en: 'Taipei', aliases: [], pinyin: '' })
  const hall = { ...museum, name_zh: museum.name_zh + '土银展示馆', name_en: museum.name_en + ' Exhibition Hall' }
  const stop = { ...museum, name_zh: '博物馆公车站', name_en: 'Museum Bus Stop' }
  for (const term of ['臺灣博物館', '台湾 博物馆', 'Taiwan Museum']) {
    assert.equal(matchesExactSearchName(museum, term), true, term)
    assert.equal(sortSearchResults([stop, hall, museum], term)[0], museum, term)
  }
  assert.equal(matchesExactSearchName(museum, 'Museum'), false)
  assert.equal(matchesExactSearchName({ ...museum, name_en: 'National History Museum' }, 'History Museum'), false)
  assert.equal(museum.name_zh, '国立台湾博物馆')
  assert.deepEqual(museum.aliases, [])
})

test('location-aware search preserves English, pinyin and every region entry', () => {
  const base = areas.find(area => area.slug === 'west-lake')!
  const lake = { ...base, city_en: 'Hangzhou' }
  for (const query of ['Hangzhou West Lake', 'Hangzhou XI HU', 'XI HU Hangzhou', '杭州市 West Lake']) assert.ok(matchesSearch(lake, query), query)
  for (const region of REGIONS) {
    const local = { ...base, name_zh: '测试景点', name_en: 'Test Place', pinyin: 'ce shi jing dian', province_zh: region.name_zh, province_en: region.name_en, city_zh: '' }
    for (const name of [shortProvince(region.name_zh), region.name_en, ...region.aliases]) assert.ok(matchesSearch(local, `${name}测试景点`), name)
  }
})

test('catalog batches can prewarm search without changing immutable records or exact local matches', () => {
  const lake = Object.freeze({ ...areas.find(area => area.slug === 'west-lake')!, city_en: 'Hangzhou', aliases: ['西湖'], pinyin: 'xi hu', district_zh: '西湖区' })
  const batch = Object.freeze([lake])
  const before = JSON.stringify(batch)
  prepareSearchIndex(batch)
  prepareSearchIndex(batch)
  for (const query of ['杭州市西湖', '浙江杭州西湖', '西湖 Hangzhou', '杭州西湖杭州', 'Hangzhou XI HU']) {
    assert.ok(matchesSearch(lake, query), query)
    assert.ok(matchesExactSearchName(lake, query), query)
  }
  assert.equal(matchesSearch(lake, '北京西湖'), false)
  assert.equal(matchesSearch({ ...lake, name_zh: '杭州植物园', name_en: 'Hangzhou Botanical Garden', pinyin: 'hang zhou zhi wu yuan', aliases: [] }, '杭州西湖'), false, 'A district suffix must not turn the city qualifier into a different place name')
  assert.equal(JSON.stringify(batch), before)
})

test('national search batches preserve matching order including aliases, collisions and abandoned cache rows', () => {
  const staged: ScenicArea[] = []
  const lake = { ...areas.find(p => p.slug === 'west-lake')!, district_zh: '西湖区', city_en: 'Hangzhou',
    aliases: ['西湖', 'Ｘī Ｈú', '莊園', '🌊岸', 'a'] }
  appendSearchBatch(staged, [{ ...lake, slug: 'stale', aliases: ['obsolete'] }])
  assert.equal(searchPlaces(staged, 'obsolete').length, 1)
  staged.length = 0
  appendSearchBatch(staged, [lake, { ...lake, slug: 'second', aliases: ['b'] }])
  appendSearchBatch(staged, areas.slice(0, 22))
  appendSearchBatch(staged, areas.slice(22))
  for (const term of ['obsolete', '湖杭', '杭州西湖', '西湖 杭州', '浙江省杭州市西湖区西湖', '杭州市 West Lake',
    'west lake zhejiang', 'hangzhouxihu', '杭州市 杭州', 'Ｘī Ｈú', '庄园', '🌊岸', '湖', 'a', '___', '台灣', '浙江']) {
    assert.deepEqual(searchPlaces(staged, term), staged.filter(row => matchesSearch(row, term)), term)
  }
})

test('same-name districts, different spellings and country labels keep independent search terms across batches', () => {
  const first = { ...areas[0], slug: 'nj', name_zh: '玉兰园', name_en: 'Magnolia', pinyin: 'yulan yuan', aliases: [],
    province_zh: '江苏省', province_en: 'Jiangsu', city_zh: '南京市', city_en: 'Nanjing', district_zh: '鼓楼区' }
  const second = { ...first, slug: 'fz', province_zh: '福建省', province_en: 'Fujian', city_zh: '福州市', city_en: 'Fuzhou' }
  const staged: ScenicArea[] = []
  appendSearchBatch(staged, [first, second])
  const find = (query: string) => searchPlaces(staged, query).map(p => p.slug)
  assert.deepEqual(find('南京鼓楼玉兰园'), ['nj'])
  appendSearchBatch(staged, [{ ...first, slug: 'nj-two' }, { ...second, slug: 'other-spelling', city_en: 'Foochow' }])
  assert.deepEqual(find('南京鼓楼玉兰园'), ['nj', 'nj-two'])
  assert.deepEqual(find('福州鼓楼区玉兰园'), ['fz', 'other-spelling'])
  assert.deepEqual(find('福州鼓楼区'), ['fz', 'other-spelling'])
  assert.deepEqual(find('南京市鼓樓區'), ['nj', 'nj-two'])
  assert.deepEqual(find('江苏省南京市鼓楼区'), find('江苏省 南京市 鼓楼区'))
  assert.deepEqual(find('鼓楼区 南京市'), ['nj', 'nj-two'])
  assert.deepEqual(find('南京鼓楼'), [])
  assert.equal(matchesExactSearchName(first, '南京鼓楼区'), false)
  assert.deepEqual(find('Fuzhou Magnolia'), ['fz'])
  assert.deepEqual(find('Foochow Magnolia'), ['other-spelling'])
  appendSearchBatch(staged, [
    { ...first, slug: 'tw-town', province_zh: '台湾省', city_zh: '彰化县', district_zh: '鹿港镇' },
    { ...first, slug: 'tw-village', province_zh: '台湾省', city_zh: '台东县', district_zh: '兰屿乡' },
  ])
  assert.deepEqual(find('彰化縣鹿港鎮'), ['tw-town'])
  assert.deepEqual(find('彰化鹿港玉兰园'), ['tw-town'])
  assert.deepEqual(find('臺東蘭嶼鄉'), ['tw-village'])
  const taipei = { ...first, name_zh: '探索馆', city_zh: '台北市', city_en: 'Taipei', province_zh: '台湾省',
    province_en: 'Taiwan', district_zh: '信义区', district_en: 'Xinyi District' }
  appendSearchBatch(staged, [
    { ...taipei, slug: 'museum' },
    { ...taipei, slug: 'other-district', district_zh: '中正区', district_en: 'Zhongzheng District', name_zh: '信义公园', name_en: 'Xinyi Park' },
    { ...taipei, slug: 'no-source', district_en: undefined },
  ])
  assert.deepEqual(find('Taipei Xinyi District'), ['museum'])
  assert.deepEqual(find('TaipeiXinyiDistrict'), ['museum'])
  assert.deepEqual(find('Taipei Xinyi 探索馆'), ['museum'])
  assert.deepEqual(find('Taipei Xinyi District 探索馆'), ['museum'])
  assert.deepEqual(find('Taipei Xinyi 公园'), ['other-district'])
  assert.deepEqual(find('臺北信義區'), ['museum', 'no-source'])
  const abroad = { ...first, city_zh: '', city_en: '', district_zh: '', province_zh: '', province_en: '' }
  appendSearchBatch(staged, [{ ...abroad, slug: 'fr', country_codes: ['FR'] }, { ...abroad, slug: 'jp', country_codes: ['JP'] }])
  assert.deepEqual(find('法国玉兰园'), ['fr'])
  assert.deepEqual(find('Japan Magnolia'), ['jp'])
})

test('nearby grid preserves brute-force distance, boundary coverage and stable ties across repeated selections', () => {
  const center = { ...areas[0], slug: 'center', latitude: 30, longitude: 120 }
  const points = Array.from({ length: 80 }, (_, index) => ({ ...center, slug: `point-${index}`, latitude: 30 + (index % 9 - 4) * .025, longitude: 120 + (index % 11 - 5) * .025 }))
  points.unshift({ ...center, slug: 'equal-first', longitude: 120.01 }, { ...center, slug: 'equal-second', longitude: 119.99 }, center)
  points.push({ ...center, slug: 'far-north', latitude: 30.12 }, { ...center, slug: 'far-east', longitude: 120.15 })
  const before = JSON.stringify(points)
  const reference = (selected: ScenicArea, candidates: ScenicArea[], limit: number) => candidates
    .filter(point => point.slug !== selected.slug && Math.abs(point.latitude - selected.latitude) < .12 && Math.abs(point.longitude - selected.longitude) < .15)
    .map(point => {
      const radians = Math.PI / 180
      const haversine = Math.sin((point.latitude - selected.latitude) * radians / 2) ** 2 + Math.cos(point.latitude * radians) * Math.cos(selected.latitude * radians) * Math.sin((point.longitude - selected.longitude) * radians / 2) ** 2
      return { ...point, distance_km: 12742 * Math.asin(Math.min(1, Math.sqrt(haversine))) }
    }).filter(point => point.distance_km <= 10).sort((a, b) => a.distance_km - b.distance_km).slice(0, limit)
  for (const selected of [center, points[20], points[45], center]) for (const limit of [1, 6, 50, 100]) {
    assert.deepEqual(nearbyPlaces(selected, points, limit), reference(selected, points, limit))
  }
  assert.deepEqual(nearbyPlaces(center, points.filter(point => point.slug === 'equal-second')), reference(center, points.filter(point => point.slug === 'equal-second'), 6))
  assert.deepEqual(nearbyPlaces(center, points, 0), [])
  assert.deepEqual(nearbyPlaces(center, []), [])
  assert.equal(JSON.stringify(points), before)
})

test('favorites tolerate corrupted storage and deduplicate valid IDs', () => {
  assert.deepEqual([...readFavorites({ getItem: () => '{broken' })], [])
  assert.deepEqual([...readFavorites({ getItem: () => '{"oops":true}' })], [])
  assert.deepEqual([...readFavorites({ getItem: (key) => {
    assert.equal(key, FAVORITES_KEY)
    return '["west-lake","west-lake",null,1,""]'
  } })], ['west-lake'])
  assert.deepEqual([...readFavorites({ getItem: () => { throw new Error('Unavailable storage') } })], [])
})

test('map data uses longitude first and retains favorite state', () => {
  const area = areas[0]
  const point = makeGeoJSON([area], new Set([area.slug])).features[0]
  assert.deepEqual(point.geometry.coordinates, [area.longitude, area.latitude])
  assert.equal(point.properties?.favorite, true)
  assert.equal(point.id, area.slug)
})

test('guide links allow only the documented HTTPS publisher', () => {
  assert.ok(safeGuideUrl(areas[0]))
  assert.equal(safeGuideUrl({ ...areas[0], guide_url: 'javascript:alert(1)' }), undefined)
  assert.equal(safeGuideUrl({ ...areas[0], guide_url: 'https://loreroutes.com.evil.test/' }), undefined)
})

test('featured ordering keeps input intact and province names stay readable', () => {
  const input = [...areas]
  const sorted = sortAreas(input)
  assert.deepEqual(input, areas)
  assert.ok(sorted[0].name_zh.includes('西湖'))
  assert.ok(sorted[0].city_zh.includes('杭州'))
  assert.equal(shortProvince('广西壮族自治区'), '广西')
  assert.equal(shortProvince('内蒙古自治区'), '内蒙古')
})
