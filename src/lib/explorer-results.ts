import { matchesActivity, type Activity } from './place-activity.ts'
import type { CatalogLookup } from './catalog-lookup.ts'
import { isTravelPlace, visibleInDiscovery, type DiscoveryMode } from './discovery.ts'
import type { ExplorerSnapshot } from './navigation.ts'
import { placeRegion } from './regions.ts'
import { isInCollection, type SavedPlans } from './saved-plans.ts'
import { getCategories, getScope, matchesGrade, matchesSearch, searchPlaces, type ScenicArea } from './scenic.ts'

export type ExplorerFilters = Pick<ExplorerSnapshot, 'province' | 'city' | 'district' | 'category' | 'grade' | 'scope' | 'view' | 'selectedCollection'> & {
  activity?: Activity
  favorites: Set<string>
  plans: SavedPlans
}

// The deferred list and an immediate Enter on the search form share these rules.
export function matchesExplorerFilters(area: ScenicArea, filters: ExplorerFilters, query: string) {
  const { province, city, scope, category, grade, view, favorites, plans, selectedCollection } = filters
  return (!province || placeRegion(area)?.id === province)
    && (!city || area.city_zh === city)
    && (!filters.district || filters.district === area.district_zh)
    && (!filters.activity || matchesActivity(area, filters.activity))
    && (!scope || getScope(area) === scope)
    && (!category || getCategories(area).includes(category))
    && matchesGrade(area, grade)
    && (view !== 'saved' || (favorites.has(area.slug) && isInCollection(plans, area.slug, selectedCollection)))
    && matchesSearch(area, query)
}

export function filterExplorerAreas(candidates: ScenicArea[], filters: ExplorerFilters, query: string) {
  if (filters.view === 'explore' && !filters.province && !filters.city && !filters.district) {
    const places = searchPlaces(candidates, query, filters)
    const activity = filters.activity
    return activity ? places.filter(area => matchesActivity(area, activity)) : places
  }
  // Local catalogs and ordered lists are much smaller and can change with
  // every edit. Keep their geographic and membership checks explicit.
  return candidates.filter(area => matchesExplorerFilters(area, filters, query))
}

// A recovery suggestion keeps the location and the other controls intact.
// Count actual travel-mode matches, including saved or exact fine details.
export function filterAlternatives(candidates: ScenicArea[], filters: ExplorerFilters, query: string, mode: DiscoveryMode) {
  const changes: { field: 'category' | 'grade' | 'district' | 'scope' | 'query'; count: number }[] = []
  if (filters.view !== 'explore') return changes
  for (const field of ['grade', 'scope', 'category', 'district', 'query'] as const) {
    if (!(field === 'query' ? query : filters[field])) continue
    const next = field === 'query' ? filters : { ...filters, [field]: '' }
    const term = field === 'query' ? '' : query
    const matching = filterExplorerAreas(candidates, next, term)
    let count = 0
    for (const place of matching) if (visibleInDiscovery(place, mode, term, filters.favorites.has(place.slug))) count++
    if (count) changes.push({ field, count })
    if (changes.length === 2) break
  }
  return changes
}

export function discoveryResults(matched: ScenicArea[], areas: ScenicArea[], lookup: CatalogLookup,
  view: ExplorerSnapshot['view'], mode: DiscoveryMode, query: string, favorites: Set<string>) {
  if (view === 'saved' || mode === 'all') return matched
  // The national index can be reused unless it would omit a saved detail.
  if (matched === areas && !query.trim()) {
    const extraFavorite = [...favorites].some(id => {
      const place = lookup.byId.get(id)
      return place && !isTravelPlace(place)
    })
    if (!extraFavorite) return lookup.travelAreas
  }
  return matched.filter(area => visibleInDiscovery(area, mode, query, favorites.has(area.slug)))
}
