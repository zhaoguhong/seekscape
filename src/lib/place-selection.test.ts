import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { addSelection, separationLabel, widestSeparation } from './place-selection.ts'
import { collectionMembers, emptySavedPlans, MAX_COLLECTIONS, type SavedPlans } from './saved-plans.ts'
import type { ThemeAtlas } from './themes.ts'
import { themeChoices } from './theme-choices.ts'

const atlas: ThemeAtlas = JSON.parse(
	readFileSync(new URL('../../public/data/theme-atlas.json', import.meta.url), 'utf8'),
)
const gardens = atlas.themes.find((theme) => theme.id === 'suzhou-gardens')!.members.map((id) => atlas.places[id])
const nearby = themeChoices['suzhou-gardens'].choices[0].ids

test('widest separation covers all pairs, not just adjacent members, and handles missing positions', () => {
	const span = widestSeparation(gardens)!
	assert.equal(separationLabel(span.km, 'zh'), '21.4 公里')
	assert.equal(separationLabel(span.km, 'en'), '21.4 km')
	assert.deepEqual([span.from.name_zh, span.to.name_zh], ['留园', '退思园'])
	assert.equal(widestSeparation(gardens.toReversed())?.km, span.km)
	assert.equal(widestSeparation([]), undefined)
	assert.equal(widestSeparation([gardens[0]]), undefined)
	assert.equal(widestSeparation([...gardens, { ...gardens[1], coordinate_status: 'unverified' }]), undefined)
	assert.equal(separationLabel(0.52, 'en'), '520 m')
	assert.equal(separationLabel(widestSeparation(nearby.map((id) => atlas.places[id]))!.km, 'zh'), '1.3 公里')
})

test('a new selection preserves order and cannot accidentally merge into a namesake or removed list', () => {
	const favorites = new Set(['west-lake'])
	const selected = addSelection(emptySavedPlans(), favorites, [...nearby, nearby[0]], '', ' Gardens ')!
	assert.deepEqual(favorites, new Set(['west-lake']))
	assert.deepEqual(selected.plans.collections, [{ id: selected.id, name: 'Gardens', order: nearby }])
	assert.equal(addSelection(selected.plans, favorites, nearby, '', 'ＧＡＲＤＥＮＳ'), undefined)
	assert.equal(addSelection(selected.plans, favorites, nearby, 'gone', 'Gardens'), undefined)
	assert.equal(addSelection(selected.plans, favorites, [], selected.id, ''), undefined)
	assert.equal(addSelection(selected.plans, favorites, nearby, '', '   '), undefined)
	assert.equal(addSelection(selected.plans, favorites, nearby, '', 'a'.repeat(81)), undefined)
	const full = {
		...emptySavedPlans(),
		collections: Array.from({ length: MAX_COLLECTIONS }, (_, i) => ({ id: String(i), name: String(i) })),
	}
	assert.equal(addSelection(full, favorites, nearby, '', 'New'), undefined)
	assert.ok(addSelection(full, favorites, nearby, '1', ''))
})

test('adding new stops preserves implicit order, notes, hidden members, visits and unrelated lists', () => {
	const plans: SavedPlans = {
		version: 1,
		visited: ['a'],
		collections: [
			{ id: 'one', name: 'A', order: ['b', 'hidden'] },
			{ id: 'two', name: 'B' },
		],
		places: {
			a: { note: '', collectionIds: ['one'] },
			b: { note: '', collectionIds: ['one'] },
			hidden: { note: 'Keep', collectionIds: ['one'] },
			c: { note: 'Private', collectionIds: ['two'] },
		},
	}
	const favorites = new Set(['c', 'a', 'b'])
	const next = addSelection(plans, favorites, ['c', 'b', 'd'], 'one', '')!.plans
	assert.deepEqual(collectionMembers(next, new Set([...favorites, 'd']), 'one'), ['b', 'a', 'c', 'd'])
	assert.deepEqual(next.collections[0].order, ['b', 'hidden', 'a', 'c', 'd'])
	assert.deepEqual(next.places.c, { note: 'Private', collectionIds: ['two', 'one'] })
	assert.deepEqual(next.visited, ['a'])
	assert.deepEqual(plans.places.c.collectionIds, ['two'])
})
