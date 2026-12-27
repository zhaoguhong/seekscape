import { useMemo } from 'react'
import type { CatalogLookup } from '../lib/catalog-lookup.ts'
import type { DiscoveryMode } from '../lib/discovery.ts'
import { discoveryResults, filterAlternatives, filterExplorerAreas, type ExplorerFilters } from '../lib/explorer-results.ts'
import type { Language } from '../lib/i18n.ts'
import type { ExplorerSnapshot } from '../lib/navigation.ts'
import { categoryResults, recommendNearby, regionalOutings } from '../lib/nearby-discovery.ts'
import { collectionMembers } from '../lib/saved-plans.ts'
import { nearbyPlaces, sortAreas, sortSearchResults, type MapBounds, type ScenicArea } from '../lib/scenic.ts'
import { viewportResults } from '../lib/viewport-results.ts'

type Options = ExplorerFilters & Pick<ExplorerSnapshot, 'nearbyView' | 'outings' | 'withinView' | 'pickPage'> & {
  suggestRecovery: boolean
  starter: boolean
  guideIds?: string[]
  areas: ScenicArea[]
  lookup: CatalogLookup
  language: Language
  deferredQuery: string
  discoveryMode: DiscoveryMode
  viewport: MapBounds | null
}

export function useExplorerResults({
  areas, lookup, language, deferredQuery, discoveryMode, nearbyView, outings, viewport, withinView, suggestRecovery, starter, guideIds,
  province, city, district, activity, pickPage = 0, scope, category, grade, view, favorites, plans, selectedCollection,
}: Options) {
  const nearbyPlacesInRange = useMemo(
    () => nearbyView ? nearbyPlaces({ ...nearbyView, slug: nearbyView.originSlug }, areas, Infinity, nearbyView.radius) : [],
    [nearbyView?.latitude, nearbyView?.longitude, nearbyView?.originSlug, nearbyView?.radius, areas])
  const nearbyResults = useMemo(() => nearbyView?.all && !nearbyView.interest ? nearbyPlacesInRange : recommendNearby(
    nearbyPlacesInRange, nearbyView?.interest, nearbyView?.originSlug ? lookup.byId.get(nearbyView.originSlug) : undefined, nearbyView?.all),
  [nearbyView, nearbyPlacesInRange, lookup])

  const savedAreas = useMemo(() => sortAreas([...favorites].flatMap(slug => {
    const area = lookup.byId.get(slug)
    return area ? [area] : []
  })), [lookup, favorites])
  const collectionIds = useMemo(() => view === 'saved' ? collectionMembers(plans, favorites, selectedCollection) : [],
    [view, plans, favorites, selectedCollection])
  // Preserve missing positions for the connection overlay, omit them from the list.
  const orderedPlaces = useMemo(() => collectionIds.map(id => lookup.byId.get(id)), [lookup, collectionIds])
  const collectionAreas = useMemo(() => orderedPlaces.filter((place): place is ScenicArea => !!place), [orderedPlaces])
  const collectionEmpty = view === 'saved' && !!selectedCollection && !collectionIds.length

  const filters = useMemo(() => ({ province, city, district, activity, scope, category, grade, view, favorites, plans, selectedCollection }),
    [province, city, district, activity, scope, category, grade, view, favorites, plans, selectedCollection])
  // A theme answer has explicit membership and order. Region, city and
  // district checks below still apply independently to each member.
  const candidates = useMemo(() => guideIds ? guideIds.flatMap(id => lookup.byId.get(id) ?? [])
    : view === 'saved' ? (selectedCollection ? collectionAreas : savedAreas)
    : starter ? areas.filter(area => !area.country_codes?.length)
    : province ? lookup.byRegion.get(province) ?? [] : areas,
  [areas, lookup, province, view, selectedCollection, collectionAreas, savedAreas, starter, guideIds])
  const matched = useMemo(() => filterExplorerAreas(candidates, filters, deferredQuery), [candidates, filters, deferredQuery])
  const filtered = useMemo(() => discoveryResults(matched, areas, lookup, view, discoveryMode, deferredQuery, favorites),
    [matched, areas, lookup, view, discoveryMode, deferredQuery, favorites])
  const { places: visiblePlaces, hiddenCount, hiddenExample } = useMemo(
    () => viewportResults(matched, filtered, viewport, deferredQuery, favorites),
    [matched, filtered, viewport, deferredQuery, favorites])

  const interest = outings !== 'all' ? outings : undefined
  const narrowed = !!(category || scope || grade || district || activity)
  const regional = view === 'explore' && !nearbyView && !!(starter || province || city || (withinView && interest)) && discoveryMode === 'travel' &&
    !deferredQuery.trim() && ((!narrowed && !withinView) || visiblePlaces.length > 12 || !!interest)
  const choices = useMemo(() => {
    if (!regional) return
    // Keep the same interest while panning. Recompute from the candidates
    // inside the frame rather than clipping an old city-wide top eight.
    const overview = regionalOutings(visiblePlaces, language, !city, category, !!activity)
    const pool = overview.select(interest, 24)
    if (!pool.length && !interest) return
    const pages = Math.max(1, Math.ceil(pool.length / 8))
    const page = pickPage < pages ? pickPage : 0
    const picks = outings === 'all' ? undefined : pool.slice(page * 8, page * 8 + 8)
    return { overview, pages, page, picks, matching: interest ? overview.matching(interest) : visiblePlaces }
  }, [regional, visiblePlaces, language, city, category, activity, interest, outings, pickPage])
  const picks = choices?.picks
  const listed = useMemo(() => {
    if (picks) return picks
    if (nearbyView) return nearbyResults
    if (deferredQuery) return sortSearchResults(visiblePlaces, deferredQuery)
    if (view === 'explore' && discoveryMode === 'travel' && visiblePlaces.length <= 12) return categoryResults(visiblePlaces, category)
    return visiblePlaces
  }, [visiblePlaces, deferredQuery, nearbyView, nearbyResults, picks, category, view, discoveryMode])

  const alternatives = useMemo(() => {
    if (!suggestRecovery || filtered.length || withinView || nearbyView || view === 'saved') return []
    return filterAlternatives(candidates, filters, deferredQuery, discoveryMode)
  }, [suggestRecovery, filtered.length, withinView, nearbyView, view, candidates, filters, deferredQuery, discoveryMode])

  function immediateResults(query: string) {
    return discoveryResults(filterExplorerAreas(candidates, filters, query), areas, lookup, view, discoveryMode, query, favorites)
  }

  return { nearbyResults, savedAreas, collectionIds, orderedPlaces, collectionAreas, collectionEmpty,
    alternatives, filtered, visiblePlaces, refinementPlaces: choices?.matching ?? visiblePlaces, hiddenCount, hiddenExample, overview: choices?.overview,
    pages: choices?.pages ?? 1, page: choices?.page ?? 0, picks, listed, immediateResults }
}
