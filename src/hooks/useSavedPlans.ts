import { useEffect, useState } from 'react'
import { persistImportedBackup, readPlanRecord, SAVED_PLANS_KEY, saveSavedPlans, type SavedPlans } from '../lib/saved-plans.ts'
import { currentFavoriteRecord, publishFavorites, useFavoritesProtected } from '../lib/visit-preferences.ts'

export function useSavedPlans(onStorageError: () => void) {
  const [record, setRecord] = useState(() => readPlanRecord())
  const favoritesProtected = useFavoritesProtected()
  useEffect(() => {
    const update = (event: StorageEvent) => {
      if (event.key !== SAVED_PLANS_KEY && event.key !== null) return
      const incoming = readPlanRecord()
      setRecord(current => incoming.source === undefined ? { ...current, source: undefined } : incoming)
    }
    window.addEventListener('storage', update)
    return () => window.removeEventListener('storage', update)
  }, [])

  function changePlans(value: SavedPlans) {
    try {
      const source = saveSavedPlans(localStorage, value, record)
      setRecord({ value, source })
      return true
    } catch {
      // Keep edits exportable. A quota failure can be retried against the last
      // successful write, but a failed initial read never permits a replacement.
      setRecord(current => ({ ...current, value }))
      onStorageError()
      return false
    }
  }

  function importBackup(slugs: string[], merged: SavedPlans) {
    const favorites = currentFavoriteRecord()
    const next = new Set([...favorites.value, ...slugs])
    try {
      const written = persistImportedBackup(localStorage, next, merged, { favorites, plans: record })
      publishFavorites(next, written.favorites)
      setRecord({ value: merged, source: written.plans })
      return true
    } catch { return false }
  }

  return { plans: record.value, changePlans, importBackup, protectedStorage: favoritesProtected || record.source === undefined }
}
