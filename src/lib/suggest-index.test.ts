import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { rankPlaceSuggestions } from './home-search.ts'
import { searchCard, type ExactNames } from './local-catalog.ts'
import { hasVerifiedPosition, normalizeSearch, type ScenicArea } from './scenic.ts'
import { suggestionFile, suggestionNames, suggestionShard, suggestPlaces } from './suggest-index.ts'

const read = (file: string) =>
	JSON.parse(readFileSync(new URL('../../public/data/' + file + '.json', import.meta.url), 'utf8'))
const sites: ScenicArea[] = [...read('scenic-areas'), ...read('open-places'), ...read('theme-atlas').preview]
const palace = sites.find((area) => area.slug === 'forbidden-city-palace-museum')!
const bridge = sites.find((area) => area.slug === 'osm-n1468743794')!
const ids = (rows: ScenicArea[]) => rows.map((row) => row.slug)

function index(places: ScenicArea[]) {
	const files = new Map<number, ExactNames>()
	for (const place of places)
		for (const key of suggestionNames(place)) {
			const shard = suggestionShard(key)!
			const names: ExactNames = files.get(shard) ?? Object.create(null)
			;(names[key] ??= []).push(searchCard(place))
			files.set(shard, names)
		}
	return (term: string) => files.get(suggestionShard(normalizeSearch(term))!) ?? {}
}

const lookup = index(sites)
test('a literal prefix after the recorded city can compete with a weaker name beginning with the same characters', () => {
	const local = {
		...palace,
		city_zh: '杭州市',
		province_zh: '浙江省',
		has_guide: true,
		aliases: [],
		grade: null,
		pinyin: '',
		name_en: '',
		description_zh: '',
	}
	const venue = { ...local, name_zh: '杭州市桂花文化园', slug: 'park', importance: 65 }
	const minor = { ...local, name_zh: '桂花文化长廊', slug: 'walk', importance: 5 }
	const remote = { ...local, name_zh: '异地桂花文化园', slug: 'other', importance: 80 }
	const places = [minor, venue, remote]
	const result = suggestPlaces(index(places)('桂花文化'), '桂花文化')
	assert.deepEqual(ids(result.areas), ['park', 'walk'])
	assert.equal(result.approximate, false)
	assert.ok(!Object.hasOwn(result.areas[0], 'aliases'))
})

test('a partial title, literal phrase or pinyin uses the same small file as typing continues', () => {
	for (const term of ['', '故', '𠀀', 'xi', 'for']) assert.equal(suggestionShard(term), undefined)
	for (const [term, site] of [
		['故宫博', palace],
		['故宮博物', palace],
		['Forbid', palace],
		['gu gong bo', palace],
		['断桥残', bridge],
		['斷橋殘', bridge],
		['duan qiao c', bridge],
		['Broken Bri', bridge],
	] as const) {
		const shard = suggestionShard(normalizeSearch(term))!
		assert.match(suggestionFile(shard), /^local\/v2\/suggest-\d+\.json$/)
		assert.equal(shard, suggestionShard(normalizeSearch(term + 'x')))
		const result = suggestPlaces(lookup(term), term)
		assert.equal(result.approximate, false, term)
		assert.ok(ids(result.areas).includes(site.slug), term)
		assert.ok(
			result.areas.every((area) => !Object.hasOwn(area, 'aliases')),
			'Matching keys must not become published aliases',
		)
		// Compare contiguous names, excluding unrelated matches for separate
		// syllables such as “gu”, “gong” and “bo” in different fields.
		assert.deepEqual(ids(result.areas), ids(rankPlaceSuggestions(normalizeSearch(term), sites, [], '')), term)
	}
})

test('only one typo after a stable prefix can suggest similar names, never alongside a direct hit', () => {
	for (const [term, site] of [
		['故宫博院', palace],
		['故宫博物员', palace],
		['断桥雪', bridge],
		['断桥残雪雪', bridge],
		['duanqiaocanxie', bridge],
	] as const) {
		const result = suggestPlaces(lookup(term), term)
		assert.ok(result.approximate, term)
		assert.equal(result.areas[0]?.slug, site.slug, term)
	}
	for (const term of ['故宫人', '故宫某地', '断桥别字', '断轿残雪', 'palace musuem']) {
		assert.deepEqual(suggestPlaces(lookup(term), term), { areas: [], approximate: false }, term)
	}
	const direct = { ...bridge, slug: 'direct', name_zh: '断桥雪景' }
	const result = suggestPlaces(index([bridge, direct])('断桥雪'), '断桥雪')
	assert.deepEqual(ids(result.areas), ['direct'])
	assert.equal(result.approximate, false)
})

test('filter and deduplicate before the five-result limit, without changing location status or ratings', () => {
	const pending = { ...bridge, coordinate_status: 'unverified' as const, aliases: ['断桥残雪景', '斷橋殘雪'] }
	const others = Array.from({ length: 6 }, (_, i) => ({ ...bridge, slug: 'other-' + i, name_zh: '断桥残雪' + i }))
	const duplicate = { ...bridge, slug: 'duplicate', duplicate_of: bridge.slug }
	const ordinary = { ...bridge, slug: 'ordinary', source_id: 'geonames', subtype: undefined, has_guide: false }
	const places = [duplicate, ordinary, pending, ...others]
	const names = index(places)('断桥残')
	const result = suggestPlaces(names, '断桥残')
	assert.equal(result.areas.length, 5)
	assert.deepEqual(ids(result.areas), ids(rankPlaceSuggestions('断桥残', places, [], '')))
	assert.equal(hasVerifiedPosition(result.areas.find((area) => area.slug === bridge.slug)!), false)
	assert.equal(suggestPlaces(names, '断桥残', undefined, 'rated').areas.length, 0)
	assert.equal(suggestPlaces(names, '断桥残', 'museum').areas.length, 0)
	assert.deepEqual(ids(suggestPlaces(lookup('故宫博'), '故宫博', undefined, '5A').areas), [palace.slug])
})
