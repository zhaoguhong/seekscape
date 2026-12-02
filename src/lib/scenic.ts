import traditionalCharacters from 'opencc-js/dict/TSCharacters'
import type { FeatureCollection, Point } from 'geojson'
import type { Language } from './i18n.ts'
import { countryLabels, getRegion, regionName, shortProvince } from './regions.ts'

export { shortProvince } from './regions.ts'

export type CoordinateSource = 'wikipedia' | 'wikidata' | 'openstreetmap' | 'manual' | 'taiwan-tourism' | 'hong-kong-afcd' | 'geonames' | 'overture' | 'wikivoyage'
export const SCENIC_GRADES = ['5A', '4A', '3A', '2A', '1A'] as const
export type ScenicGrade = typeof SCENIC_GRADES[number]
export type PlaceCategory = 'attraction' | 'mountain' | 'water' | 'park' | 'culture' | 'museum' | 'hiking' | 'viewpoint' | 'religious' | 'transport'
export const PLACE_CATEGORIES: PlaceCategory[] = ['mountain', 'water', 'park', 'culture', 'museum', 'viewpoint', 'religious', 'hiking', 'attraction', 'transport']
export type PlaceScope = 'site' | 'spot' | 'trail'
export type MapBounds = [number, number, number, number]
export interface GuideLink { url: string; language: Language; provider: string; kind: 'encyclopedia' | 'travelGuide' | 'officialInfo' | 'sourceInfo' }

export interface ScenicArea {
  slug: string
  duplicate_kind?: 'garden' | 'scenic-area'
  duplicate_of?: string
  name_zh: string
  name_en: string
  pinyin: string
  country_codes?: string[]
  province_zh: string
  province_en: string
  city_zh: string
  city_en?: string
  grade: ScenicGrade | null
  latitude: number
  longitude: number
  coordinate_status?: 'unverified'
  coordinate_review_url?: string
  coordinate_source: CoordinateSource
  coordinate_source_url?: string
  coordinate_precision?: number
  profile_url: string
  guide_url: string
  categories?: PlaceCategory[]
  aliases?: string[]
  description_zh?: string
  description_en?: string
  description_sources?: Partial<Record<Language, { provider: string; url: string; license?: string; license_url?: string; translation_by?: string; source_language?: Language }>>
  guide_links?: Partial<Record<Language, GuideLink>>
  source_id?: string
  source_url?: string
  wikidata_id?: string
  importance?: number
  scope?: PlaceScope
  subtype?: string
  district_zh?: string
  osm_id?: string
  osm_ids?: string[]
  name_en_source?: 'source' | 'transliteration'
  elevation_m?: number
  length_km?: number
  trail_endpoints?: { id: string; source_url: string; start: Record<Language,string>; finish: Record<Language,string> }
  trail_kind?: 'route' | 'segment'
  segment_count?: number
  access?: string
  fee?: string
  wheelchair?: string
  grade_proposal?: { grade: ScenicGrade; date: string; url: string }
  grade_snapshot?: string | null
  grade_source_url?: string
  grade_official_name?: string
  source_snapshot?: string
  geonames_id?: string
  overture_id?: string
  has_guide?: boolean
}

export interface DatasetMetadata {
  snapshot: string | null
  count: number
  retrievedAt: string
  additionalCount?: number
  osmCount?: number
  osmSnapshot?: string
  totalCount?: number
  expansionCount?: number
  ratedOsmCount?: number
  ratingMatchCount?: number
  ratingCatalogCount?: number
  ratingSnapshots?: { province: string; date: string; matched: number; total: number }[]
  regionCounts?: Record<string, number>
  sources?: { id: string; name: string; name_en?: string; url: string; license: string; count: number; matchedCount?: number; role?: 'places' | 'ratings'; snapshot?: string }[]
}

export const FAVORITES_KEY = 'seekscape:favorites:v1'

export const featuredNames = ['西湖', '黄山', '九寨沟', '故宫', '张家界', '桂林漓江', '丽江古城', '鼓浪屿', '武夷山', '泰山', '峨眉山', '秦始皇兵马俑', '太平山', '大三巴', '日月潭', '台北101', '臺北101', '外滩', '外灘']
const nameCollator = new Intl.Collator('zh-CN')

// Fold spelling only for lookup. Keep source names and editorial labels intact.
const simplified = new Map(traditionalCharacters.split('|').map(pair => {
  const [from, to] = pair.split(' ')
  return [from, to] as const
}))
const traditional = new RegExp('[' + [...simplified.keys()].join('') + ']', 'gu')

export function normalizeSearchSpelling(value: string): string {
  return value.normalize('NFKC').toLocaleLowerCase().replace(/[\s·—\-_'’]/g, '')
}

export function normalizeSearch(value: string): string {
  return normalizeSearchSpelling(value).replace(traditional, char => simplified.get(char)!)
}

interface SearchTerms { words: string[]; compact: string }
interface SearchLocations { names: string[]; regional: Set<string> }
interface SearchQuery extends SearchTerms { local: Map<SearchLocations, SearchTerms[]> }
interface SearchIndex { fields: string; names: string; locations: SearchLocations }
const searchCache = new WeakMap<ScenicArea, SearchIndex>()
const locationCache = new Map<string, SearchLocations>()
const queryCache = new Map<string, SearchQuery>()
let activeQuery: string | undefined
let activeTerms: SearchQuery

function searchQuery(query: string): SearchQuery {
  if (query === activeQuery) return activeTerms
  let terms = queryCache.get(query)
  if (!terms) {
    const words = query.trim().split(/\s+/).map(normalizeSearch).filter(Boolean)
    terms = { words, compact: words.join(''), local: new Map() }
    queryCache.set(query, terms)
    if (queryCache.size > 8) queryCache.delete(queryCache.keys().next().value!)
  }
  activeQuery = query
  activeTerms = terms
  return terms
}

function searchIndex(area: ScenicArea): SearchIndex {
  let index = searchCache.get(area)
  if (index) return index
  const region = getRegion(area.province_zh)
  // Share location terms across records in the same city/district. Search and
  // discovery use the same index, normalized only once per immutable record.
  const locationKey = [area.country_codes?.join(','), area.province_zh, area.province_en, area.city_zh, area.city_en ?? '', area.district_zh ?? ''].join('\0')
  let locations = locationCache.get(locationKey)
  if (!locations) {
    const city = area.city_zh.replace(/市$|地区$|盟$/, '')
    const district = (area.district_zh ?? '').replace(/[区區县縣]$/, '')
    const regional = new Set([
      ...countryLabels(area.country_codes, 'zh'), ...countryLabels(area.country_codes, 'en'),
      area.province_zh, shortProvince(area.province_zh), area.province_en,
      area.city_zh, city, area.city_en ?? '',
      ...(region ? [region.name_zh, shortProvince(region.name_zh), region.name_en, region.pinyin, ...region.aliases] : []),
    ].map(normalizeSearch).filter(name => name.length >= 2))
    locations = { regional, names: [...new Set([...regional, ...[area.district_zh ?? '', district].map(normalizeSearch).filter(name => name.length >= 2)])].sort((a, b) => b.length - a.length) }
    locationCache.set(locationKey, locations)
  }
  // Separators prevent accidental matches across independent names/fields.
  const names = normalizeSearch(`\0${[area.name_zh, area.name_en, area.pinyin, ...(area.aliases ?? [])].join('\0')}\0`)
  index = { names, locations, fields: names + locations.names.join('\0') }
  searchCache.set(area, index)
  return index
}

// Warm each small catalog message before publishing the complete array. This
// keeps the first keystroke from normalizing all 200k records in one UI task.
// The caller controls batch size; the index remains weakly held and immutable.
export function prepareSearchIndex(areas: readonly ScenicArea[]): void {
  for (const area of areas) searchIndex(area)
}

function localNameTerms(query: SearchQuery, locations: SearchLocations): SearchTerms[] {
  const cached = query.local.get(locations)
  if (cached) return cached
  let start = 0
  let end = query.compact.length
  const terms: SearchTerms[] = []
  // Accept both "杭州西湖" and "西湖 杭州", including full administrative
  // names. Only recorded locations are removed; no city is inferred from a name.
  while (start < end) {
    const prefix = locations.names.find(name => name.length <= end - start && query.compact.startsWith(name, start))
    const suffix = locations.names.find(name => name.length <= end - start && query.compact.startsWith(name, end - name.length))
    // A district can share the sought name (西湖区 / 西湖). Prefer removing
    // a recorded city/province on the other edge before swallowing that name.
    if (suffix && (!prefix || (!locations.regional.has(prefix) && locations.regional.has(suffix)))) end -= suffix.length
    else if (prefix) start += prefix.length
    else break
    if (start === end) break
    const words: string[] = []
    let position = 0
    for (const word of query.words) {
      const from = Math.max(0, start - position)
      const to = Math.min(word.length, end - position)
      if (from < to) words.push(word.slice(from, to))
      position += word.length
    }
    terms.push({ words, compact: query.compact.slice(start, end) })
  }
  query.local.set(locations, terms)
  return terms
}

export function matchesSearch(area: ScenicArea, query: string): boolean {
  const terms = searchQuery(query)
  if (!terms.words.length) return true
  const index = searchIndex(area)
  if (includesWords(index.fields, terms.words)) return true
  for (const local of localNameTerms(terms, index.locations)) if (includesWords(index.names, local.words)) return true
  return false
}

export function matchesExactSearchName(area: ScenicArea, query: string): boolean {
  const terms = searchQuery(query)
  if (!terms.compact) return false
  const index = searchIndex(area)
  if (index.names.includes(`\0${terms.compact}\0`)) return true
  for (const local of localNameTerms(terms, index.locations)) if (index.names.includes(`\0${local.compact}\0`)) return true
  return false
}

function includesWords(fields: string, words: string[]): boolean {
  // A shared loop avoids allocating a predicate closure for every catalog row
  // on every keystroke, including the common one-word Chinese query.
  for (const word of words) if (!fields.includes(word)) return false
  return true
}

function nameMatchRank(names: string, terms: SearchTerms): number {
  if (!terms.compact) return 4
  if (names.includes(`\0${terms.compact}\0`)) return 0
  if (names.includes(`\0${terms.compact}`)) return 1
  if (names.includes(terms.compact)) return 2
  return includesWords(names, terms.words) ? 3 : 4
}

// Call after filtering. Compute relevance once per result, not in every sort
// comparison, and retain the established featured order for equal relevance.
export function searchResultRank(area: ScenicArea, query: string, rank = placeRank(area), exact = false): number {
  const terms = searchQuery(query)
  if (!terms.compact) return rank
  const index = searchIndex(area)
  const localTerms = localNameTerms(terms, index.locations)
  const nameRank = exact ? 0 : nameMatchRank(index.names, terms)
  // A full official name may itself include its recorded city. Treat it as
  // equally local as an exact short name after stripping that city prefix.
  const directRank = nameRank === 0 && localTerms.length ? 0 : nameRank * 2 + 1
  let localRank = 9
  for (const local of localTerms) localRank = Math.min(localRank, nameMatchRank(index.names, local) * 2)
  return Math.min(directRank, localRank) * 10000 + rank
}

// A city plus a partial landmark name can also be the exact name of a
// distant venue. Promote the best local hit while preserving the alternatives.
export function preferLocalSearchResult(sorted: ScenicArea[], query: string): ScenicArea[] {
  const terms = searchQuery(query)
  const index = sorted.findIndex(area => {
    const item = searchIndex(area)
    return localNameTerms(terms, item.locations).some(local => nameMatchRank(item.names, local) <= 2)
  })
  if (index <= 0) return sorted
  const [local] = sorted.splice(index, 1)
  sorted.unshift(local)
  return sorted
}

export function sortSearchResults(areas: ScenicArea[], query: string): ScenicArea[] {
  const ranks = new Map(areas.map(area => [area, searchResultRank(area, query)]))
  const sorted = [...areas].sort((a, b) => ranks.get(a)! - ranks.get(b)! || nameCollator.compare(a.name_zh, b.name_zh) || a.slug.localeCompare(b.slug))
  return preferLocalSearchResult(sorted, query)
}

export function placeRank(area: ScenicArea): number {
  const curated = !area.source_id || ['wikidata', 'taiwan-tourism'].includes(area.source_id) || area.grade === '5A'
  const index = curated ? featuredNames.findIndex(name => area.grade === '5A' ? area.name_zh.startsWith(name) : area.name_zh === name) : -1
  const ratedRank = area.grade ? 100 + SCENIC_GRADES.indexOf(area.grade) * 15 : 200
  return index < 0 ? ratedRank - Math.min(area.importance ?? (area.has_guide ? 15 : 0), 80) : index
}

export function sortAreas(areas: ScenicArea[]): ScenicArea[] {
  const ranks = new Map(areas.map(area => [area, placeRank(area)]))
  return [...areas].sort((a, b) => ranks.get(a)! - ranks.get(b)! || nameCollator.compare(a.name_zh, b.name_zh))
}

export function placeName(area: ScenicArea, language: Language): string {
  return language === 'en' ? area.name_en || area.name_zh : area.name_zh || area.name_en
}

export function locationName(area: ScenicArea, language: Language): string {
  const region = getRegion(area.province_zh)
  const province = area.country_codes?.length ? countryLabels(area.country_codes, language).join(' / ') : region ? regionName(region, language) : language === 'en' ? area.province_en : shortProvince(area.province_zh)
  const city = language === 'en' ? area.city_en : area.city_zh
  return city && city !== province && shortProvince(city) !== province ? `${province} · ${city}` : province
}

export function getCategories(area: ScenicArea): PlaceCategory[] {
  if (area.categories?.length) return area.categories
  const name = area.name_zh
  if (/博物|博览|博覽|美术馆|美術館|艺术馆|藝術館|纪念馆|紀念館|陈列馆|陳列館|展馆|展館|展览馆|展覽館|科技馆|科技館|科学馆|科學館/.test(name)) return ['museum']
  if (/公园|公園|湿地|濕地|乐园|樂園|动物园|動物園|水族馆|水族館|海洋世界/.test(name)) return ['park']
  if (/观景|觀景/.test(name)) return ['viewpoint']
  if (/寺|庙|廟|教堂/.test(name)) return ['religious']
  if (/古|宫|宮|陵|城|故居|遗址|遺址|塔|阁|閣|碑|祠|印社|广场|廣場/.test(name)) return ['culture']
  if (/湖|江|河|溪|涧|澗|潭|海|岛|島|泉|瀑/.test(name)) return ['water']
  if (/山|峰|岭|嶺|峡|峽|森林|草原|沟|溝/.test(name)) return ['mountain']
  return ['attraction']
}

export function getScope(area: ScenicArea): PlaceScope {
  return area.scope ?? (area.grade || getCategories(area).includes('park') ? 'site' : getCategories(area).includes('hiking') ? 'trail' : 'spot')
}

export function matchesGrade(area: ScenicArea, filter: string): boolean {
  return !filter || (filter === 'rated' ? Boolean(area.grade) : filter === 'unrated' ? !area.grade && !area.country_codes?.length : area.grade === filter)
}

const subtypeLabels: Record<string, [string, string]> = {
  station: ['地铁站', 'Metro station'],
  peak: ['山峰', 'Summit'], hill: ['山丘', 'Hill'], ridge: ['山脊', 'Ridge'], saddle: ['山口', 'Mountain pass'], valley: ['溪谷', 'Valley'],
  volcano: ['火山', 'Volcano'], cave_entrance: ['洞穴入口', 'Cave entrance'], rock: ['岩石景观', 'Rock formation'], stone: ['石景', 'Stone feature'],
  lake: ['湖泊与池塘', 'Lake or pond'], spring: ['泉', 'Spring'], hot_spring: ['温泉', 'Hot spring'], waterfall: ['瀑布', 'Waterfall'], beach: ['海滩', 'Beach'], fountain: ['喷泉', 'Fountain'],
  park: ['公园', 'Park'], garden: ['花园', 'Garden'], nature_reserve: ['自然保护地', 'Nature reserve'], zoo: ['动物园', 'Zoo'], theme_park: ['主题乐园', 'Theme park'], aquarium: ['水族馆', 'Aquarium'],
  museum: ['博物馆', 'Museum'], gallery: ['美术馆与展馆', 'Gallery'], viewpoint: ['观景点', 'Viewpoint'], heritage: ['古迹与纪念地', 'Heritage or memorial'], pavilion: ['休憩亭', 'Rest pavilion'],
  cave: ['洞穴', 'Cave'], mountain: ['山岳', 'Mountain'], range: ['山脉', 'Mountain range'], village: ['村镇景区', 'Village scenic area'], scenic_area: ['景区', 'Scenic area'], landmark: ['地标', 'Landmark'], bridge: ['桥梁', 'Bridge'], trailhead: ['步道入口或节点', 'Trail access or waypoint'],
}
export function subtypeName(area: ScenicArea, language: Language): string | undefined {
  return area.subtype && subtypeLabels[area.subtype]?.[language === 'zh' ? 0 : 1]
}

type Position = Pick<ScenicArea, 'latitude' | 'longitude' | 'coordinate_status'>

export function hasVerifiedPosition(area: Position) {
  return area.coordinate_status !== 'unverified' && Number.isFinite(area.latitude) && Math.abs(area.latitude) <= 90 && Number.isFinite(area.longitude) && Math.abs(area.longitude) <= 180
}

export function distanceKm(a: Position, b: Position): number {
  if (!hasVerifiedPosition(a) || !hasVerifiedPosition(b)) return Infinity
  const rad = Math.PI / 180
  const haversine = Math.sin((b.latitude - a.latitude) * rad / 2) ** 2 +
    Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin((b.longitude - a.longitude) * rad / 2) ** 2
  return 12742 * Math.asin(Math.min(1, Math.sqrt(haversine)))
}

export function inBounds(area: ScenicArea, bounds: MapBounds): boolean {
  return hasVerifiedPosition(area) && area.longitude >= bounds[0] && area.longitude <= bounds[2] && area.latitude >= bounds[1] && area.latitude <= bounds[3]
}

const nearbyIndexes = new WeakMap<readonly ScenicArea[], Map<number, number[]>>()

function nearbyIndex(areas: readonly ScenicArea[]): Map<number, number[]> {
  const cached = nearbyIndexes.get(areas)
  if (cached) return cached
  const cells = new Map<number, number[]>()
  for (let index = 0; index < areas.length; index++) {
    const area = areas[index]
    if (!hasVerifiedPosition(area)) continue
    // One tenth of a degree; 3601 distinct longitude cells cover the globe.
    const key = Math.floor(area.latitude * 10) * 3601 + Math.floor(area.longitude * 10)
    let cell = cells.get(key)
    if (!cell) { cell = []; cells.set(key, cell) }
    cell.push(index)
  }
  nearbyIndexes.set(areas, cells)
  return cells
}

export function nearbyPlaces(area: Position & { slug?: string; duplicate_of?: string }, areas: ScenicArea[], limit = 6): (ScenicArea & { distance_km: number })[] {
  const count = Math.max(0, Math.floor(limit))
  if (!count || !areas.length || !hasVerifiedPosition(area)) return []
  const cells = nearbyIndex(areas)
  const rad = Math.PI / 180
  const nearest: { index: number; distance: number }[] = []
  const south = Math.floor((area.latitude - .12) * 10)
  const north = Math.floor((area.latitude + .12) * 10)
  // Ten kilometres spans more longitude at northern latitudes.
  const longitudeRange = Math.min(180, .091 / Math.max(.0001, Math.cos((Math.abs(area.latitude) + .1) * rad)))
  const west = Math.floor((area.longitude - longitudeRange) * 10)
  const east = Math.floor((area.longitude + longitudeRange) * 10)
  for (let y = south; y <= north; y++) for (let x = west; x <= east; x++) {
    const cell = cells.get(y * 3601 + x)
    if (!cell) continue
    for (const index of cell) {
      const place = areas[index]
      if (place.duplicate_of || place.slug === area.slug || place.slug === area.duplicate_of) continue
      const distance = distanceKm(area, place)
      if (distance > 10) continue
      nearest.push({ index, distance })
    }
  }
  nearest.sort((a, b) => a.distance - b.distance || a.index - b.index)
  return nearest.slice(0, count).map(({ index, distance }) => ({ ...areas[index], distance_km: distance }))
}

export function readFavorites(storage: Pick<Storage, 'getItem'>): Set<string> {
  try {
    const parsed: unknown = JSON.parse(storage.getItem(FAVORITES_KEY) ?? '[]')
    if (!Array.isArray(parsed)) return new Set()
    return new Set(parsed.filter((value): value is string => typeof value === 'string' && value.length > 0))
  } catch {
    return new Set()
  }
}

export function makeGeoJSON(areas: ScenicArea[], favorites: Set<string>, language: Language = 'zh'): FeatureCollection<Point> {
  return {
    type: 'FeatureCollection',
    features: areas.filter(hasVerifiedPosition).map((area) => ({
      type: 'Feature',
      id: area.slug,
      geometry: { type: 'Point', coordinates: [area.longitude, area.latitude] },
      properties: { slug: area.slug, name: placeName(area, language), favorite: favorites.has(area.slug), rank: favorites.has(area.slug) ? -1 : placeRank(area) },
    })),
  }
}

function safeLink(value: string): string | undefined {
  try {
    const url = new URL(value)
    const domains = ['loreroutes.com', 'wikipedia.org', 'wikivoyage.org', 'wikidata.org', 'openstreetmap.org', 'geonames.org', 'explore.overturemaps.org', 'taiwan.net.tw', 'afcd.gov.hk', 'hiking.gov.hk', 'macaotourism.gov.mo', 'icm.gov.mo']
    return url.protocol === 'https:' && !url.username && !url.password && domains.some((domain) => url.hostname === domain || url.hostname.endsWith(`.${domain}`)) ? url.href : undefined
  } catch {
    return undefined
  }
}

export function chooseGuide(area: ScenicArea, language: Language): (GuideLink & { isFallback: boolean }) | undefined {
  const other = language === 'zh' ? 'en' : 'zh'
  const publisher: GuideLink | undefined = area.guide_url || area.profile_url ? { url: area.guide_url || area.profile_url, language: 'en', provider: 'Lore Routes', kind: area.guide_url ? 'travelGuide' : 'sourceInfo' } : undefined
  const candidates = [area.guide_links?.[language], ...(language === 'en' ? [publisher] : []), area.guide_links?.[other], ...(language === 'zh' ? [publisher] : [])]
  for (const link of candidates) {
    if (!link) continue
    const url = safeLink(link.url)
    if (url) return { ...link, url, isFallback: link.language !== language }
  }
  if (area.osm_id && /^(node|way|relation)\/\d+$/.test(area.osm_id)) {
    return { url: `https://www.openstreetmap.org/${area.osm_id}?locale=${language === 'zh' ? 'zh-CN' : 'en'}`, language, provider: 'OpenStreetMap', kind: 'sourceInfo', isFallback: false }
  }
  if (area.geonames_id && /^\d+$/.test(area.geonames_id)) return { url: `https://www.geonames.org/${area.geonames_id}/`, language: 'en', provider: 'GeoNames', kind: 'sourceInfo', isFallback: language !== 'en' }
  if (area.overture_id) return { url: 'https://docs.overturemaps.org/guides/places/', language: 'en', provider: 'Overture Maps', kind: 'sourceInfo', isFallback: language !== 'en' }
  return undefined
}

export function ratingSourceUrl(area: ScenicArea): string | undefined {
  try {
    const url = new URL(area.grade_source_url ?? '')
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password && url.hostname.endsWith('.gov.cn') ? url.href : undefined
  } catch { return undefined }
}

export function safeGuideUrl(area: ScenicArea): string | undefined {
  return chooseGuide(area, 'en')?.url
}

// Stable Mercator cells keep nearby markers together without chaining across a province.
// Labels are still collision-managed by the renderer; high zoom exposes individual places.
export function makeNameGroups(areas: ScenicArea[], favorites: Set<string>, language: Language, zoom: number, selectedSlug?: string, bounds?: MapBounds, includeMembers = true): FeatureCollection<Point> {
  const size = 512 * 2 ** zoom
  // Leave room for names at country/city scale; progressively reveal local detail.
  const cellSize = zoom < 7 ? 90 : zoom < 11 ? 72 : zoom < 14 ? 56 : 38
  const groups = new Map<string, { representative: ScenicArea; rank: number; count: number; bounds: MapBounds; slugs?: string[] }>()
  for (const area of areas) {
    if (!hasVerifiedPosition(area)) continue
    if (bounds && !inBounds(area, bounds) && area.slug !== selectedSlug) continue
    const sin = Math.sin(area.latitude * Math.PI / 180)
    const x = (area.longitude + 180) / 360 * size
    const y = (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * size
    const key = areas.length <= 5 || zoom >= 15 || area.slug === selectedSlug || favorites.has(area.slug) ? area.slug : `${Math.floor(x / cellSize)}:${Math.floor(y / cellSize)}`
    const rank = placeRank(area)
    const group = groups.get(key)
    if (group) {
      group.count++
      if (rank < group.rank) { group.representative = area; group.rank = rank }
      group.bounds[0] = Math.min(group.bounds[0], area.longitude)
      group.bounds[1] = Math.min(group.bounds[1], area.latitude)
      group.bounds[2] = Math.max(group.bounds[2], area.longitude)
      group.bounds[3] = Math.max(group.bounds[3], area.latitude)
      group.slugs?.push(area.slug)
    } else groups.set(key, { representative: area, rank, count: 1, bounds: [area.longitude, area.latitude, area.longitude, area.latitude], slugs: includeMembers ? [area.slug] : undefined })
  }
  return {
    type: 'FeatureCollection',
    features: [...groups.entries()].map(([key, group]) => {
      const representative = group.representative
      const name = placeName(representative, language)
      const displayName = name.length > (language === 'zh' ? 13 : 34) ? `${name.slice(0, language === 'zh' ? 12 : 33)}…` : name
      return { type: 'Feature', id: key, geometry: { type: 'Point', coordinates: [representative.longitude, representative.latitude] }, properties: {
        slug: representative.slug, name: displayName + (group.count > 1 ? ` +${group.count - 1}` : ''), count: group.count,
        slugs: group.slugs ? JSON.stringify(group.slugs) : undefined, bounds: JSON.stringify(group.bounds), favorite: favorites.has(representative.slug),
        rank: representative.slug === selectedSlug ? -2 : favorites.has(representative.slug) ? -1 : group.rank,
      } }
    }),
  }
}
