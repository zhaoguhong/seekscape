import assert from 'node:assert/strict'
import test from 'node:test'
import { emptySavedPlans, MAX_COLLECTIONS, removeCollection, validateSavedPlans, type SavedPlans } from './saved-plans.ts'
import { restoreCollection, snapshotCollection } from './saved-collections.ts'

const initial: SavedPlans = {
  version: 1,
  collections: [{ id: 'weekend', name: 'Weekend' }, { id: 'summer', name: 'Summer' }],
  places: { mountain: { note: 'Early start', collectionIds: ['weekend', 'summer'] }, lake: { note: '', collectionIds: ['summer'] } },
}

test('undo restores only removed memberships and keeps later notes, lists and members', () => {
  const removed = snapshotCollection(initial, 'weekend')!
  const current = removeCollection(initial, 'weekend')
  current.collections.push({ id: 'winter', name: 'Winter' })
  current.places.mountain = { note: 'Updated plan', collectionIds: ['winter'] }
  current.places.river = { note: 'New place', collectionIds: ['summer'] }
  const restored = restoreCollection(current, removed)!
  assert.deepEqual(restored.plans.places.mountain, { note: 'Updated plan', collectionIds: ['winter', 'weekend'] })
  assert.deepEqual(restored.plans.places.river, current.places.river)
  assert.deepEqual(restored.plans.places.lake, current.places.lake)
  assert.equal(restored.plans.collections[0].id, 'weekend')
  assert.deepEqual(validateSavedPlans(restored.plans), restored.plans)
  assert.equal(current.places.mountain.collectionIds.includes('weekend'), false)
})

test('undo reuses a list recreated with the same normalized name', () => {
  const removed = snapshotCollection(initial, 'weekend')!
  const current = removeCollection(initial, 'weekend')
  current.collections.push({ id: 'new-weekend', name: 'ＷＥＥＫＥＮＤ' })
  const restored = restoreCollection(current, removed)!
  assert.equal(restored.collectionId, 'new-weekend')
  assert.equal(restored.plans.collections.length, 2)
  assert.deepEqual(restored.plans.places.mountain.collectionIds, ['summer', 'new-weekend'])
})

test('undo avoids overwriting an unrelated list imported with the removed id', () => {
  const removed = snapshotCollection(initial, 'weekend')!
  const current = removeCollection(initial, 'weekend')
  current.collections.push({ id: 'weekend', name: 'Imported list' })
  const restored = restoreCollection(current, removed)!
  assert.equal(restored.collectionId, 'weekend-restored-1')
  assert.equal(restored.plans.collections.find(collection => collection.id === 'weekend')?.name, 'Imported list')
  assert.deepEqual(validateSavedPlans(restored.plans), restored.plans)
})

test('undo keeps the collection limit and missing deletion targets are harmless', () => {
  const current = emptySavedPlans()
  current.collections = Array.from({ length: MAX_COLLECTIONS }, (_, index) => ({ id: `list-${index}`, name: `List ${index}` }))
  assert.equal(restoreCollection(current, snapshotCollection(initial, 'weekend')!), null)
  assert.equal(snapshotCollection(current, 'missing'), null)
})
