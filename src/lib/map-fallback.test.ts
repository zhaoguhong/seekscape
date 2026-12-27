import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { ScenicArea } from './place-types.ts'
import { fallbackPlot, fallbackPlaces, pinLabels } from './map-fallback.ts'

function place(slug: string, longitude: number, latitude: number): ScenicArea {
	return {
		slug,
		longitude,
		latitude,
		name_zh: slug,
		name_en: slug,
		grade: null,
		province_en: '',
		province_zh: '',
		pinyin: '',
		city_zh: '',
		coordinate_source: 'wikidata',
		profile_url: '',
		guide_url: '',
	}
}

test('the sketch omits invalid and unverified positions, including a stale preview of the selected place', () => {
	const preview = place('pending', 120, 30)
	const selected: ScenicArea = { ...preview, coordinate_status: 'unverified' }
	const valid = place('valid', 121, 31)
	const result = fallbackPlaces([preview, place('bad', NaN, 120), valid, valid], selected, new Set(['pending']))
	assert.deepEqual(result, { places: [valid], truncated: false })
	assert.deepEqual(fallbackPlaces([selected], undefined, new Set()).places, [])
	assert.deepEqual(fallbackPlot([], 360, 240).pins, [])
	assert.deepEqual(fallbackPlot([valid], 360, 40).pins, [])
})

test('the origin stays in view as a separate reference even when all matches are to the east', () => {
	const places = [place('a', 120.01, 30), place('b', 120.02, 30)]
	const { center, pins } = fallbackPlot(places, 360, 280, { latitude: 30, longitude: 120, label: 'Center' })
	assert.ok(center && center.x >= 22 && center.x < pins[0].x && center.y === pins[0].y)
	assert.deepEqual(
		pins.flatMap((pin) => pin.places),
		places,
	)
})

test('large catalogs retain selection and saved places without creating an unbounded set of markers', () => {
	const many = Array.from({ length: 1000 }, (_, i) => place('p' + i, 120, 30))
	const selected = place('selected', 121, 31)
	const result = fallbackPlaces(many, selected, new Set(['p998', 'p999']))
	assert.equal(result.truncated, true)
	assert.equal(result.places.length, 40)
	assert.deepEqual(result.places.slice(0, 4), [selected, many[998], many[999], many[0]])
	assert.equal(fallbackPlaces(many.slice(0, 40), many[0], new Set()).truncated, false)
})

test('the sketch keeps east to the right across the date line and north at the top', () => {
	const sites = [place('west', 179, 1), place('east', -179, 1), place('north', 179, 4)]
	const [west, east, north] = fallbackPlot(sites, 360, 300).pins
	assert.ok(west.x < east.x)
	assert.equal(east.y, west.y)
	assert.equal(north.x, west.x)
	assert.ok(north.y < west.y)
	assert.ok(east.x - west.x < west.y - north.y)
	const [same] = fallbackPlot([place('a', 180, 30), place('b', -180, 30)], 380, 200).pins
	assert.deepEqual([same.x, same.y, same.places.length], [190, 100, 2])
})

test('dense locations remain selectable in one group and labels fit small plots', () => {
	const sites = [place('a', 120, 30), place('b', 120.001, 30), place('c', 121, 31), place('d', 120.5, 30.5)]
	for (const [w, h] of [
		[98, 65],
		[260, 168],
		[360, 280],
		[800, 540],
	]) {
		const { pins } = fallbackPlot(sites, w, h)
		assert.ok(pins[0].places.includes(sites[1]))
		assert.deepEqual(new Set(pins.flatMap((p) => p.places)), new Set(sites))
		const labels = pinLabels(
			pins,
			pins.map(() => 'Very long name for a local landmark'),
			w,
			h,
		)
		pins.forEach(({ x, y }, i) => {
			assert.ok(x >= 22 && x <= w - 22 && y >= 22 && y <= h - 22)
			assert.ok(pins.slice(i + 1).every((other) => Math.abs(other.x - x) >= 44 || Math.abs(other.y - y) >= 44))
			const label = labels[i],
				left = x + label.left - 22,
				top = y + label.top - 22
			assert.ok(left >= 0 && left + label.width <= w + 1e-6)
			assert.ok(top >= 0 && top + 24 <= h + 1e-6)
		})
	}
})
