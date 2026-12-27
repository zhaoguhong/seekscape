import type { MouseEvent } from 'react'
import { usesExplorer } from './themes.ts'
import { emptyExplorerSnapshot } from './navigation.ts'
import { hasVerifiedPosition } from './geo.ts'
import type { ScenicArea } from './place-types.ts'
import type { NearbyView } from './nearby-discovery.ts'
import type { NeighborhoodOptions } from './destination-search.ts'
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

// Only the private history entry records the destination collection.
export function openSavedCollection(language: Language, selectedCollection: string) {
  leaveView()
  const url = new URL(location.pathname, location.href)
  url.searchParams.set('view', 'saved')
  url.searchParams.set('lang', language)
  const snapshot = { ...emptyExplorerSnapshot('saved'), selectedCollection }
  enter(url, { seekscape: { version: 2, view: 'saved', hasParent: true, snapshot } })
}

// Match the existing nearby view. Coordinates are local to this history
// entry. A link to a place never requests the device's position.
export function openNeighborhood(place: ScenicArea, language: Language, options?: NeighborhoodOptions) {
  if (!hasVerifiedPosition(place)) return
  openNearbyView({ ...options, latitude: place.latitude, longitude: place.longitude, originSlug: place.slug }, language)
}

export function openNearbyView(nearbyView: NearbyView, language: Language) {
  leaveView()
  const url = new URL(location.pathname, location.href)
  url.searchParams.set('view', 'explore')
  url.searchParams.set('lang', language)
  const snapshot = { ...emptyExplorerSnapshot(), sheetExpanded: true, nearbyView }
  enter(url, { seekscape: { version: 2, view: 'explore', hasParent: true, snapshot } })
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
