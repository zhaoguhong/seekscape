import { useSyncExternalStore } from 'react'
import { LANGUAGE_KEY, readLanguage, type Language } from './i18n.ts'
import { checkSavedSource, FAVORITES_KEY, readFavoriteRecord, type SavedRecord } from './favorites.ts'

const listeners = new Set<() => void>()
let favorites: SavedRecord<Set<string>> = { value: new Set(), source: undefined }
let language: Language = 'zh'
let explicitlyChosen: Language | undefined

function notify() { for (const listener of listeners) listener() }
function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
function applyLanguage(value: Language) {
  language = value
  document.documentElement.lang = value === 'zh' ? 'zh-CN' : 'en'
}
export function restoreLanguage() {
  const url = new URL(location.href)
  const parameter = url.searchParams.get('lang')
  if (explicitlyChosen && parameter !== explicitlyChosen) {
    url.searchParams.set('lang', explicitlyChosen)
    history.replaceState(history.state, '', url)
  }
  try { applyLanguage(explicitlyChosen ?? readLanguage(localStorage, parameter)) }
  catch { applyLanguage(explicitlyChosen ?? (parameter === 'en' ? 'en' : 'zh')) }
  notify()
}
export function initializePreferences() {
  favorites = readFavoriteRecord()
  restoreLanguage()
  window.addEventListener('storage', event => {
    if (event.storageArea !== localStorage) return
    if (event.key === FAVORITES_KEY || event.key === null) {
      const incoming = readFavoriteRecord()
      favorites = incoming.source === undefined ? { ...favorites, source: undefined } : incoming
    }
    if (event.key === LANGUAGE_KEY || event.key === null) {
      explicitlyChosen = readLanguage(localStorage)
      restoreLanguage()
    } else if (event.key === FAVORITES_KEY) notify()
  })
}
export function toggleLanguage() {
  explicitlyChosen = language === 'en' ? 'zh' : 'en'
  try { localStorage.setItem(LANGUAGE_KEY, explicitlyChosen) } catch { /* Keep this visit's choice. */ }
  restoreLanguage()
}

export function useLanguage() { return useSyncExternalStore(subscribe, () => language) }
export function useFavorites() { return useSyncExternalStore(subscribe, () => favorites.value) }
export function useFavoritesProtected() { return useSyncExternalStore(subscribe, () => favorites.source === undefined) }
export function currentFavorites() { return favorites.value }
export function currentFavoriteRecord() { return favorites }
export function publishFavorites(value: Set<string>, source: SavedRecord<Set<string>>['source']) { favorites = { value, source }; notify() }
export function persistFavorites(value: Set<string>) {
  try {
    const encoded = JSON.stringify([...value])
    checkSavedSource(localStorage, FAVORITES_KEY, favorites.source)
    localStorage.setItem(FAVORITES_KEY, encoded)
    publishFavorites(value, encoded)
    return true
  } catch {
    publishFavorites(value, favorites.source)
    return false
  }
}
