import assert from 'node:assert/strict'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { guideResults } from '../../scripts/lib/guide-results.ts'
import { lookupShard, lookupShardCount, type ExactNames } from './local-catalog.ts'
import { normalizeSearch } from './search-normalize.ts'
import { createThemeAssets } from '../../scripts/lib/startup-assets.ts'
import { searchIntent } from './home-search.ts'
import { withThemeChoices } from './theme-choice-search.ts'
import { themeChoices } from './theme-choices.ts'
import { searchThemes, type ThemeAtlas, type ThemeText } from './themes.ts'

const assets = await createThemeAssets(fileURLToPath(new URL('../../public/data/', import.meta.url)))
const atlas: ThemeAtlas = JSON.parse(assets.get('theme-directory.json')!.source)
const notes: ThemeText = JSON.parse(assets.get('theme-text.json')!.source)
const index = withThemeChoices(notes)

function search(query: string, region = '') {
	const { term, topic } = searchIntent(query, '')
	return searchThemes(atlas, term, region, '', topic, index)
}

function names(query: string, region = '') {
	return search(query, region)[0]?.members.map((id) => atlas.places[id].name_zh)
}

test('each bilingual planner label finds just its selected places in the published order', () => {
	for (const [id, guide] of Object.entries(themeChoices)) {
		for (const choice of guide.choices)
			for (const query of Object.values(choice.name)) {
				const [hit] = search(query)
				assert.equal(hit.theme.id, id, query)
				assert.equal(hit.kind, 'text', query)
				assert.deepEqual(hit.guide, choice.name, query)
				assert.deepEqual(hit.members, choice.ids, query)
			}
	}
})

test('the compact Explore index agrees with theme selections, including qualified subsets', () => {
	const exact: ExactNames[] = Array.from({ length: lookupShardCount }, () => ({}))
	exact[lookupShard('石桥')].石桥 = []
	const { results, queries } = guideResults(atlas, exact)
	const find = (query: string) => {
		const index = queries[normalizeSearch(query)]
		return Array.isArray(index) ? undefined : results[index]
	}
	assert.equal(find('西湖十景')?.ids.length, 10)
	assert.equal(find('Ten Scenes of West Lake')?.theme, 'west-lake-ten')
	assert.equal(find('中国十大古镇'), undefined)
	assert.deepEqual(
		[queries.中国十大古镇].flat().map((i) => results[i].theme),
		['water-towns', 'china-towns', 'zhejiang-towns'],
	)
	assert.equal(find('石桥'), undefined)
	assert.equal(find('泉州洛阳桥'), undefined)
	for (const q of [
		'泉州看石桥',
		'山西唐殿',
		'西安看唐塔',
		'苏州看水景',
		'Pond views in Suzhou',
		'西湖赏荷',
		'Lotus at West Lake',
		...Object.values(themeChoices).flatMap((g) => g.choices.flatMap((c) => Object.values(c.name))),
	]) {
		const hit = search(q)[0]
		assert.equal(find(q)?.theme, hit.theme.id, q)
		assert.deepEqual(find(q)?.ids, hit.members, q)
		assert.deepEqual(find(q)?.label, hit.guide, q)
	}
})

test('a city or landmark can qualify a guide in either language', () => {
	for (const term of ['蘇州看假山', '苏州园林 假山', 'Rockeries in Suzhou']) {
		assert.deepEqual(names(term), ['环秀山庄', '狮子林', '耦园'], term)
	}
	assert.deepEqual(names('苏州看水景'), ['拙政园', '网师园', '艺圃', '退思园'])
	assert.deepEqual(names('Suzhou pond views'), names('苏州看水景'))
	assert.deepEqual(names('苏州相邻三园'), ['拙政园', '狮子林', '耦园'])
	assert.deepEqual(names('泉州看石桥'), ['洛阳桥', '安平桥'])
	assert.deepEqual(names('山西唐殿'), ['南禅寺', '佛光寺'])
	assert.deepEqual(names('西安看唐塔'), ['大雁塔', '小雁塔'])
})

test('a combined label does not attribute one scene’s features to its neighbour', () => {
	for (const term of ['西湖赏荷', '杭州西湖看荷花', 'Lotus at West Lake']) {
		assert.deepEqual(names(term), ['曲院风荷'], term)
	}
	assert.deepEqual(names('西湖观鱼'), ['花港观鱼'])
	assert.deepEqual(names('西湖赏荷观鱼'), ['曲院风荷', '花港观鱼'])
	assert.deepEqual(search('杭州看假山'), [])
	assert.deepEqual(search('西湖赏荷门票'), [])
	assert.deepEqual(names('江南小桥与河埠', 'jiangsu'), ['周庄', '甪直'])
	assert.deepEqual(names('江南小桥与河埠', 'zhejiang'), ['西塘'])
	assert.deepEqual(searchThemes(atlas, '苏州看假山', '', '', 'museum', index), [])
})

test('indexing keeps the original prose and exact names intact', () => {
	for (const [id, row] of Object.entries(notes)) {
		assert.equal(row.length, 2)
		assert.deepEqual(index[id].slice(0, 2), row)
	}
	assert.equal(search('西湖十景')[0].kind, 'title')
	assert.equal(search('曲院风荷')[0].kind, 'member')
	assert.deepEqual(names('白堤'), ['平湖秋月', '断桥残雪'])
	assert.deepEqual(search('[object Object]'), [])
})
