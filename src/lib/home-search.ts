import { visibleInDiscovery, type DiscoveryMode } from './discovery.ts'
import { previewFromCard, type SearchCard } from './local-catalog.ts'
import { getRegion, placeRegion, REGIONS, shortProvince, type Region } from './regions.ts'
import { getCategories, normalizeSearch, placeRank, preferLocalSearchResult, searchPlaces, searchResultRank, type PlaceCategory, type ScenicArea } from './scenic.ts'
import { searchInterest, type ThemeAtlas, type Topic } from './themes.ts'

const collator = new Intl.Collator('zh-CN')
type CityScope = { region: string; city: string }

// Some interests map directly to a place category. For narrower interests
// (e.g. gardens vs. every park) search the members of matching themes only.
export const interestCategory: Partial<Record<Topic, PlaceCategory>> = {
  museum: 'museum', hiking: 'hiking', mountain: 'mountain', water: 'water', faith: 'religious',
}

export function searchIntent(query: string, topic: Topic | '') {
  const name = normalizeSearch(query)
  const direct = searchInterest(name)
  if (direct && (!topic || topic === direct)) return { term: '', topic: direct }
  // Keep singular venue names (e.g. Hangzhou Museum) intact.
  const en = query.trim().match(/^(?:(museums|gardens|hiking|mountains)\s+in\s+(.+)|(.+?)\s+(museums))$/i)
  if (en) {
    const interest = searchInterest(en[1] || en[4])
    if (interest && (!topic || topic === interest)) return { term: (en[2] || en[3]).trim(), topic: interest }
  }
  // Only strip an explicit activity. 杭州博物馆 can be the museum's own name.
  const activity = name.match(/(看展|逛展|逛博物馆|看海|爬山|登山|徒步|远足|看水|逛园林|逛古镇)$/)?.[0]
  const recognized = activity && searchInterest(activity)
  if (activity && recognized && (!topic || topic === recognized)) {
    return { term: name.slice(0, -activity.length), topic: recognized }
  }
  return { term: query.trim(), topic }
}

let prefixes: { name: string; id: string }[] | undefined

// This narrows the fuzzy lookup only. Exact venue names from other regions
// remain available, and a matched city or explicit filter takes priority.
export function regionPrefix(term: string) {
  prefixes ??= REGIONS.flatMap(r => [...new Set([r.name_zh, shortProvince(r.name_zh), r.name_en, r.pinyin, ...r.aliases]
    .map(normalizeSearch))].map(name => ({ name, id: r.id }))).sort((a, b) => b.name.length - a.name.length)
  const query = normalizeSearch(term)
  return prefixes.find(p => p.name.length >= 2 && query.startsWith(p.name) && query.length - p.name.length >= 2)?.id
}

export function matchingRegion(term: string, region: string, scope: string) {
  if (!term || scope === 'world') return
  const found = getRegion(term)
  if (found && found.id !== 'world' && (!region || region === found.id)) return found
}

// A region already has representative places in the theme directory. Show a
// few different cities before offering the full regional catalog.
export function regionPreview(atlas: ThemeAtlas, ids: Set<string>, region: Region, category?: PlaceCategory) {
  const places = [...ids].map(id => atlas.places[id]).filter(area =>
    placeRegion(area)?.id === region.id && (!category || getCategories(area).includes(category)))
  places.sort((a, b) => placeRank(a) - placeRank(b))
  const cities = new Set<string>()
  const first: ScenicArea[] = [], rest: ScenicArea[] = []
  for (const area of places) {
    const group = !area.city_zh || cities.has(area.city_zh) ? rest : first
    group.push(area)
    cities.add(area.city_zh)
  }
  const sameName = places.find(p => p.city_zh && p.city_zh !== region.name_zh &&
    p.city_zh.replace(/市$/, '') === shortProvince(region.name_zh))
  return { areas: [...first, ...rest].slice(0, 5), sameName }
}

export { groupNearbyNames } from './nearby-names.ts'

export function rankPlaceSuggestions(term: string, areas: ScenicArea[], exact: SearchCard[], region: string, city?: CityScope, mode: DiscoveryMode = 'travel', favorites?: Set<string>, cityLoading = false, category?: PlaceCategory): ScenicArea[] {
  if (!normalizeSearch(term)) return []
  const candidates = new Map<string, { area: ScenicArea; rank: number }>()
  for (const card of exact) {
    if (region && card[3] !== region) continue
    if (city && cityLoading && (card[3] !== city.region || card[4] !== city.city)) continue
    const area = previewFromCard(card)
    if (category && !getCategories(area).includes(category)) continue
    candidates.set(area.slug, { area, rank: searchResultRank(area, term, card[8], true) })
  }
  // A partial city may contain only a low-ranking namesake. Its position
  // changes when the package containing the designated site arrives.
  for (const area of city && cityLoading ? [] : searchPlaces(areas, term, category ? { category, grade: '', scope: '' } : undefined)) {
    if (region && placeRegion(area)?.id !== region) continue
    if (city && (city.city !== area.city_zh || city.region !== placeRegion(area)?.id)) continue
    if (!visibleInDiscovery(area, mode, term, favorites?.has(area.slug))) continue
    candidates.set(area.slug, { area, rank: searchResultRank(area, term) })
  }
  const ranked = [...candidates.values()].sort((a, b) => a.rank - b.rank || collator.compare(a.area.name_zh, b.area.name_zh) || a.area.slug.localeCompare(b.area.slug))
    .map(row => row.area)
  return preferLocalSearchResult(ranked, term).slice(0, 5)
}
