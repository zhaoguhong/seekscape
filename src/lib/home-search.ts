import { visibleInDiscovery, type DiscoveryMode } from './discovery.ts'
import { previewFromCard, type SearchCard } from './local-catalog.ts'
import { placeRegion } from './regions.ts'
import { normalizeSearch, preferLocalSearchResult, searchPlaces, searchResultRank, type ScenicArea } from './scenic.ts'

const collator = new Intl.Collator('zh-CN')
type CityScope = { region: string; city: string }

export function rankPlaceSuggestions(term: string, areas: ScenicArea[], exact: SearchCard[], region: string, city?: CityScope, mode: DiscoveryMode = 'travel', favorites?: Set<string>, cityLoading = false): ScenicArea[] {
  if (!normalizeSearch(term)) return []
  const candidates = new Map<string, { area: ScenicArea; rank: number }>()
  for (const card of exact) {
    if (region && card[3] !== region) continue
    if (city && cityLoading && (card[3] !== city.region || card[4] !== city.city)) continue
    const area = previewFromCard(card)
    candidates.set(area.slug, { area, rank: searchResultRank(area, term, card[8], true) })
  }
  // A partial city may contain only a low-ranking namesake. Its position
  // changes when the package containing the designated site arrives.
  for (const area of city && cityLoading ? [] : searchPlaces(areas, term)) {
    if (region && placeRegion(area)?.id !== region) continue
    if (city && (city.city !== area.city_zh || city.region !== placeRegion(area)?.id)) continue
    if (!visibleInDiscovery(area, mode, term, favorites?.has(area.slug))) continue
    candidates.set(area.slug, { area, rank: searchResultRank(area, term) })
  }
  const ranked = [...candidates.values()].sort((a, b) => a.rank - b.rank || collator.compare(a.area.name_zh, b.area.name_zh) || a.area.slug.localeCompare(b.area.slug))
    .map(row => row.area)
  return preferLocalSearchResult(ranked, term).slice(0, 5)
}
