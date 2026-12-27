import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { visibleInDiscovery } from './discovery.ts'
import { rankPlaceSuggestions } from './home-search.ts'
import { searchCard } from './local-catalog.ts'
import {
	matchesExactSearchName,
	prepareSearchIndex,
	searchPlaces,
	sortSearchResults,
	type ScenicArea,
} from './scenic.ts'
import { getSiteSearchNames, normalizeSearch, normalizedPlaceNames, regionalNameForms } from './search-normalize.ts'

const sites: ScenicArea[] = JSON.parse(
	readFileSync(new URL('../../public/data/scenic-areas.json', import.meta.url), 'utf8'),
)
const westLake = sites.find((site) => site.slug === 'west-lake')!

function place(slug: string, name: string, patch: Partial<ScenicArea> = {}): ScenicArea {
	return {
		slug,
		name_zh: name,
		name_en: '',
		pinyin: '',
		grade: null,
		province_zh: '浙江省',
		province_en: 'Zhejiang',
		city_zh: '杭州市',
		city_en: 'Hangzhou',
		district_zh: '西湖区',
		latitude: 30.25,
		longitude: 120.14,
		source_id: 'openstreetmap',
		coordinate_source: 'openstreetmap',
		subtype: 'attraction',
		profile_url: '',
		guide_url: '',
		...patch,
	}
}

function results(areas: ScenicArea[], term: string) {
	return sortSearchResults(
		searchPlaces(areas, term).filter((area) => visibleInDiscovery(area, 'travel', term)),
		term,
	)
}

test('full museum names outrank a local category, including a province and city in the query', () => {
	const local = { city_zh: '武汉市', province_zh: '湖北省', city_en: 'Wuhan', province_en: 'Hubei', subtype: 'museum' }
	const museum = place('venue', '武汉博物馆', local)
	const items = [
		place('generic', '博物馆', local),
		place('other', '湖北省博物馆', { ...local, has_guide: true }),
		museum,
	]
	for (const term of ['武汉博物馆', '武汉市博物馆', '湖北省武汉市博物馆', '武漢 博物館']) {
		assert.equal(results(items, term)[0], museum, term)
		assert.equal(rankPlaceSuggestions(term, items, [], '', { region: 'hubei', city: '武汉市' })[0], museum, term)
	}
	assert.equal(results(items, '湖北省博物馆')[0], items[1])
})

test('a primary scenic title is searchable on a fresh name shard and in a prepared national index', () => {
	const badaling = sites.find((p) => p.name_zh.startsWith('八达岭长城'))!
	const mutianyu = sites.find((p) => p.name_zh.startsWith('慕田峪长城'))!
	const wuyi = sites.find((p) => p.slug === 'wuyi-mountains')!
	const ungraded = place('wall', '八达岭长城', {
		name_en: 'Badaling Great Wall',
		city_zh: '北京市',
		district_zh: '延庆区',
	})
	const hill = place('ridge', '武夷山', {
		city_zh: '三明市',
		district_zh: '建宁县',
		subtype: 'ridge',
		source_id: 'geonames',
	})
	const places = [hill, ungraded, badaling, mutianyu, wuyi, westLake]
	const original = structuredClone(places)
	prepareSearchIndex(places, places.map(normalizedPlaceNames))
	for (const [term, expected] of [
		['八达岭长城', badaling],
		['八達嶺長城', badaling],
		['Badaling Great Wall', badaling],
		['慕田峪长城', mutianyu],
		['Mutianyu Great Wall', mutianyu],
		['武夷山', wuyi],
		['武夷山景区', wuyi],
		['西湖景区', westLake],
		['西湖风景区', westLake],
	] as const) {
		const cards = places
			.filter((p) =>
				[p.name_zh, p.name_en, ...(regionalNameForms(p) ?? [])].some(
					(name) => normalizeSearch(name) === normalizeSearch(term),
				),
			)
			.map((p) => searchCard(p))
		assert.equal(rankPlaceSuggestions(term, [], cards, '')[0]?.slug, expected.slug, term)
		assert.equal(results(places, term)[0], expected, term)
	}
	assert.equal(matchesExactSearchName(badaling, '慕田峪长城'), false)
	assert.equal(matchesExactSearchName(mutianyu, 'Badaling Great Wall'), false)
	assert.equal(results(places, '三明武夷山')[0], hill)
	assert.ok(results(places, '八达岭长城').includes(ungraded))
	assert.deepEqual(places, original)
})

test('a city prefix inside the official title does not demote a venue behind numbered exhibits', () => {
	const city = {
		province_zh: '四川省',
		province_en: 'Sichuan',
		city_zh: '成都市',
		city_en: 'Chengdu',
		district_zh: '成华区',
	}
	const base = place('base', '成都大熊猫繁育研究基地', {
		...city,
		subtype: 'zoo',
		scope: 'site',
		has_guide: true,
		description_zh: '成都大熊猫繁育研究基地（简称熊猫基地）。另一处场馆（简称熊猫谷）。',
		description_sources: { zh: { provider: 'catalog', url: 'https://example.org/' } },
	})
	const exhibits = [2, 3, 4, 5, 6, 7].map((i) => place(String(i), '大熊猫' + i + '号别墅', city))
	const places = [...exhibits, base]
	for (const term of ['成都大熊猫', '成都 大熊猫', '成都熊猫基地', '成都大熊猫基地', '熊猫基地', '大熊猫 基地']) {
		assert.equal(results(places, term)[0], base, term)
		assert.equal(rankPlaceSuggestions(term, places, [], '', { region: 'sichuan', city: '成都市' })[0], base, term)
	}
	assert.equal(results(places, '成都大熊猫2号别墅')[0], exhibits[0])
	assert.deepEqual(results(places, '熊猫谷'), [])
	assert.deepEqual(getSiteSearchNames({ ...base, description_sources: undefined }), [])
	assert.deepEqual(getSiteSearchNames({ ...base, name_zh: '熊猫馆' }), [])
})

test('an explicit district is different from a spaced city and landmark, even with namesakes', () => {
	const museum = place('museum', '茶叶博物馆')
	const namesake = place('elsewhere', '湖东社区公园', { city_zh: '苗栗县', district_zh: '西湖乡' })
	const district = place('other', '滨水公园', { city_zh: '武汉市', district_zh: '东西湖区' })
	const places = [namesake, district, museum, westLake]
	for (const term of ['杭州 西湖', '杭州西湖', '西湖 杭州', '浙江省 杭州市 西湖']) {
		assert.deepEqual(results(places, term), [westLake], term)
	}
	for (const term of ['西湖区', '杭州 西湖区', '杭州市西湖區', '西湖区 杭州']) {
		assert.deepEqual(results(places, term), [museum], term)
	}
	const liaoning = place('liaoning', '朝阳鸟化石国家地质公园景区', {
		city_zh: '朝阳市',
		district_zh: '龙城区',
		grade: '4A',
	})
	const beijing = place('beijing', '朝阳公园', { city_zh: '北京市', district_zh: '朝阳区' })
	assert.deepEqual(results([liaoning, beijing], '朝阳区'), [beijing])
	assert.equal(results([liaoning, beijing], '朝阳公园')[0], beijing)
})

test('a single leftover character cannot promote a different city or a distant namesake', () => {
	const qianfo = place('hill', '千佛山景区', { city_zh: '济南市', district_zh: '历下区', grade: '4A' })
	const foshan = place('park', '千灯湖公园', { city_zh: '佛山市', district_zh: '南海区' })
	assert.equal(results([foshan, qianfo], '千佛山')[0], qianfo)
	const lake = place('lake', '昆明湖', { city_zh: '北京市', district_zh: '海淀区', has_guide: true })
	const dianchi = place('dianchi', '滇池', {
		city_zh: '昆明市',
		district_zh: '呈贡区',
		aliases: ['昆明湖'],
		has_guide: true,
	})
	assert.deepEqual(results([dianchi, lake], '昆明湖'), [lake, dianchi])
	assert.equal(results([dianchi, lake], '昆明滇池')[0], dianchi)
})
