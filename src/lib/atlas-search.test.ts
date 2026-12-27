import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { createThemeAssets } from '../../scripts/lib/startup-assets.ts'
import { placeRegion, REGIONS, shortProvince } from './regions.ts'
import {
	interestCategory,
	matchingRegion,
	rankPlaceSuggestions,
	regionPrefix,
	regionPreview,
	searchIntent,
} from './home-search.ts'
import { searchCard } from './local-catalog.ts'
import { searchThemes, type ThemeAtlas, type ThemeText } from './themes.ts'

const assets = await createThemeAssets(fileURLToPath(new URL('../../public/data/', import.meta.url)))
const atlas: ThemeAtlas = JSON.parse(assets.get('theme-directory.json')!.source)
const text: ThemeText = JSON.parse(assets.get('theme-text.json')!.source)

test('every published Chinese and English title stays first after interpreting search intent', () => {
	for (const theme of atlas.themes)
		for (const name of Object.values(theme.name)) {
			const { term, topic } = searchIntent(name, '')
			const [first] = searchThemes(atlas, term, '', '', topic, text)
			assert.equal(first?.kind, 'title', name)
			assert.equal(first.theme.id, theme.id, name)
		}
})

test('activities narrow a city search without consuming a museum name or changing an explicit filter', () => {
	for (const query of ['博物馆', '看展', 'Museums']) {
		assert.deepEqual(searchIntent(query, ''), { term: '', topic: 'museum' }, query)
	}
	for (const [query, term, topic] of [
		['杭州 看展', '杭州', 'museum'],
		['杭州逛博物馆', '杭州', 'museum'],
		['Hangzhou museums', 'Hangzhou', 'museum'],
		['Museums in Hangzhou', 'Hangzhou', 'museum'],
		['gardens in Suzhou', 'Suzhou', 'garden'],
		['hiking in Hangzhou', 'Hangzhou', 'hiking'],
	])
		assert.deepEqual(searchIntent(query, ''), { term, topic }, query)
	assert.deepEqual(searchIntent('杭州', 'museum'), searchIntent('杭州看展', ''))
	for (const term of ['杭州博物馆', 'Hangzhou Museum']) {
		assert.deepEqual(searchIntent(term, ''), { term, topic: '' })
	}
	assert.deepEqual(searchIntent('杭州看展', 'hiking'), { term: '杭州看展', topic: 'hiking' })
})

test('museum filters apply to both exact name previews and the full city results', () => {
	const city = { region: 'zhejiang', city: '杭州市' }
	const lake = atlas.places['west-lake']
	const museum = atlas.places['wd-q1514687']
	const results = (term: string, loading: boolean) => {
		const places = [lake, museum]
		const cards = places.filter((p) => p.name_zh === term).map((p) => searchCard(p))
		return rankPlaceSuggestions(
			term,
			places,
			cards,
			'',
			city,
			'travel',
			undefined,
			loading,
			interestCategory.museum,
		).map((p) => p.slug)
	}
	assert.deepEqual(results(lake.name_zh, true), [])
	assert.deepEqual(results(museum.name_zh, true), [museum.slug])
	assert.deepEqual(results('杭州', false), [museum.slug])
})

test('member names and text hits retain the individual destination IDs in theme order', () => {
	const brokenBridge = 'osm-n1468743794'
	const [member] = searchThemes(atlas, '断桥残雪', '', '', '', text)
	assert.equal(member.kind, 'member')
	assert.deepEqual(member.members, [brokenBridge])
	for (const term of ['白堤', 'Bai Causeway']) {
		const hit = searchThemes(atlas, term, '', '', '', text).find((h) => h.theme.id === 'west-lake-ten')
		assert.equal(hit?.kind, 'text')
		assert.deepEqual(hit.members, ['osm-n1468743804', brokenBridge])
	}
})

test('a city and a detail in the description must match the same garden', () => {
	const matches = (term: string) => searchThemes(atlas, term, '', '', 'garden', text).flatMap((h) => h.members)
	const nanjing = 'osm-w91997298'
	assert.ok(matches('假山').includes(nanjing))
	for (const term of ['苏州 假山', '蘇州假山', 'Suzhou rockery']) {
		const ids = matches(term)
		assert.ok(ids.includes('osm-w44679451'), term)
		assert.ok(!ids.includes(nanjing), term)
		assert.ok(
			ids.every((id) => atlas.places[id].city_zh === '苏州市'),
			term,
		)
	}
})

test('all regional shortcuts show only their own theme members with existing aliases and optional category', () => {
	for (const region of REGIONS) {
		for (const term of [region.name_zh, shortProvince(region.name_zh), region.name_en, ...region.aliases]) {
			assert.equal(matchingRegion(term, '', '')?.id, region.id, term)
		}
		const members = new Set(searchThemes(atlas, '', region.id, '').flatMap((hit) => hit.theme.members))
		const { areas, sameName } = regionPreview(atlas, members, region)
		assert.ok(areas.length > 0 && areas.length <= 5, region.id)
		assert.ok(areas.every((p) => placeRegion(p)?.id === region.id))
		if (region.id === 'jilin') assert.equal(sameName?.city_zh, '吉林市')
	}
	const hongKong = matchingRegion('香港', '', '')!
	const trails = new Set(searchThemes(atlas, '', hongKong.id, '', 'hiking').flatMap((hit) => hit.theme.members))
	const preview = regionPreview(atlas, trails, hongKong, 'hiking')
	assert.ok(preview.areas.length > 0 && preview.areas.every((p) => p.categories?.includes('hiking')))
	assert.deepEqual(searchIntent('香港 遠足', ''), { term: '香港', topic: 'hiking' })
	assert.equal(matchingRegion('香港', 'guangdong', ''), undefined)
	assert.equal(matchingRegion('澳门', '', 'world'), undefined)
	assert.equal(matchingRegion('浙江省博物馆', '', ''), undefined)
})

test('joined province and venue names narrow the fuzzy search without stripping the name', () => {
	for (const [query, region] of [
		['台湾博物馆', 'taiwan'],
		['臺灣博物館', 'taiwan'],
		['澳门大炮台', 'macao'],
		['Hainan Library', 'hainan'],
		['Hong Kong Trail', 'hong-kong'],
		['甘肃省博物馆', 'gansu'],
	]) {
		assert.equal(regionPrefix(query), region)
		assert.equal(searchIntent(query, '').term, query)
	}
	assert.equal(regionPrefix('河北区'), undefined)
	assert.equal(regionPrefix('杭州西湖'), undefined)
})
