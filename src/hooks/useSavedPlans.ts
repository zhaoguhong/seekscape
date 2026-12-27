import { useSyncExternalStore } from 'react'
import { receiveSavedRecord, type SavedRecord } from '../lib/favorites.ts'
import { persistImportedBackup, readPlanRecord, SAVED_PLANS_KEY, saveSavedPlans, type SavedPlans } from '../lib/saved-plans.ts'
import { currentFavoriteRecord, publishFavorites, useFavoritesProtected } from '../lib/visit-preferences.ts'

// The explorer and theme picker can both be mounted. They must share the
// same write baseline, especially when an edit could not reach localStorage.
let current: SavedRecord<SavedPlans> | undefined
const listeners = new Set<() => void>()
function getRecord() { return current ??= readPlanRecord() }
function publish(record: SavedRecord<SavedPlans>) {
  if (current === record) return
  current = record
  for (const listener of listeners) listener()
}
function refresh(event?: StorageEvent) {
  if (!event || event.key === SAVED_PLANS_KEY || event.key === null) {
    publish(receiveSavedRecord(getRecord(), readPlanRecord()))
  }
}
function subscribe(listener: () => void) {
  if (!listeners.size) {
    window.addEventListener('storage', refresh)
    refresh()
  }
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
    if (!listeners.size) window.removeEventListener('storage', refresh)
  }
}

export function useSavedPlans(onStorageError?: () => void) {
  const record = useSyncExternalStore(subscribe, getRecord)
  const favoritesProtected = useFavoritesProtected()

  function changePlans(value: SavedPlans, draftOnly = false) {
    if (draftOnly) {
      // Navigating away with an unresolved edit keeps this page exportable.
      publish({ value, source: undefined, unsaved: true })
      onStorageError?.()
      return false
    }
    try {
      const source = saveSavedPlans(localStorage, value, record)
      publish({ value, source })
      return true
    } catch {
      // Keep edits exportable. A quota failure can be retried against the last
      // successful write, but a failed initial read never permits a replacement.
      publish({ ...getRecord(), value, unsaved: true })
      onStorageError?.()
      return false
    }
  }

  function importBackup(slugs: string[], merged: SavedPlans) {
    const favorites = currentFavoriteRecord()
    const next = new Set([...favorites.value, ...slugs])
    try {
      const written = persistImportedBackup(localStorage, next, merged, { favorites, plans: record })
      publishFavorites(next, written.favorites)
      publish({ value: merged, source: written.plans })
      return true
    } catch { return false }
  }

  return { plans: record.value, changePlans, importBackup, protectedStorage: favoritesProtected || record.source === undefined }
}
