import type { CatalogLookup } from './catalog-lookup.ts'
import { isTravelPlace, visibleInDiscovery, type DiscoveryMode } from './discovery.ts'
import type { ExplorerSnapshot } from './navigation.ts'
import { placeRegion } from './regions.ts'
import { isInCollection, type SavedPlans } from './saved-plans.ts'
import { getCategories, getScope, matchesGrade, matchesSearch, searchPlaces, type ScenicArea } from './scenic.ts'

export type ExplorerFilters = Pick<ExplorerSnapshot, 'province' | 'city' | 'category' | 'grade' | 'scope' | 'view' | 'selectedCollection'> & {
  favorites: Set<string>
  plans: SavedPlans
}

// The deferred list and an immediate Enter on the search form share these rules.
export function matchesExplorerFilters(area: ScenicArea, filters: ExplorerFilters, query: string) {
  const { province, city, scope, category, grade, view, favorites, plans, selectedCollection } = filters
  return (!province || placeRegion(area)?.id === province)
    && (!city || area.city_zh === city)
    && (!scope || getScope(area) === scope)
    && (!category || getCategories(area).includes(category))
    && matchesGrade(area, grade)
    && (view !== 'saved' || (favorites.has(area.slug) && isInCollection(plans, area.slug, selectedCollection)))
    && matchesSearch(area, query)
}

export function filterExplorerAreas(candidates: ScenicArea[], filters: ExplorerFilters, query: string) {
  if (filters.view === 'explore' && !filters.province && !filters.city) return searchPlaces(candidates, query, filters)
  // Local catalogs and ordered lists are much smaller and can change with
  // every edit. Keep their geographic and membership checks explicit.
  return candidates.filter(area => matchesExplorerFilters(area, filters, query))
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
