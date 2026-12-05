import { useSyncExternalStore } from 'react'
import { LANGUAGE_KEY, readLanguage, type Language } from './i18n.ts'
import { FAVORITES_KEY, readFavorites } from './favorites.ts'

const listeners = new Set<() => void>()
let favorites = new Set<string>()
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
  try { favorites = readFavorites(localStorage) } catch { /* Storage is optional. */ }
  restoreLanguage()
  window.addEventListener('storage', event => {
    if (event.storageArea !== localStorage) return
    if (event.key === FAVORITES_KEY || event.key === null) favorites = readFavorites(localStorage)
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
export function useFavorites() { return useSyncExternalStore(subscribe, () => favorites) }
export function currentFavorites() { return favorites }
export function publishFavorites(value: Set<string>) { favorites = value; notify() }
export function persistFavorites(value: Set<string>) {
  publishFavorites(value)
  try { localStorage.setItem(FAVORITES_KEY, JSON.stringify([...value])); return true }
  catch { return false }
}
