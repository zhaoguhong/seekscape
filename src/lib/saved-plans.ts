import { FAVORITES_KEY } from './favorites.ts'

export const SAVED_PLANS_KEY = 'seekscape:plans:v1'
export const MAX_BACKUP_BYTES = 8 * 1024 * 1024
export const MAX_COLLECTIONS = 100
export const MAX_NOTE_LENGTH = 2000
const MAX_PLACES = 200_000

export interface SavedCollection { id: string; name: string; order?: string[] }
export interface SavedPlace { note: string; collectionIds: string[] }
export interface SavedPlans { visited?: string[]; version: 1; collections: SavedCollection[]; places: Record<string, SavedPlace> }
export interface SavedBackup { format: 'seekscape-backup'; version: 1 | 2; exportedAt?: string; favorites: string[]; plans: SavedPlans }

export function emptySavedPlans(): SavedPlans {
  return { version: 1, collections: [], places: {} }
}

function invalid(): never { throw new Error('Invalid Seekscape backup') }
function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}
function validId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 300 && !/[\u0000-\u001f\u007f]/u.test(value) && !['__proto__', 'prototype', 'constructor'].includes(value)
}
function favoritesFrom(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > MAX_PLACES || !value.every(validId)) invalid()
  return [...new Set(value)]
}

export function validateSavedPlans(value: unknown): SavedPlans {
  if (!record(value) || value.version !== 1 || !Array.isArray(value.collections) || value.collections.length > MAX_COLLECTIONS || !record(value.places)) invalid()
  const collections: SavedCollection[] = []
  const ids = new Set<string>()
  for (const item of value.collections) {
    if (!record(item) || !validId(item.id) || ids.has(item.id) || typeof item.name !== 'string' || !item.name.trim() || item.name.length > 80) invalid()
    const order = item.order === undefined ? [] : favoritesFrom(item.order)
    collections.push({ id: item.id, name: item.name.trim(), ...(order.length ? { order } : {}) })
    ids.add(item.id)
  }
  const entries = Object.entries(value.places)
  if (entries.length > MAX_PLACES) invalid()
  const places: Record<string, SavedPlace> = {}
  for (const [slug, item] of entries) {
    if (!validId(slug) || !record(item) || typeof item.note !== 'string' || item.note.length > MAX_NOTE_LENGTH || !Array.isArray(item.collectionIds) || item.collectionIds.length > MAX_COLLECTIONS || !item.collectionIds.every(id => typeof id === 'string' && ids.has(id))) invalid()
    places[slug] = { note: item.note, collectionIds: [...new Set(item.collectionIds as string[])] }
  }
  const visited = value.visited === undefined ? [] : favoritesFrom(value.visited)
  return { version: 1, collections, places, ...(visited.length ? { visited } : {}) }
}

export function readSavedPlans(storage: Pick<Storage, 'getItem'>): SavedPlans {
  try {
    const serialized = storage.getItem(SAVED_PLANS_KEY)
    return serialized ? validateSavedPlans(JSON.parse(serialized)) : emptySavedPlans()
  } catch { return emptySavedPlans() }
}

// The caller keeps the in-memory value and presents persistence errors.
export function saveSavedPlans(storage: Pick<Storage, 'setItem'>, plans: SavedPlans): true {
  storage.setItem(SAVED_PLANS_KEY, JSON.stringify(validateSavedPlans(plans)))
  return true
}

export function isInCollection(plans: SavedPlans, slug: string, collectionId: string): boolean {
  return !collectionId || Boolean(plans.places[slug]?.collectionIds.includes(collectionId))
}

export function collectionMembers(plans: SavedPlans, favorites: Set<string>, collectionId: string): string[] {
  const members = new Set([...favorites].filter(id => isInCollection(plans, id, collectionId)))
  const savedOrder = plans.collections.find(c => c.id === collectionId)?.order ?? []
  const ordered = savedOrder.filter(id => members.delete(id))
  return [...ordered, ...members]
}

export function removeCollection(plans: SavedPlans, collectionId: string): SavedPlans {
  return {
    ...plans,
    collections: plans.collections.filter(collection => collection.id !== collectionId),
    places: Object.fromEntries(Object.entries(plans.places).map(([slug, place]) => [slug, { ...place, collectionIds: place.collectionIds.filter(id => id !== collectionId) }])),
  }
}

export function parseSavedBackup(text: string): SavedBackup {
  if (new TextEncoder().encode(text).length > MAX_BACKUP_BYTES) invalid()
  const value: unknown = JSON.parse(text)
  // The original localStorage value was just an array of stable place IDs.
  if (Array.isArray(value)) return { format: 'seekscape-backup', version: 1, favorites: favoritesFrom(value), plans: emptySavedPlans() }
  if (!record(value) || !(value.version === 1 || (value.version === 2 && value.format === 'seekscape-backup' && record(value.plans) && Array.isArray(value.plans.visited))) || (value.format !== undefined && value.format !== 'seekscape-backup')) invalid()
  return { format: 'seekscape-backup', version: value.version as 1 | 2, favorites: favoritesFrom(value.favorites), plans: value.plans === undefined ? emptySavedPlans() : validateSavedPlans(value.plans) }
}

export function serializeSavedBackup(favorites: Set<string>, plans: SavedPlans): string {
  const backup: SavedBackup = { format: 'seekscape-backup', version: plans.visited?.length ? 2 : 1, exportedAt: new Date().toISOString(), favorites: favoritesFrom([...favorites]), plans: validateSavedPlans(plans) }
  const text = JSON.stringify(backup, null, 2)
  if (new TextEncoder().encode(text).length > MAX_BACKUP_BYTES) invalid()
  return text
}

export function mergeSavedPlans(current: SavedPlans, incoming: SavedPlans): SavedPlans {
  const collections = current.collections.map(collection => ({ ...collection }))
  const idMap = new Map<string, string>()
  const normalizedName = (name: string) => name.normalize('NFKC').trim().toLocaleLowerCase()
  for (const collection of incoming.collections) {
    const sameName = collections.find(existing => normalizedName(existing.name) === normalizedName(collection.name))
    if (sameName) {
      idMap.set(collection.id, sameName.id)
      if (collection.order?.length) sameName.order = [...new Set([...(sameName.order ?? []), ...collection.order])]
      continue
    }
    let id = collection.id
    let suffix = 1
    while (collections.some(existing => existing.id === id)) id = `${collection.id.slice(0, 270)}-imported-${suffix++}`
    collections.push({ ...collection, id })
    idMap.set(collection.id, id)
  }
  const places: Record<string, SavedPlace> = Object.fromEntries(Object.entries(current.places).map(([slug, place]) => [slug, { note: place.note, collectionIds: [...place.collectionIds] }]))
  for (const [slug, place] of Object.entries(incoming.places)) {
    const existing = places[slug]
    places[slug] = {
      note: existing?.note || place.note,
      collectionIds: [...new Set([...(existing?.collectionIds ?? []), ...place.collectionIds.map(id => idMap.get(id)!)])],
    }
  }
  return validateSavedPlans({ version: 1, collections, places, visited: [...new Set([...(current.visited ?? []), ...(incoming.visited ?? [])])] })
}

// The legacy favorites and plans keys also serve old tabs and backup tools.
// If the larger plans write exhausts storage, restore the original ID array.
export function persistImportedBackup(storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>, favorites: Set<string>, plans: SavedPlans) {
  const previous = storage.getItem(FAVORITES_KEY)
  const next = JSON.stringify([...favorites])
  const encodedPlans = JSON.stringify(plans)
  if (next !== previous) storage.setItem(FAVORITES_KEY, next)
  try {
    storage.setItem(SAVED_PLANS_KEY, encodedPlans)
  } catch (error) {
    if (previous !== next && storage.getItem(FAVORITES_KEY) === next) {
      if (previous === null) storage.removeItem(FAVORITES_KEY)
      else storage.setItem(FAVORITES_KEY, previous)
    }
    throw error
  }
}
