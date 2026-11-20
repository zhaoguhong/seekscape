import { getRegion } from './regions.ts'
import { PLACE_CATEGORIES, SCENIC_GRADES, type PlaceCategory, type PlaceScope } from './scenic.ts'
import type { MapCamera } from './map-layout.ts'

import type { NearbyView } from './nearby-discovery.ts'

export interface ExplorerSnapshot {
  nearbyView?: NearbyView
  query: string
  province: string
  city: string
  scope: PlaceScope | ''
  category: PlaceCategory | ''
  grade: string
  view: 'explore' | 'saved'
  withinView: boolean
  selectedSlug?: string
  selectedCollection: string
  visibleCount: number
  scrollTop: number
  focusSlug?: string
  sheetExpanded: boolean
  sheetTab: 'filters' | 'results'
  camera?: MapCamera
}

export function emptyExplorerSnapshot(view: 'explore' | 'saved' = 'explore'): ExplorerSnapshot {
  return { query: '', province: '', city: '', scope: '', category: '', grade: '', view, withinView: false,
    selectedSlug: undefined, selectedCollection: '', visibleCount: 30, scrollTop: 0, sheetExpanded: view === 'saved', sheetTab: 'results' }
}

export function readExplorerUrl(url: URL): ExplorerSnapshot {
  const params = url.searchParams
  const snapshot = emptyExplorerSnapshot(params.get('view') === 'saved' ? 'saved' : 'explore')
  const category = params.get('type') ?? ''
  const scope = params.get('scope') ?? ''
  const grade = params.get('grade') ?? ''
  return { ...snapshot, query: params.get('q') ?? '', province: getRegion(params.get('region') ?? '')?.id ?? '',
    city: params.get('city') ?? '', category: PLACE_CATEGORIES.includes(category as PlaceCategory) ? category as PlaceCategory : '',
    scope: ['site', 'spot', 'trail'].includes(scope) ? scope as PlaceScope : '',
    grade: ['rated', 'unrated', ...SCENIC_GRADES].includes(grade) ? grade : '', selectedSlug: params.get('place') || undefined }
}

// The camera and list position belong to history, not to the shareable URL.
export function explorerUrl(current: URL, snapshot: ExplorerSnapshot): URL {
  const url = new URL(current)
  const values = { q: snapshot.query, region: snapshot.province, city: snapshot.city, type: snapshot.category,
    scope: snapshot.scope, grade: snapshot.grade, view: snapshot.view, place: snapshot.selectedSlug ?? '' }
  for (const [key, value] of Object.entries(values)) {
    if (value) url.searchParams.set(key, value)
    else url.searchParams.delete(key)
  }
  return url
}
