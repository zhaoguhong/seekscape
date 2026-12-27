import test from 'node:test'
import assert from 'node:assert/strict'
import {
	deviceNeighborhoodRequest,
	destinationRequest,
	destinationUrl,
	neighborhoodCenters,
	exactDestinations,
	explorerRequest,
	findDestinations,
	neighborhoodRequest,
	nearbyTerm,
} from './destination-search.ts'
import { filterAlternatives, filterExplorerAreas } from './explorer-results.ts'
import { resultRefinements } from './result-refinements.ts'
import { activityQuery, matchesActivity } from './place-activity.ts'
import { emptyExplorerSnapshot, explorerUrl, readExplorerEntry, readExplorerUrl } from './navigation.ts'
import { regionalOutings } from './nearby-discovery.ts'
import { groupNearbyNames } from './home-search.ts'
import { emptySavedPlans } from './saved-plans.ts'
import { REGIONS } from './regions.ts'
import type { LocalDirectory } from './local-catalog.ts'
import type { ScenicArea } from './scenic.ts'

function city(city: string, en: string) {
	return { city, en, file: en, count: 1, bounds: [118, 30, 120, 33] as [number, number, number, number] }
}
const directory: LocalDirectory = {
	metadata: { count: 7, snapshot: null, retrievedAt: '' },
	spatial: [],
	venueNames: ['朝阳公园', '北海公园'],
	regions: {
		zhejiang: [city('杭州市', 'Hangzhou')],
		jiangsu: [city('苏州市', 'Suzhou')],
		anhui: [city('宿州市', 'Suzhou')],
		liaoning: [city('朝阳市', 'Chaoyang')],
		jilin: [city('吉林市', 'Jilin')],
		shaanxi: [city('西安市', 'Xi’an')],
		fujian: [city('厦门市', 'Xiamen')],
	},
}

test('general beaches and the coastal subset keep distinct queries in both languages', () => {
	for (const key of ['beach', 'coast', 'garden', 'town'] as const) {
		for (const language of ['zh', 'en'] as const) {
			const query = activityQuery(key, language)
			assert.equal(explorerRequest(query, directory)?.activity, key, query)
		}
	}
	for (const query of ['沙滩', 'Beach', 'beaches', 'beach in Xiamen', 'Beaches in Xiamen'])
		assert.equal(explorerRequest(query, directory)?.activity, 'beach', query)
	for (const query of ['看海', '厦门海边', 'coastal beach in Xiamen', 'coastal beaches in Xiamen'])
		assert.equal(explorerRequest(query, directory)?.activity, 'coast', query)
	assert.equal(explorerRequest('Xiamen Beach', directory), undefined)
	assert.equal(explorerRequest('白城沙滩', directory), undefined)
})

test('destination picker keeps all provinces, resolves qualified cities and leaves namesakes distinct', () => {
	assert.deepEqual(
		findDestinations('', directory)
			.filter((r) => !r.city)
			.map((r) => r.region),
		REGIONS.map((r) => r.id),
	)
	assert.equal(exactDestinations('吉林', directory)[0].city, '')
	assert.equal(exactDestinations('Jilin City', directory)[0].city, '吉林市')
	assert.equal(exactDestinations('XiAn', directory)[0].city, '西安市')
	assert.deepEqual(
		exactDestinations('Suzhou', directory)
			.map((r) => r.city)
			.sort(),
		['宿州市', '苏州市'].sort(),
	)
	for (const name of ['江苏苏州', '江蘇省蘇州市', 'Suzhou, Jiangsu', 'Jiangsu Suzhou']) {
		assert.equal(exactDestinations(name, directory)[0]?.city, '苏州市', name)
		assert.equal(findDestinations(name, directory)[0]?.region, 'jiangsu', name)
	}
	assert.equal(explorerRequest('Suzhou', directory, 'anhui')?.destinations[0].city, '宿州市')
	assert.equal(explorerRequest('蘇州', directory, 'zhejiang')?.destinations[0].city, '苏州市')
})

test('whole activities and grades become filters only when their location is known', () => {
	for (const [name, location, category] of [
		['杭州看展', '杭州市', 'museum'],
		['Parks in Hangzhou', '杭州市', 'park'],
		['杭州公园', '杭州市', 'park'],
		['朝阳 公园', '朝阳市', 'park'],
		['Hangzhou museums', '杭州市', 'museum'],
	]) {
		const intent = destinationRequest(name, '', directory)
		assert.equal(intent.category, category)
		assert.equal(intent.destinations[0]?.city, location)
		assert.deepEqual(explorerRequest(name, directory), intent)
	}
	for (const name of [
		'杭州博物馆',
		'苏州园林',
		'同里古镇',
		'人民公园',
		'朝阳公园',
		'北海公园',
		'杭州西湖',
		'板桥435A',
		'杭州博物馆西馆',
		'Hangzhou Museum',
	]) {
		assert.equal(explorerRequest(name, directory), undefined, name)
	}
	for (const name of ['杭州 5A', '杭州五A级景点', '杭州市AAAAA景区', '5A in Hangzhou', '杭州５Ａ級景區']) {
		const intent = explorerRequest(name, directory)!
		assert.equal(intent.grade, '5A', name)
		assert.equal(intent.destinations[0]?.city, '杭州市', name)
	}
	assert.equal(explorerRequest('想去西安看古迹', directory)?.outings, 'heritage')
	assert.equal(explorerRequest('北京有什么好玩的？', directory)?.destinations[0]?.region, 'beijing')
	for (const phrase of ['杭州步道', '杭州徒步', 'trails in Hangzhou']) {
		assert.equal(explorerRequest(phrase, directory)?.category, 'hiking')
	}
	assert.equal(explorerRequest('杭州散步', directory)?.outings, 'walk')
	assert.equal(explorerRequest('厦门看海', directory)?.activity, 'coast')
	for (const query of ['杭州看展', '杭州有哪些博物馆', '杭州的博物馆', '杭州博物馆推荐']) {
		assert.equal(explorerRequest(query, directory)?.category, 'museum', query)
	}
	assert.equal(explorerRequest('杭州有哪些5A景区', directory)?.grade, '5A')
	assert.equal(explorerRequest('苏州的园林', directory)?.activity, 'garden')
	assert.equal(explorerRequest('苏州有哪些古镇', directory)?.activity, 'town')
	assert.equal(explorerRequest('苏州周末去哪玩', directory)?.destinations[0]?.city, '苏州市')
	for (const query of ['杭州周末去哪儿？', '杭州怎么玩', '杭州在哪玩', 'Things to do in Hangzhou']) {
		assert.equal(explorerRequest(query, directory)?.destinations[0]?.city, '杭州市', query)
	}
	for (const query of ['杭州的寺庙', '杭州寺院', 'Temples in Hangzhou']) {
		assert.equal(explorerRequest(query, directory)?.category, 'religious', query)
	}
	assert.equal(explorerRequest('杭州免费公园', directory), undefined)
	const link = destinationUrl({ city: '杭州市', region: 'zhejiang' }, 'en', { category: 'museum', grade: '4A' })
	const snapshot = readExplorerUrl(new URL(link, 'https://example.org/'))
	assert.deepEqual(
		[snapshot.province, snapshot.city, snapshot.category, snapshot.grade],
		['zhejiang', '杭州市', 'museum', '4A'],
	)
})

test('a short prefecture name scopes the original destination without shadowing a province', () => {
	const names: LocalDirectory = {
		...directory,
		regions: {
			yunnan: [city('大理白族自治州', 'Dali'), city('西双版纳傣族自治州', 'Xishuangbanna')],
			qinghai: [city('海南藏族自治州', 'Hainan'), city('海西蒙古族藏族自治州', 'Haixi')],
			guizhou: [city('黔东南苗族侗族自治州', 'Qiandongnan')],
		},
	}
	for (const [term, full] of [
		['海西', '海西蒙古族藏族自治州'],
		['云南大理', '大理白族自治州'],
		['西雙版納', '西双版纳傣族自治州'],
		['黔东南', '黔东南苗族侗族自治州'],
	]) {
		assert.equal(exactDestinations(term, names)[0]?.city, full)
		assert.equal(findDestinations(term, names)[0]?.city, full)
		assert.equal(explorerRequest(term + '景点', names)?.destinations[0]?.city, full)
	}
	assert.equal(exactDestinations('海南', names)[0]?.region, 'hainan')
	assert.equal(exactDestinations('青海海南', names)[0]?.region, 'qinghai')
	assert.equal(explorerRequest('大理古城', names), undefined)
})

test('only explicit proximity requests become a nearby action', () => {
	for (const term of ['杭州西湖附近', '杭州西湖的周边景点', '杭州西湖周邊有什麼好玩的？'])
		assert.equal(nearbyTerm(term), '杭州西湖')
	assert.equal(nearbyTerm('places near West Lake'), 'West Lake')
	assert.equal(nearbyTerm('附近'), undefined)
	assert.equal(nearbyTerm('西湖'), undefined)
	for (const query of [
		'杭州西湖附近 3 公里的博物馆',
		'杭州西湖周邊３公里內的展館',
		'Museums within 3 km of 杭州西湖',
	]) {
		assert.deepEqual(neighborhoodRequest(query), { term: '杭州西湖', around: { interest: 'museum', radius: 3 } })
	}
	assert.equal(neighborhoodRequest('Parks near West Lake')?.around.interest, 'park')
	assert.equal(neighborhoodRequest('西湖附近2公里的博物馆'), undefined)
	assert.equal(neighborhoodRequest('故宫附近的酒店'), undefined)
	assert.equal(neighborhoodRequest('人民公园'), undefined)
})

function place(name: string, fields: Partial<ScenicArea> = {}): ScenicArea {
	return {
		slug: name,
		name_zh: name,
		name_en: name,
		pinyin: '',
		province_zh: '浙江省',
		province_en: 'Zhejiang',
		city_zh: '杭州市',
		city_en: 'Hangzhou',
		grade: null,
		latitude: 30.26,
		longitude: 120.1,
		has_guide: true,
		scope: 'site',
		categories: ['park'],
		subtype: 'park',
		profile_url: '',
		guide_url: '',
		coordinate_source: 'openstreetmap',
		...fields,
	}
}

test('a city, a qualified landmark and an explicit device request are distinct centers', () => {
	for (const query of ['附近3公里的公园', '我附近 3 公里內的公園', 'parks within 3 km of me']) {
		assert.deepEqual(deviceNeighborhoodRequest(query), { interest: 'park', radius: 3 })
		assert.equal(neighborhoodRequest(query), undefined)
		assert.equal(explorerRequest(query, directory)?.category, 'park')
	}
	for (const query of ['杭州附近', '苏州园林附近', '附近的酒店', 'West Lake', 'near the Bund'])
		assert.equal(deviceNeighborhoodRequest(query), undefined)
	for (const query of ['附近', '我的位置', 'near me', 'nearby']) assert.ok(deviceNeighborhoodRequest(query))
	assert.equal(deviceNeighborhoodRequest('附近博物馆')?.interest, 'museum')
	const request = destinationRequest('杭州周边的公园', '', directory)
	assert.equal(request.destinations[0]?.city, '杭州市')
	assert.equal(request.category, 'park')
	assert.equal(request.here, undefined)
	const center = place('西湖风景名胜区')
	const elsewhere = {
		province_zh: '上海市',
		city_zh: '上海市',
		city_en: 'Shanghai',
		province_en: 'Shanghai',
		longitude: 121.5,
	}
	const copy = place('杭州西湖', elsewhere)
	assert.deepEqual(neighborhoodCenters('杭州西湖', [center, copy]), [center])
	const namesake = place('西湖', elsewhere)
	assert.deepEqual(neighborhoodCenters('西湖', [center, namesake]), [center, namesake])
})

test('a broad park category prefers parks and keeps other records available', () => {
	const places = Array.from({ length: 15 }, (_, i) => place('公园' + i))
	const other = place('动物园', { subtype: 'zoo', grade: '4A' })
	const choices = regionalOutings([other, ...places], 'zh', false, 'park')
	const top = choices.select()
	assert.equal(top.length, 8)
	assert.ok(!top.includes(other))
	const all = choices.select(undefined, 24)
	assert.deepEqual(all.slice(0, 8), top)
	assert.equal(new Set(all).size, 16)
	assert.ok(all.includes(other))
	assert.equal(matchesActivity(place('古城公园'), 'town'), false)
	assert.equal(matchesActivity(place('同里古镇景区'), 'town'), true)
	const seaside = place('白城沙滩', {
		slug: 'osm-w164688343',
		subtype: 'beach',
		city_zh: '厦门市',
		longitude: 118.0996332,
		latitude: 24.4332908,
	})
	assert.equal(matchesActivity(seaside, 'coast'), true)
	assert.equal(matchesActivity({ ...seaside, coordinate_status: 'unverified' }, 'coast'), false)
	assert.equal(matchesActivity({ ...seaside, latitude: 31.4 }, 'coast'), false)
	assert.equal(matchesActivity({ ...seaside, slug: 'inland' }, 'coast'), false)
	assert.equal(matchesActivity(place('湘湖沙滩', { subtype: 'beach' }), 'beach'), true)
	assert.equal(matchesActivity(place('人工沙滩', { subtype: 'beach' }), 'coast'), false)
	assert.equal(matchesActivity(place('湘湖沙滩', { subtype: 'beach' }), 'coast'), false)
	assert.equal(matchesActivity(place('艺圃', { subtype: 'garden' }), 'garden'), true)
})

test('district and grade counts include only recorded values, and recovery relaxes one constraint at a time', () => {
	const rows = [
		place('a', { grade: '5A' }),
		place('b', { district_zh: '西湖区', district_en: 'Xihu', categories: ['museum', 'culture'] }),
		place('c', { district_zh: '西湖区', district_en: 'Xihu', categories: ['park', 'culture'] }),
		place('d', { district_zh: '上城区', district_en: 'Shangcheng', categories: ['museum'] }),
	]
	const snapshot = { ...emptyExplorerSnapshot(), province: 'zhejiang', city: '杭州市' }
	const facets = resultRefinements(rows, snapshot, 'en')
	assert.deepEqual(
		facets.find((f) => f.field === 'district')?.options.map((o) => [o.label, o.count]),
		[
			['Xihu', 2],
			['Shangcheng', 1],
		],
	)
	assert.equal(facets.find((f) => f.field === 'category')?.options.find((o) => o.value === 'culture')?.count, 2)
	assert.equal(facets.find((f) => f.field === 'grade')?.options[0]?.count, 1)
	const filters = { ...snapshot, district: '西湖区', plans: emptySavedPlans(), favorites: new Set<string>() }
	assert.deepEqual(
		filterExplorerAreas(rows, filters, '').map((row) => row.slug),
		['b', 'c'],
	)
	assert.deepEqual(filterAlternatives(rows, { ...filters, category: 'museum', grade: '5A' }, '', 'travel'), [
		{ field: 'grade', count: 1 },
	])
})

test('the district is shareable, while the batch and camera are restored only on the same history entry', () => {
	const snapshot = { ...emptyExplorerSnapshot(), province: 'zhejiang', city: '杭州市', district: '西湖区', pickPage: 2 }
	const url = explorerUrl(new URL('https://example.org/'), snapshot)
	assert.equal(readExplorerUrl(url).district, '西湖区')
	assert.equal(readExplorerUrl(url).pickPage, undefined)
	const state = { seekscape: { version: 2, snapshot } }
	assert.equal(readExplorerEntry(url, state).pickPage, 2)
	url.searchParams.set('district', '上城区')
	assert.equal(readExplorerEntry(url, state).pickPage, undefined)
	assert.equal(readExplorerUrl(new URL('https://example.org/?district=西湖区')).district, undefined)
})

test('districts require a recorded name and keep the parent city in namesake choices and URLs', () => {
	const sections: LocalDirectory = {
		...directory,
		regions: {
			zhejiang: [{ ...city('杭州市', 'Hangzhou'), districts: [['西湖区']] }],
			jiangxi: [{ ...city('南昌市', 'Nanchang'), districts: [['西湖区']] }],
			taiwan: [{ ...city('台北市', 'Taipei'), districts: [['信义区', 'Xinyi District']] }],
			beijing: [{ ...city('北京市', 'Beijing'), districts: [['朝阳区']] }],
		},
	}
	const both = exactDestinations('西湖區', sections)
	assert.deepEqual(both.map((row) => row.city).sort(), ['南昌市', '杭州市'].sort())
	assert.deepEqual(findDestinations('西湖区', sections), both)
	assert.equal(exactDestinations('浙江西湖区', sections)[0].city, '杭州市')
	assert.equal(exactDestinations('浙江省杭州市西湖区', sections)[0].city, '杭州市')
	assert.deepEqual(exactDestinations('江西杭州西湖区', sections), [])
	assert.equal(explorerRequest('西湖区公园', sections, 'zhejiang')?.destinations[0].city, '杭州市')
	assert.equal(explorerRequest('杭州西湖', sections), undefined)
	assert.equal(explorerRequest('杭州虚构区公园', sections), undefined)
	assert.equal(explorerRequest('西湖区博物馆', sections)?.category, 'museum')
	const museum = destinationRequest('北京朝陽區看展', '', sections)
	assert.equal(museum.destinations[0].district, '朝阳区')
	assert.equal(museum.destinations[0].city, '')
	assert.equal(museum.category, 'museum')
	for (const name of ['台北市信義區公園', 'Parks in Taipei Xinyi District', 'Parks in Xinyi District, Taipei']) {
		const request = explorerRequest(name, sections)!
		const href = destinationUrl(request.destinations[0], 'en', request)
		const result = readExplorerUrl(new URL(href, 'https://example.org/'))
		assert.deepEqual(
			[result.province, result.city, result.district, result.category],
			['taiwan', '台北市', '信义区', 'park'],
			name,
		)
	}
})

test('nearby namesakes from another source are grouped without combining records', () => {
	const park = place('中山公园', { slug: 'a', grade: '4A', district_zh: '西湖区' })
	const another = place('中山公園', { slug: 'b', coordinate_source: 'wikidata', latitude: park.latitude + 0.002 })
	const remote = { ...another, slug: 'c', latitude: park.latitude + 0.01 }
	const neighboring = { ...another, slug: 'd', district_zh: '上城区' }
	const sameSource = { ...park, slug: 'e' }
	const unverified = { ...another, slug: 'f', coordinate_status: 'unverified' as const }
	const { primary, more } = groupNearbyNames([park, another, remote, neighboring, sameSource, unverified])
	assert.deepEqual(
		primary.map((p) => p.slug),
		['a', 'c', 'd', 'e', 'f'],
	)
	assert.deepEqual(more, [another])
	assert.equal(more[0].grade, null)
	assert.equal(primary[0].grade, '4A')
})

test('result groups leave distinct places and records with independent ratings visible', () => {
	const a = place('临海公园', { slug: 'osm-n110' })
	const nearby = { ...a, slug: 'osm-w210', latitude: a.latitude + 0.0003 }
	const sameKind = { ...a, slug: 'osm-n111' }
	const separate = { ...nearby, slug: 'osm-r211', latitude: a.latitude + 0.0012 }
	const rated = { ...nearby, slug: 'osm-w212', grade: '4A' as const }
	const trail = { ...nearby, slug: 'osm-w213', scope: 'trail' as const }
	const overseas = { ...nearby, slug: 'osm-w214', city_zh: '' }
	const unknown = { ...nearby, slug: 'osm-w215', coordinate_status: 'unverified' as const }
	const otherSource = { ...separate, slug: 'd', coordinate_source: 'wikidata' as const }
	const input = [a, nearby, sameKind, separate, rated, trail, overseas, unknown, otherSource]
	const group = groupNearbyNames(input, 'results')
	assert.deepEqual(group.siblings.get(a.slug), [nearby])
	assert.equal(group.primary.includes(sameKind), true)
	for (const row of [separate, rated, trail, overseas, unknown]) assert(group.primary.includes(row), row.slug)
	assert.deepEqual(new Set(group.primary.concat(group.more)), new Set(input))
	assert.equal(groupNearbyNames([a, otherSource], 'results').more.length, 0)
	assert.equal(groupNearbyNames([a, otherSource]).more.length, 1)
	assert.deepEqual(groupNearbyNames([nearby, a], 'results').siblings.get(nearby.slug), [a])
})
