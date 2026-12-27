import assert from 'node:assert/strict'
import { test } from 'node:test'
import { orderDistances } from './collection-lines.ts'
import { changeOrder, movedOrder } from './order-history.ts'
import type { ScenicArea } from './place-types.ts'

test('moves, undo and redo round-trip over unknown IDs without modifying previous orders', () => {
	const ids = ['a', ...Array.from({ length: 1000 }, (_, i) => 'legacy-' + i), 'b']
	const first = changeOrder(ids, undefined, { from: 0, to: 1001 })!
	const second = changeOrder(first.ids, first, { from: 42, to: 0 })!
	assert.equal(ids[0], 'a')
	assert.equal(first.ids.at(-1), 'a')
	assert.equal(second.ids[0], 'legacy-42')
	const undo = changeOrder(second.ids, second, 'undo')!
	assert.deepEqual(undo.ids, first.ids)
	const original = changeOrder(undo.ids, undo, 'undo')!
	assert.deepEqual(original.ids, ids)
	assert.equal(changeOrder(original.ids, original, 'undo'), undefined)
	const redo = changeOrder([...ids], original, 'redo')!
	const again = changeOrder(redo.ids, redo, 'redo')!
	assert.deepEqual(again.ids, second.ids)
	assert.equal(changeOrder(again.ids, again, 'redo'), undefined)
})

test('a fresh move discards redo, and external changes invalidate position-based history', () => {
	const ids = ['a', 'b', 'c']
	const first = changeOrder(ids, undefined, { from: 0, to: 1 })!
	const undo = changeOrder(first.ids, first, 'undo')!
	const branch = changeOrder(ids, undo, { from: 2, to: 0 })!
	assert.equal(changeOrder(branch.ids, branch, 'redo'), undefined)
	assert.equal(changeOrder(['c', 'b', 'a'], branch, 'undo'), undefined)
	assert.equal(changeOrder([...ids, 'd'], undo, 'redo'), undefined)
	assert.equal(changeOrder(ids, undefined, { from: 2, to: 2 }), undefined)
	assert.equal(changeOrder(ids, undefined, { from: -1, to: 1 }), undefined)
	assert.equal(changeOrder(ids, undefined, { from: 1, to: 3 }), undefined)
})

test('a long editing session retains the last 100 moves', () => {
	let current = changeOrder(['a', 'b'], undefined, { from: 0, to: 1 })!
	for (let i = 0; i < 100; i++) current = changeOrder(current.ids, current, { from: 0, to: 1 })!
	assert.equal(current.steps.length, 100)
	for (let i = 0; i < 100; i++) current = changeOrder(current.ids, current, 'undo')!
	assert.deepEqual(current.ids, ['b', 'a'])
	assert.equal(changeOrder(current.ids, current, 'undo'), undefined)
})

const place = (slug: string, longitude: number): ScenicArea => ({
	slug,
	name_zh: slug,
	name_en: slug,
	pinyin: slug,
	province_zh: '',
	province_en: '',
	city_zh: '',
	latitude: 0,
	longitude,
	coordinate_source: 'wikidata',
	grade: null,
	profile_url: '',
	guide_url: '',
})
const places = new Map<string, ScenicArea>([
	['a', place('a', 0)],
	['b', place('b', 1)],
	['c', place('c', 3)],
	['pending', { ...place('pending', 2), coordinate_status: 'unverified' }],
])

test('a move preview counts only known adjacent segments before and after moving a gap', () => {
	for (const id of ['pending', 'missing']) {
		const ids = ['a', id, 'b', 'c']
		const before = orderDistances(ids, places)
		assert.equal(before.pairs, 1)
		assert.equal(Math.round(before.total), 222)
		assert.equal(before.gap, undefined)
		const after = orderDistances(movedOrder(ids, { from: 1, to: 3 }), places)
		assert.equal(after.pairs, 2)
		assert.equal(Math.round(after.total), 334)
		assert.equal(after.gap?.index, 2)
		assert.deepEqual(ids, ['a', id, 'b', 'c'])
		assert.equal(orderDistances(['a', id, 'b'], places).pairs, 0)
	}
})

test('zero distance still counts as a known segment and date-line crossings use the short distance', () => {
	const sites = new Map(places)
	sites.set('b', place('b', 179))
	sites.set('c', place('c', -179))
	sites.set('d', place('d', -179))
	const result = orderDistances(['b', 'c', 'd'], sites)
	assert.equal(result.pairs, 2)
	assert.equal(Math.round(result.total), 222)
	assert.equal(result.gap?.index, 1)
})
