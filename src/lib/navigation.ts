import { nearbyRadii } from './geo.ts'
import { getRegion } from './regions.ts'
import { PLACE_CATEGORIES, SCENIC_GRADES, type PlaceCategory, type PlaceScope } from './place-types.ts'
import type { MapCamera } from './map-layout.ts'

import type { Interest, NearbyView } from './nearby-discovery.ts'

export interface ExplorerSnapshot {
  outings?: Interest | 'all'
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
  footprintRegion?: string
  visibleCount: number
  scrollTop: number
  focusSlug?: string
  sheetExpanded: boolean
  sheetFull?: boolean
  panelHidden?: boolean
  mapMode?: 'names' | 'numbers'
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
  const outings = params.get('outings')
  if (outings === 'walk' || outings === 'museum' || outings === 'heritage' || outings === 'all') snapshot.outings = outings
  const scope = params.get('scope') ?? ''
  const grade = params.get('grade') ?? ''
  const hasSearch = !!(params.get('q') || getRegion(params.get('region') ?? '') || params.get('city') ||
    PLACE_CATEGORIES.includes(category as PlaceCategory) || ['site', 'spot', 'trail'].includes(scope) || ['rated', 'unrated', ...SCENIC_GRADES].includes(grade))
  return { ...snapshot, sheetExpanded: snapshot.sheetExpanded || (hasSearch && !params.get('place')), query: params.get('q') ?? '', province: getRegion(params.get('region') ?? '')?.id ?? '',
    city: params.get('city') ?? '', category: PLACE_CATEGORIES.includes(category as PlaceCategory) ? category as PlaceCategory : '',
    scope: ['site', 'spot', 'trail'].includes(scope) ? scope as PlaceScope : '',
    grade: ['rated', 'unrated', ...SCENIC_GRADES].includes(grade) ? grade : '', selectedSlug: params.get('place') || undefined }
}

// The camera and list position belong to history, not to the shareable URL.
export function explorerUrl(current: URL, snapshot: ExplorerSnapshot): URL {
  const url = new URL(current)
  const values = { outings: snapshot.outings ?? '', q: snapshot.query, region: snapshot.province, city: snapshot.city, type: snapshot.category,
    scope: snapshot.scope, grade: snapshot.grade, view: snapshot.view, place: snapshot.selectedSlug ?? '' }
  for (const [key, value] of Object.entries(values)) {
    if (value) url.searchParams.set(key, value)
    else url.searchParams.delete(key)
  }
  return url
}

// Read private view state only from the same, versioned browser-history entry.
// A copied link always starts from its public filters.
export function readExplorerEntry(url: URL, state: unknown): ExplorerSnapshot {
  const shared = readExplorerUrl(url)
  if (!state || typeof state !== 'object' || !('seekscape' in state)) return shared
  const entry = state.seekscape
  if (!entry || typeof entry !== 'object' || !('version' in entry) || (entry.version !== 1 && entry.version !== 2) || !('snapshot' in entry)) return shared
  const raw = entry.snapshot
  if (!raw || typeof raw !== 'object') return shared
  const saved = raw as Partial<ExplorerSnapshot>
  const routeKeys = ['selectedSlug', 'query', 'province', 'city', 'category', 'grade', 'scope', 'view', 'outings'] as const
  if (routeKeys.some(key => saved[key] !== shared[key])) return shared
  const finite = (value: unknown, min: number, max: number): value is number =>
    typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max
  const camera = saved.camera
  if (camera && Array.isArray(camera.center) && finite(camera.center[0], -180, 180) && finite(camera.center[1], -90, 90) &&
      finite(camera.zoom, -2, 24) && finite(camera.pitch, 0, 85) && finite(camera.bearing, -360, 360)) shared.camera = camera
  const nearby = saved.nearbyView
  if (nearby && shared.view === 'explore' && finite(nearby.latitude, -90, 90) && finite(nearby.longitude, -180, 180)) {
    shared.nearbyView = { latitude: nearby.latitude, longitude: nearby.longitude, all: nearby.all === true,
      interest: ['walk', 'heritage', 'museum'].includes(nearby.interest ?? '') ? nearby.interest : undefined,
      ...(nearby.radius && nearbyRadii.includes(nearby.radius) ? { radius: nearby.radius } : {}),
      originSlug: typeof nearby.originSlug === 'string' ? nearby.originSlug : undefined }
  }
  shared.withinView = saved.withinView === true && !!shared.camera
  if (typeof saved.sheetFull === 'boolean') shared.sheetFull = saved.sheetFull
  if (typeof saved.panelHidden === 'boolean') shared.panelHidden = saved.panelHidden
  if (saved.mapMode === 'names' || saved.mapMode === 'numbers') shared.mapMode = saved.mapMode
  shared.sheetExpanded = saved.sheetExpanded === true
  shared.sheetTab = saved.sheetTab === 'filters' ? 'filters' : 'results'
  if (finite(saved.visibleCount, 1, 1_000_000)) shared.visibleCount = Math.floor(saved.visibleCount)
  if (finite(saved.scrollTop, 0, Number.MAX_SAFE_INTEGER)) shared.scrollTop = saved.scrollTop
  if (typeof saved.focusSlug === 'string') shared.focusSlug = saved.focusSlug
  if (typeof saved.selectedCollection === 'string') shared.selectedCollection = saved.selectedCollection
  if (shared.view === 'saved' && typeof saved.footprintRegion === 'string') {
    shared.footprintRegion = getRegion(saved.footprintRegion)?.id ?? ''
  }
  return shared
}
