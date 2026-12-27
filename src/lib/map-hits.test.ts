import assert from 'node:assert/strict'
import { test } from 'node:test'
import { overlapPlaces, resolveMapHit } from './map-hits.ts'
import type { ScenicArea } from './place-types.ts'

const hit = (id: string, slug?: string, count?: number) => ({ layer: { id }, properties: { slug, count } })
const selected = hit('selected-point', 'lake')
const named = hit('named-points', 'lake', 1)
const label = hit('named-labels', 'park', 1)
const park = hit('named-points', 'park', 1)
const exact = () => assert.fail('Do not expand a direct hit')

test('a marker wins over adjacent text, but a direct label alone opens the labelled place', () => {
	assert.deepEqual(resolveMapHit([label, named], exact), { kind: 'places', slugs: ['lake'] })
	assert.deepEqual(resolveMapHit([label], exact), { kind: 'places', slugs: ['park'] })
})

test('overlap choices deduplicate tiles and selected layers by slug, including unclustered number markers', () => {
	assert.deepEqual(resolveMapHit([selected, named, named, park, park], exact), {
		kind: 'places',
		slugs: ['lake', 'park'],
	})
	const numeric = [selected, hit('scenic-points', 'lake'), hit('scenic-points', 'garden')]
	assert.deepEqual(resolveMapHit(numeric, exact), { kind: 'places', slugs: ['lake', 'garden'] })
	assert.deepEqual(resolveMapHit([selected, named], exact), { kind: 'places', slugs: ['lake'] })
})

test('clusters and name groups still expand and never masquerade as individual places', () => {
	for (const group of [hit('clusters'), hit('named-labels', 'hill', 2), hit('named-points', 'hill', 4)]) {
		assert.deepEqual(resolveMapHit([group], exact), { kind: 'group', feature: group })
		assert.deepEqual(resolveMapHit([named, group, park], exact), { kind: 'places', slugs: ['lake', 'park'] })
	}
})

test('a near miss keeps tied markers but excludes more distant neighbours', () => {
	const nearest = { feature: named, distance: 8 }
	const close = { feature: park, distance: 9 }
	const far = { feature: hit('named-points', 'hill'), distance: 16 }
	assert.deepEqual(
		resolveMapHit([], () => [far, close, nearest]),
		{ kind: 'places', slugs: ['lake', 'park'] },
	)
	assert.deepEqual(
		resolveMapHit([], () => [far, nearest]),
		{ kind: 'places', slugs: ['lake'] },
	)
	assert.equal(
		resolveMapHit([], () => []),
		undefined,
	)
})

test('choices keep the selected place outside filtered results and omit stale or unverified points', () => {
	const area = (slug: string) => ({ slug, latitude: 30, longitude: 120 }) as ScenicArea
	const lake = area('lake')
	const park = area('park')
	const areas = [area('unrelated'), { ...area('hill'), coordinate_status: 'unverified' as const }, park]
	assert.deepEqual(overlapPlaces(['lake', 'missing', 'park', 'hill'], areas, lake), [lake, park])
})
