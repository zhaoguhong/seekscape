import { collectionMembers, collectionNameKey, MAX_COLLECTIONS, savedPlace, type SavedCollection, type SavedPlans } from './saved-plans.ts'

export function newCollectionId() {
  return 'list-' + (globalThis.crypto?.randomUUID?.() ?? Date.now().toString(36) + '-' + Math.random().toString(36).slice(2))
}

export function hasCollectionName(plans: SavedPlans, name: string, exceptId?: string) {
  return plans.collections.some(item => item.id !== exceptId && collectionNameKey(item.name) === collectionNameKey(name))
}

// Preserve the 80 UTF-16 unit limit without cutting a surrogate pair.
export function availableCollectionName(plans: SavedPlans, name: string): string {
  const used = new Set(plans.collections.map(item => collectionNameKey(item.name)))
  let candidate = name.trim()
  for (let n = 2; used.has(collectionNameKey(candidate)); n++) {
    const suffix = ' (' + n + ')'
    const prefix = name.trim().slice(0, 80 - suffix.length).replace(/[\uD800-\uDBFF]$/, '').trimEnd()
    candidate = prefix + suffix
  }
  return candidate
}

// Temporarily unfavorited stops may still have notes and a place in the
// stored order. Only replace the slots belonging to the visible membership.
export function reorderCollection(plans: SavedPlans, id: string, members: string[]): SavedPlans {
  const active = new Set(members)
  return { ...plans, collections: plans.collections.map(collection => {
    if (collection.id !== id) return collection
    let index = 0
    const retained = (collection.order ?? []).map(slug => active.has(slug) ? members[index++] : slug)
    return { ...collection, order: [...retained, ...members.slice(index)] }
  }) }
}

// Only apply explicit edits to current favorites. Preserve notes, visits,
// other lists and the relative order of stops that stayed on this list.
export function editCollectionMembers(plans: SavedPlans, favorites: Set<string>, id: string, edits: ReadonlyMap<string, boolean>) {
  const collection = plans.collections.find(item => item.id === id)
  if (!collection || !edits.size) return plans
  const places = { ...plans.places }
  const order = new Set([...(collection.order ?? []), ...collectionMembers(plans, favorites, id)])
  let changed = false
  for (const [slug, include] of edits) {
    if (!favorites.has(slug)) continue
    const member = savedPlace(plans, slug)
    const ids = member?.collectionIds ?? []
    if (ids.includes(id) === include) continue
    changed = true
    order.delete(slug)
    if (include) order.add(slug)
    places[slug] = { note: member?.note ?? '', collectionIds: include ? [...ids, id] : ids.filter(value => value !== id) }
  }
  if (!changed) return plans
  const collections = plans.collections.map(item => item.id === id ? { ...item, order: [...order] } : item)
  return { ...plans, collections, places }
}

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
  const sameCollection = current.collections.find(collection => collection.id === removed.collection.id && collection.name === removed.collection.name)
    ?? current.collections.find(collection => collectionNameKey(collection.name) === collectionNameKey(removed.collection.name))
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
