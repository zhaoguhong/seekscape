import type { MouseEvent } from 'react'
import { usesExplorer } from './themes.ts'
import type { Language } from './i18n.ts'

import { restoreLanguage } from './visit-preferences.ts'

const routeListeners = new Set<() => void>()
function notifyRoute() {
  restoreLanguage()
  for (const listener of routeListeners) listener()
}
export function initializeNavigation() { window.addEventListener('popstate', notifyRoute) }
export function subscribeNavigation(listener: () => void) {
  routeListeners.add(listener)
  return () => { routeListeners.delete(listener) }
}

export type SiteView = 'themes' | 'explore' | 'saved'
export function siteView(url: URL): SiteView {
  if (!usesExplorer(url)) return 'themes'
  return url.searchParams.get('view') === 'saved' ? 'saved' : 'explore'
}

// Each tab resumes its last address and history snapshot in this document.
const visits = new Map<SiteView, { href: string; state: typeof history.state }>()
export function rememberView() {
  visits.set(siteView(new URL(location.href)), { href: location.href, state: history.state })
}

function leaveView() {
  window.dispatchEvent(new Event('seekscape:before-navigation'))
  rememberView()
}
function enter(url: URL, state: typeof history.state) {
  history.pushState(state, '', url)
  rememberView()
  notifyRoute()
}
export function switchSiteView(view: SiteView, language: Language) {
  if (siteView(new URL(location.href)) === view) return
  leaveView()
  const previous = visits.get(view)
  const url = new URL(previous?.href ?? location.pathname, location.href)
  if (view !== 'themes') url.searchParams.set('view', view)
  url.searchParams.set('lang', language)
  const state = previous?.state
  enter(url, state?.seekscape ? { ...state, fromSiteLink: false, seekscape: { ...state.seekscape, hasParent: false } } : state)
}

export function followsInPlace(event: MouseEvent<HTMLAnchorElement>) {
  return event.button === 0 && !event.defaultPrevented && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey
}
export function followSiteLink(event: MouseEvent<HTMLAnchorElement>) {
  if (!followsInPlace(event)) return
  event.preventDefault()
  const url = new URL(event.currentTarget.href)
  leaveView()
  enter(url, { seekscape: { version: 2, view: siteView(url), hasParent: true } })
}
