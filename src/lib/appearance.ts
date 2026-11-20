import { useSyncExternalStore } from 'react'

type Appearance = 'light' | 'dark'
const preferenceKey = 'seekscape.appearance'
const changeEvent = 'seekscape:appearance'

function currentAppearance(): Appearance {
  return document.documentElement.dataset.appearance === 'dark' ? 'dark' : 'light'
}

function applyAppearance(mode: Appearance) {
  document.documentElement.dataset.appearance = mode
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', mode === 'dark' ? '#18241f' : '#f7f8f4')
  window.dispatchEvent(new Event(changeEvent))
}

export function initializeAppearance() {
  let mode: Appearance = 'light'
  try { if (localStorage.getItem(preferenceKey) === 'dark') mode = 'dark' } catch { /* Storage is optional. */ }
  applyAppearance(mode)
  window.addEventListener('storage', event => {
    if (event.key === preferenceKey || event.key === null) applyAppearance(event.newValue === 'dark' ? 'dark' : 'light')
  })
}

function subscribe(listener: () => void) {
  window.addEventListener(changeEvent, listener)
  return () => window.removeEventListener(changeEvent, listener)
}

export function useAppearance() {
  return useSyncExternalStore(subscribe, currentAppearance)
}

export function toggleAppearance() {
  const next = currentAppearance() === 'dark' ? 'light' : 'dark'
  applyAppearance(next)
  try { localStorage.setItem(preferenceKey, next) } catch { /* Retain this visit's preference. */ }
}
