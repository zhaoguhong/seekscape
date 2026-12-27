import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { readCatalogInputs } from '../../scripts/lib/startup-assets.ts'
import { isTravelPlace } from './discovery.ts'
import { packPlaces, unpackPlaces } from './local-catalog.ts'
import { nearbyLine, regionalOutings } from './nearby-discovery.ts'
import { type ScenicArea, getCategories } from './scenic.ts'

const ids = (places: ScenicArea[]) => places.map((p) => p.slug)

test('city picks keep their identities across languages, partition order and the national catalog', async () => {
	const { places } = await readCatalogInputs(fileURLToPath(new URL('../../public/data/', import.meta.url)))
	const cities = new Map<string, ScenicArea[]>()
	for (const p of places) {
		if (!p.city_zh || p.country_codes?.length || !isTravelPlace(p)) continue
		const key = p.province_zh + '/' + p.city_zh
		if (!cities.has(key)) cities.set(key, [])
		cities.get(key)!.push(p)
	}
	const picks = new Map<string, ScenicArea[]>()
	for (const [key, rows] of cities) {
		const national = regionalOutings(rows, 'zh').select()
		const local = regionalOutings(unpackPlaces(packPlaces(rows)).reverse(), 'en').select()
		assert.deepEqual(ids(local), ids(national), key)
		assert.ok(national.length <= 8, key)
		assert.equal(new Set(national.map((p) => p.name_zh)).size, national.length, key)
		picks.set(key, national)
	}
	for (const [city, slug] of [
		['广西壮族自治区/桂林市', 'li-river'],
		['广西壮族自治区/桂林市', 'elephant-trunk-hill'],
		['西藏自治区/拉萨市', 'potala-palace'],
		['西藏自治区/拉萨市', 'jokhang'],
		['陕西省/西安市', 'mausoleum-of-qin-shi-huang'],
		['四川省/成都市', 'osm-w941885688'],
		['香港特别行政区/香港岛', 'wd-q17541'],
		['澳门特别行政区/澳门半岛', 'wd-q1551411'],
		['台湾省/台北市', 'wd-q83101'],
		['台湾省/台北市', 'wd-q540668'],
	])
		assert.ok(ids(picks.get(city)!).includes(slug), city + ' ' + slug)
	for (const city of ['湖北省/随州市', '广西壮族自治区/贵港市', '黑龙江省/大庆市']) {
		assert.ok(new Set(picks.get(city)!.map((p) => getCategories(p)[0])).size >= 2, city)
		assert.ok(
			picks.get(city)!.every((p) => !p.name_zh.endsWith('水库')),
			city,
		)
		assert.ok(
			cities.get(city)!.some((p) => p.name_zh.endsWith('水库')),
			city,
		)
	}
	const weihai = picks.get('山东省/威海市')!.filter((p) => p.name_zh === '成山头风景区')
	assert.deepEqual(ids(weihai), ['osm-r11132735'])
	assert.ok(cities.get('山东省/威海市')!.some((p) => p.slug === 'osm-n3353599994' && !p.grade))
})

function place(slug: string, name: string, fields: Partial<ScenicArea> = {}): ScenicArea {
	return {
		slug,
		name_zh: name,
		name_en: slug,
		pinyin: '',
		city_zh: '厦门市',
		province_zh: '福建省',
		province_en: 'Fujian',
		latitude: 24.45,
		longitude: 118.1,
		grade: null,
		profile_url: '',
		guide_url: '',
		coordinate_source: 'openstreetmap',
		source_id: 'openstreetmap',
		subtype: 'museum',
		categories: ['museum'],
		scope: 'site',
		...fields,
	}
}

test('theme text fills a missing localized card without replacing an outing note or place summary', () => {
	const row = place('sample', '博物馆', { description_zh: '地点简介', has_guide: true })
	assert.equal(nearbyLine(row, 'zh', '主题短句'), '地点简介')
	assert.equal(nearbyLine(row, 'en', 'Theme note'), 'Theme note')
	assert.equal(nearbyLine({ ...row, has_guide: false }, 'en', 'Theme note'), 'Theme note')
	const generic = { ...row, description_sources: { zh: { provider: 'Wikidata', url: 'https://www.wikidata.org/' } } }
	assert.equal(nearbyLine(generic, 'zh', '主题短句'), '主题短句')
	assert.equal(nearbyLine(generic, 'zh'), '地点简介')
	const westLake = { ...row, slug: 'west-lake' }
	assert.equal(nearbyLine(westLake, 'zh', '主题短句'), nearbyLine(westLake, 'zh'))
	assert.notEqual(nearbyLine(westLake, 'zh'), row.description_zh)
})

test('filtered cards keep descriptions and distinctive subtypes without repeating the active category', () => {
	const row = place('local', '博物馆', { has_guide: true })
	assert.equal(nearbyLine(row, 'en', undefined, 'museum'), '')
	assert.equal(nearbyLine({ ...row, subtype: undefined }, 'zh', undefined, 'museum'), '')
	assert.match(nearbyLine({ ...row, subtype: 'gallery' }, 'en', undefined, 'museum'), /Gallery/)
	assert.equal(nearbyLine(row, 'zh', '参观介绍', 'museum'), '参观介绍')
	assert.match(nearbyLine(row, 'en'), /Visitor information/)
})

test('a local alias shares one overview slot while a separate branch and a namesake in another city remain', () => {
	const main = place('main', '厦门市博物馆', { aliases: ['旧馆名'], has_guide: true })
	const others = [
		place('alias', '旧馆名'),
		place('short', '厦门博物馆景区'),
		place('branch', '厦门市博物馆西馆'),
		place('elsewhere', '旧馆名', { city_zh: '泉州市' }),
	]
	const result = regionalOutings([main, ...others], 'zh', true).select('museum')
	assert.deepEqual(ids(result).sort(), ['branch', 'elsewhere', 'main'])
})

test('guide evidence, explicit interests and sparse regions can surface monuments and reservoirs', () => {
	const monument = place('a', '纪念碑', {
		subtype: 'heritage',
		scope: 'spot',
		categories: ['culture'],
		has_guide: true,
	})
	const reservoir = place('b', '水库', { subtype: 'lake', scope: 'spot', categories: ['water'], has_guide: true })
	const ordinary = place('museum', '博物馆')
	const examples = [monument, reservoir, { ...monument, name_zh: '石碑', slug: 'c' }]
	const choices = regionalOutings([...examples, ordinary], 'zh')
	assert.deepEqual(ids(choices.select()), ['museum'])
	assert.deepEqual(ids(choices.select('heritage')), ['a'])
	assert.deepEqual(ids(choices.select('walk')), ['b'])
	assert.equal(regionalOutings(examples, 'zh').select().length, 1)
	const documented = { ...monument, official_visitor_url: 'https://example.org/visit' }
	assert.ok(regionalOutings([ordinary, documented], 'en').select().includes(documented))
})
