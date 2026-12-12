import { useMemo } from 'react'
import type { CatalogLookup } from '../lib/catalog-lookup.ts'
import { visibleInDiscovery, type DiscoveryMode } from '../lib/discovery.ts'
import { discoveryResults, matchesExplorerFilters, type ExplorerFilters } from '../lib/explorer-results.ts'
import type { Language } from '../lib/i18n.ts'
import type { ExplorerSnapshot } from '../lib/navigation.ts'
import { recommendNearby, regionalOutings } from '../lib/nearby-discovery.ts'
import { collectionMembers } from '../lib/saved-plans.ts'
import { nearbyPlaces, searchPlaces, sortAreas, sortSearchResults, type MapBounds, type ScenicArea } from '../lib/scenic.ts'
import { viewportResults } from '../lib/viewport-results.ts'

type Options = ExplorerFilters & Pick<ExplorerSnapshot, 'nearbyView' | 'outings' | 'withinView'> & {
  areas: ScenicArea[]
  lookup: CatalogLookup
  language: Language
  deferredQuery: string
  discoveryMode: DiscoveryMode
  viewport: MapBounds | null
}

export function useExplorerResults({
  areas, lookup, language, deferredQuery, discoveryMode, nearbyView, outings, viewport, withinView,
  province, city, scope, category, grade, view, favorites, plans, selectedCollection,
}: Options) {
  const nearbyPlacesInRange = useMemo(
    () => nearbyView ? nearbyPlaces(nearbyView, areas, Infinity, nearbyView.radius) : [],
    [nearbyView?.latitude, nearbyView?.longitude, nearbyView?.radius, areas])
  const nearbyResults = useMemo(() => nearbyView?.all ? nearbyPlacesInRange : recommendNearby(
    nearbyPlacesInRange, nearbyView?.interest, nearbyView?.originSlug ? lookup.byId.get(nearbyView.originSlug) : undefined),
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

  const filters = useMemo(() => ({ province, city, scope, category, grade, view, favorites, plans, selectedCollection }),
    [province, city, scope, category, grade, view, favorites, plans, selectedCollection])
  const matched = useMemo(() => {
    if (!province && !city && !scope && !category && !grade && view === 'explore') return searchPlaces(areas, deferredQuery)
    const candidates = view === 'saved' ? (selectedCollection ? collectionAreas : savedAreas)
      : province ? lookup.byRegion.get(province) ?? [] : areas
    return candidates.filter(area => matchesExplorerFilters(area, filters, deferredQuery))
  }, [areas, lookup, filters, deferredQuery, province, city, scope, category, grade, view, selectedCollection, collectionAreas, savedAreas])
  const filtered = useMemo(() => discoveryResults(matched, areas, lookup, view, discoveryMode, deferredQuery, favorites),
    [matched, areas, lookup, view, discoveryMode, deferredQuery, favorites])
  const { places: visiblePlaces, hiddenCount, hiddenExample } = useMemo(
    () => viewportResults(matched, filtered, viewport, deferredQuery, favorites),
    [matched, filtered, viewport, deferredQuery, favorites])

  const regional = view === 'explore' && !nearbyView && !!(province || city) && discoveryMode === 'travel' &&
    !deferredQuery.trim() && !withinView && !category && !scope && !grade
  const overview = useMemo(() => regional ? regionalOutings(filtered, language, !city) : undefined, [regional, filtered, language, city])
  const picks = useMemo(() => overview && outings !== 'all' ? overview.select(outings) : undefined, [overview, outings])
  const listed = useMemo(() => {
    if (picks) return picks
    if (nearbyView) return nearbyResults
    return deferredQuery ? sortSearchResults(visiblePlaces, deferredQuery) : visiblePlaces
  }, [visiblePlaces, deferredQuery, nearbyView, nearbyResults, picks])

  function immediateResults(query: string) {
    return areas.filter(area => matchesExplorerFilters(area, filters, query)
      && (view === 'saved' || visibleInDiscovery(area, discoveryMode, query, favorites.has(area.slug))))
  }

  return { nearbyResults, savedAreas, collectionIds, orderedPlaces, collectionAreas, collectionEmpty,
    filtered, hiddenCount, hiddenExample, overview, picks, listed, immediateResults }
}
