import assert from 'node:assert/strict'
import test from 'node:test'
import { cityCoverage, countTravelPlaces, type TravelCounts } from './city-coverage.ts'
import type { CityFile, LocalDirectory } from './local-catalog.ts'
import type { ScenicArea } from './place-types.ts'

test('published counts include a place once per applicable filter and exclude aliases and details', () => {
	const place: ScenicArea = {
		name_zh: '山间花园',
		name_en: 'Garden',
		slug: 'hill',
		pinyin: '',
		province_zh: '浙江省',
		province_en: 'Zhejiang',
		city_zh: '杭州市',
		city_en: 'Hangzhou',
		latitude: 30.26,
		longitude: 120.1,
		grade: '4A',
		categories: ['park', 'park', 'mountain'],
		scope: 'site',
		subtype: 'garden',
		profile_url: '',
		guide_url: '',
		coordinate_source: 'openstreetmap',
	}
	assert.deepEqual(
		countTravelPlaces([
			place,
			{ ...place, slug: 'alias', duplicate_of: place.slug },
			{ ...place, slug: 'detail', grade: null, subtype: 'peak' },
			{ ...place, slug: 'garden', grade: null, categories: ['park'], source_id: 'openstreetmap' },
		]),
		{ park: 2, mountain: 1, garden: 2, '4A': 1 },
	)
})

const city = (city: string, travel?: TravelCounts): CityFile => ({
	city,
	en: '',
	travel,
	bounds: [119, 29, 120, 31],
	count: 100,
	file: city,
})
const directory: LocalDirectory = {
	metadata: { count: 400, snapshot: null, retrievedAt: '' },
	spatial: [],
	regions: {
		zhejiang: [city('杭州市', { park: 10, '5A': 3, garden: 2 }), city('绍兴市', { park: 7 })],
		fujian: [city('厦门市', { park: 4, coast: 3 })],
		beijing: [city('北京市', { park: 9 })],
	},
}

test('the picker sums province totals, keeps municipalities and offers one matching city per region', () => {
	const coverage = cityCoverage(directory, 'park')!
	assert.deepEqual(
		coverage.featured.map((p) => [p.region, p.city, coverage.count(p)]),
		[
			['zhejiang', '杭州市', 10],
			['beijing', '', 9],
			['fujian', '厦门市', 4],
		],
	)
	const province = { region: 'zhejiang', city: '', en: 'Zhejiang' }
	assert.equal(coverage.count(province), 17)
	assert.equal(coverage.count({ ...province, city: '杭州市', district: '西湖区' }), undefined)
	assert.equal(cityCoverage(directory, undefined, 'coast')?.count(province), 0)
	assert.equal(cityCoverage(directory, undefined, undefined, '5A')?.count(province), 3)
})

test('unknown totals are omitted for combined filters, unsupported grades and old directories', () => {
	assert.equal(cityCoverage(directory), undefined)
	assert.equal(cityCoverage(directory, 'park', 'garden'), undefined)
	assert.equal(cityCoverage(directory, 'park', undefined, '5A'), undefined)
	assert.equal(cityCoverage(directory, undefined, undefined, 'rated'), undefined)
	assert.equal(cityCoverage({ ...directory, regions: { zhejiang: [city('杭州市')] } }, 'park'), undefined)
})
