import { MAX_COLLECTIONS, type SavedCollection, type SavedPlans } from './saved-plans.ts'

export interface RemovedCollection {
  collection: SavedCollection
  index: number
  members: string[]
}

export function snapshotCollection(plans: SavedPlans, id: string): RemovedCollection | null {
  const index = plans.collections.findIndex(collection => collection.id === id)
  if (index < 0) return null
  return { collection: { ...plans.collections[index] }, index, members: Object.keys(plans.places).filter(slug => plans.places[slug].collectionIds.includes(id)) }
}

// Merge only the removed membership into the current plans. Restoring an entire
// old snapshot would discard notes and list edits made while Undo was visible.
export function restoreCollection(current: SavedPlans, removed: RemovedCollection): { plans: SavedPlans; collectionId: string } | null {
  const normalized = (name: string) => name.normalize('NFKC').trim().toLocaleLowerCase()
  const sameCollection = current.collections.find(collection => collection.id === removed.collection.id && collection.name === removed.collection.name)
    ?? current.collections.find(collection => normalized(collection.name) === normalized(removed.collection.name))
  let collectionId = sameCollection?.id ?? removed.collection.id
  const collections = [...current.collections]
  if (!sameCollection) {
    if (collections.length >= MAX_COLLECTIONS) return null
    let suffix = 1
    while (collections.some(collection => collection.id === collectionId)) collectionId = `${removed.collection.id.slice(0, 270)}-restored-${suffix++}`
    collections.splice(Math.min(removed.index, collections.length), 0, { ...removed.collection, id: collectionId })
  }
  const places = { ...current.places }
  for (const slug of removed.members) {
    const place = places[slug]
    places[slug] = { note: place?.note ?? '', collectionIds: [...new Set([...(place?.collectionIds ?? []), collectionId])] }
  }
  return { plans: { ...current, collections, places }, collectionId }
}
