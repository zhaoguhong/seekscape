export const FAVORITES_KEY = 'seekscape:favorites:v1'

// null is a confirmed empty key. undefined means there is no safe basis for
// overwriting: a read failed, or the record was malformed or unsupported.
export interface SavedRecord<T> { value: T; source: string | null | undefined; unsaved?: boolean }

// A failed write may be the only copy of an edit. Never replace that copy
// on a storage event, or let it overwrite a newer version in another tab.
export function receiveSavedRecord<T>(current: SavedRecord<T>, incoming: SavedRecord<T>): SavedRecord<T> {
  if (current.source === incoming.source) return current
  if (current.unsaved || incoming.source === undefined) return { ...current, source: undefined }
  return incoming
}

export function validId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 300 && !/[\u0000-\u001f\u007f]/u.test(value) && !['__proto__', 'prototype', 'constructor'].includes(value)
}

export function readFavoriteRecord(storage?: Pick<Storage, 'getItem'>): SavedRecord<Set<string>> {
  try {
    const source = (storage ?? localStorage).getItem(FAVORITES_KEY)
    const parsed: unknown = JSON.parse(source ?? '[]')
    if (Array.isArray(parsed)) {
      const ids = parsed.filter(validId)
      return { value: new Set(ids), source: ids.length === parsed.length ? source : undefined }
    }
  } catch { /* Keep the browser's original bytes intact. */ }
  return { value: new Set(), source: undefined }
}

export function readFavorites(storage: Pick<Storage, 'getItem'>): Set<string> {
  return readFavoriteRecord(storage).value
}

export function checkSavedSource(storage: Pick<Storage, 'getItem'>, key: string, source: SavedRecord<unknown>['source']) {
  if (source === undefined || storage.getItem(key) !== source) throw Error('Unreadable or changed saved data')
  return source
}

export function restoreFavorite(current: Set<string>, slug: string, index: number) {
  if (current.has(slug)) return current
  const ids = [...current]
  ids.splice(index, 0, slug)
  return new Set(ids)
}
