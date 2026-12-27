import type { FeatureCollection, Point } from 'geojson'
import type { Language } from './i18n.ts'
import { countryLabels, getRegion, regionName, shortCity, shortProvince } from './regions.ts'

export { shortProvince } from './regions.ts'

import type { ScenicArea, MapBounds, GuideLink } from './place-types.ts'
import { getScope, placeFilterMask, selectedFilterMask, type PlaceFilters } from './place-filters.ts'
export { getCategories, getScope, matchesGrade } from './place-filters.ts'
export * from './place-types.ts'

export { FAVORITES_KEY, readFavorites } from './favorites.ts'

import { placeRank, sortByRank } from './place-rank.ts'
export { featuredNames, placeRank, sortAreas } from './place-rank.ts'

// Fold spelling only for lookup. Keep source names and editorial labels intact.
import { normalizeSearch, normalizedPlaceNames, titleAfterLocation } from './search-normalize.ts'
export { normalizeSearch, normalizeSearchSpelling } from './search-normalize.ts'

interface SearchTerms { words: string[]; compact: string }
interface SearchLocations { id: number; names: string[]; regional: Set<string>; fullDistrict?: string; englishDistrict?: string[]; mask: Int32Array }
interface LocalTerms { remaining: string[]; qualified: SearchTerms[]; explicitLocation: boolean; districtQuery: boolean }
interface SearchQuery extends SearchTerms { local: LocalTerms[] }
interface SearchIndex { names: string; locations: SearchLocations }
const searchCache = new WeakMap<ScenicArea, SearchIndex>()
interface SearchBatch { indexes: SearchIndex[]; masks: Int32Array; filters: Int32Array }
const catalogIndexes = new WeakMap<readonly ScenicArea[], SearchBatch[]>()
interface LocationEntry extends SearchLocations {
  country: string; province: string; provinceEn: string; city: string; cityEn?: string; district?: string; districtEn?: string
  next?: LocationEntry
}
let locationCount = 0
const locationCache = new Map<string, LocationEntry>()
const queryCache = new Map<string, SearchQuery>()
let activeQuery: string | undefined
let activeTerms: SearchQuery

function searchQuery(query: string): SearchQuery {
  if (query === activeQuery) return activeTerms
  let terms = queryCache.get(query)
  if (!terms) {
    const words = query.trim().split(/\s+/).map(normalizeSearch).filter(Boolean)
    terms = { words, compact: words.join(''), local: [] }
    queryCache.set(query, terms)
    if (queryCache.size > 8) queryCache.delete(queryCache.keys().next().value!)
  }
  activeQuery = query
  activeTerms = terms
  return terms
}

// Each row carries three 32-bit character sets, one for ASCII spellings and
// two for the low six bits of other UTF-16 code units. A collision only lets
// an extra candidate through. The full matcher still decides every hit.
function addCharacters(mask: Int32Array, offset: number, text: string) {
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    const slot = code < 128 ? 0 : 1 + ((code >>> 5) & 1)
    mask[offset + slot] |= 1 << (code & 31)
  }
}

function searchIndex(area: ScenicArea, preparedNames?: string): SearchIndex {
  let index = searchCache.get(area)
  if (index) return index
  // Look up an existing name instead of building a six-field string for every
  // place. District names repeat across China, so check all fields before
  // sharing terms. Each distinct location needs its own query cache slot.
  const country = area.country_codes?.join(',') ?? ''
  const key = area.district_zh || area.city_zh || area.province_zh
  const first = locationCache.get(key)
  let locations = first
  while (locations && (locations.city !== area.city_zh || locations.province !== area.province_zh ||
      locations.district !== area.district_zh || locations.districtEn !== area.district_en || locations.cityEn !== area.city_en ||
      locations.provinceEn !== area.province_en || locations.country !== country)) {
    locations = locations.next
  }
  if (!locations) {
    const region = getRegion(area.province_zh)
    const city = shortCity(area.city_zh)
    const district = (area.district_zh ?? '').replace(/[区區县縣乡鄉镇鎮]$/, '')
    const regional = new Set([
      ...countryLabels(area.country_codes, 'zh'), ...countryLabels(area.country_codes, 'en'),
      area.province_zh, shortProvince(area.province_zh), area.province_en,
      area.city_zh, city, area.city_en ?? '',
      ...(region ? [region.name_zh, shortProvince(region.name_zh), region.name_en, region.pinyin, ...region.aliases] : []),
    ].map(normalizeSearch).filter(name => name.length >= 2))
    const districtName = normalizeSearch(area.district_zh ?? '')
    const fullDistrict = /[区县市旗乡镇]$/.test(districtName) ? districtName : undefined
    const englishDistrict = area.district_en ? [area.district_en, area.district_en.replace(/ (?:District|Township|Town|City)$/i, '')]
      .map(normalizeSearch).filter(name => name.length >= 2) : undefined
    const districtNames = [districtName, normalizeSearch(district), ...(englishDistrict ?? [])]
    const names = [...new Set([...regional, ...districtNames.filter(name => name.length >= 2)])].sort((a, b) => b.length - a.length)
    const mask = new Int32Array(3)
    for (const name of names) addCharacters(mask, 0, name)
    locations = { id: locationCount++, regional, names, mask, fullDistrict, country, province: area.province_zh, provinceEn: area.province_en,
      city: area.city_zh, cityEn: area.city_en, district: area.district_zh, districtEn: area.district_en, englishDistrict, next: first }
    locationCache.set(key, locations)
  }
  index = { names: preparedNames ?? normalizedPlaceNames(area), locations }
  searchCache.set(area, index)
  return index
}

function indexBatch(areas: readonly ScenicArea[], names?: string[]): SearchBatch {
  const filters = new Int32Array(areas.length)
  const masks = new Int32Array(areas.length * 3)
  const indexes = areas.map((area, i) => {
    const index = searchIndex(area, names?.[i])
    filters[i] = placeFilterMask(area)
    // Joined searches such as 杭州西湖 can use both location and name fields.
    masks.set(index.locations.mask, i * 3)
    addCharacters(masks, i * 3, index.names)
    return index
  })
  return { indexes, masks, filters }
}

export function prepareSearchIndex(areas: readonly ScenicArea[], names?: string[]): void {
  if (!catalogIndexes.has(areas)) catalogIndexes.set(areas, [indexBatch(areas, names)])
}

// Build alongside each incoming worker message. Resetting the staged rows
// after a rejected cache read also discards the corresponding index batches.
export function appendSearchBatch(staged: ScenicArea[], rows: ScenicArea[], names?: string[]) {
  const batches = staged.length ? catalogIndexes.get(staged) ?? [indexBatch(staged)] : []
  batches.push(indexBatch(rows, names))
  staged.push(...rows)
  catalogIndexes.set(staged, batches)
}

function localNameTerms(query: SearchQuery, locations: SearchLocations): LocalTerms {
  const cached = query.local[locations.id]
  if (cached) return cached
  let start = 0
  let end = query.compact.length
  let districtQuery = false
  let explicitLocation = false
  let bareDistrict = false
  const terms: SearchTerms[] = []
  // Accept both "杭州西湖" and "西湖 杭州", including full administrative
  // names. Only recorded locations are removed; no city is inferred from a name.
  while (start < end) {
    const prefix = locations.names.find(name => name.length <= end - start && query.compact.startsWith(name, start))
    const suffix = locations.names.find(name => name.length <= end - start && query.compact.startsWith(name, end - name.length))
    // A district can share the sought name (西湖区 / 西湖). Prefer removing
    // a recorded city/province on the other edge before swallowing that name.
    if (!prefix && !suffix) break
    const fromEnd = suffix && (!prefix || (!locations.regional.has(prefix) && locations.regional.has(suffix)))
    const part = fromEnd ? suffix : prefix!
    if (fromEnd) end -= part.length
    else start += part.length
    const district = part === locations.fullDistrict || !!locations.englishDistrict?.includes(part)
    explicitLocation ||= locations.regional.has(part) || district
    if (start === end) {
      // 杭州西湖区 asks for the whole district. 杭州西湖 still asks for a
      // landmark, and a district-only match must not count as an exact name.
      districtQuery = district
      bareDistrict = !districtQuery && !locations.regional.has(part) && !!terms.length
      break
    }
    // 朝阳区 is a district, not a place containing 区 anywhere in 朝阳市.
    if (end - start === 1 && /[区县市旗乡镇]/.test(query.compact[start])) break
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
  // The same words match the same city and district across thousands of
  // places. Check those once per query, leaving just the name for each row.
  // "District" in another district must not turn an unrelated park named
  // Xinyi into a match for the complete phrase "Xinyi District".
  // Keep the bare landmark when it is separated by a space, too. Otherwise
  // 杭州 西湖 would match every garden in 西湖区 while 杭州西湖 would not.
  const remaining = districtQuery ? [] : bareDistrict ? terms[terms.length - 1].words : query.words.filter(word =>
    !locations.names.some(name => name.includes(word) && (name === word || !/^..+[区县市旗乡镇]$/.test(word)) &&
      (!locations.englishDistrict?.includes(name) || query.compact.includes(name))))
  const result = { remaining, qualified: terms, explicitLocation, districtQuery }
  query.local[locations.id] = result
  return result
}

function matchesTerms(index: SearchIndex, terms: SearchQuery): boolean {
  const { remaining, qualified } = localNameTerms(terms, index.locations)
  if (includesWords(index.names, remaining)) return true
  for (const local of qualified) if (includesWords(index.names, local.words)) return true
  return false
}

export function matchesSearch(area: ScenicArea, query: string): boolean {
  const terms = searchQuery(query)
  return !terms.words.length || matchesTerms(searchIndex(area), terms)
}

// National and city catalogs are immutable. Keep their index references in
// source order to avoid one WeakMap lookup per place on every keystroke.
export function searchPlaces(areas: ScenicArea[], query: string, criteria?: PlaceFilters): ScenicArea[] {
  const terms = searchQuery(query)
  const selected = criteria ? selectedFilterMask(criteria) : 0
  const hasWords = terms.words.length > 0
  if (!hasWords && !selected) return areas
  // Small catalogs and first-paint previews do not need a text index just
  // because a filter is selected.
  if (!hasWords && !catalogIndexes.has(areas)) return areas.filter(area => (placeFilterMask(area) & selected) === selected)
  prepareSearchIndex(areas)
  const required = new Int32Array(3)
  addCharacters(required, 0, terms.compact)
  const [ascii, low, high] = required
  const matches: ScenicArea[] = []
  let offset = 0
  for (const { indexes, masks, filters } of catalogIndexes.get(areas)!) {
    for (let n = 0, i = 0; n < indexes.length; n++, i += 3) {
      if (selected && (filters[n] & selected) !== selected) continue
      if ((masks[i] & ascii) !== ascii || (masks[i + 1] & low) !== low || (masks[i + 2] & high) !== high) continue
      if (!hasWords || matchesTerms(indexes[n], terms)) matches.push(areas[offset + n])
    }
    offset += indexes.length
  }
  return matches
}

// Reuse the same knowledge of regional prefixes and suffixes as ranking.
export function hasLocationQualifier(area: ScenicArea, query: string) {
  const { explicitLocation, qualified } = localNameTerms(searchQuery(query), searchIndex(area).locations)
  return explicitLocation && qualified.some(term => term.compact.length >= 2)
}

export function matchesExactSearchName(area: ScenicArea, query: string): boolean {
  const terms = searchQuery(query)
  if (!terms.compact) return false
  const index = searchIndex(area)
  if (index.names.includes(`\0${terms.compact}\0`)) return true
  for (const local of localNameTerms(terms, index.locations).qualified) if (index.names.includes(`\0${local.compact}\0`)) return true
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
  const { qualified: localTerms, explicitLocation, districtQuery } = localNameTerms(terms, index.locations)
  let nameRank = exact ? 0 : nameMatchRank(index.names, terms)
  if (nameRank === 2 && terms.compact.length >= 2 && titleAfterLocation(area)?.startsWith(terms.compact)) nameRank = 1
  // A city may be part of the venue name. For 成都大熊猫, let a documented
  // 成都大熊猫… entry compete with 大熊猫… exhibits on the same prefix tier.
  // A bare district such as 南浔 in 南浔古镇 may be part of the name. A
  // scenic entry without district data must still compete on equal terms.
  const offset = explicitLocation && localTerms[0]?.compact.length >= 2 ? 0 : 1
  const directRank = nameRank * 2 + offset
  // A whole city or country outranks an unrelated substring, e.g. Paris
  // before "The Parisian Macao". Exact place names still take precedence.
  let localRank = districtQuery || index.locations.regional.has(terms.compact) ? 2 : 9
  for (const local of localTerms) {
    let match = nameMatchRank(index.names, local)
    if (explicitLocation && /^(?:博物馆|展览馆|美术馆|图书馆|公园|动物园|植物园|科技馆|museum|park|zoo)$/.test(local.compact)) {
      // 武汉博物馆 can be a full title, even in 湖北省武汉市博物馆.
      // A row called only 博物馆 should not outrank a named local venue.
      if (match === 0 && index.names.startsWith('\0' + local.compact + '\0')) match = 3
      const city = normalizeSearch(shortCity(area.city_zh))
      if (city && terms.compact.includes(city) && index.names.startsWith('\0' + city + local.compact + '\0')) match = 0
    }
    localRank = Math.min(localRank, match * 2 + offset)
  }
  // When evidence ties, prefer the actual title (昆明湖) over an alias
  // of another site (滇池). Keep the alias and its place in the results.
  const alias = (nameRank === 0 || localRank === 0) && !index.names.startsWith('\0' + terms.compact + '\0')
  return Math.min(directRank, localRank) * 10000 + rank + Number(alias)
}

// A city plus a partial landmark name can also be the exact name of a
// distant venue. Promote the best local hit while preserving the alternatives.
export function preferLocalSearchResult(sorted: ScenicArea[], query: string): ScenicArea[] {
  const terms = searchQuery(query)
  const index = sorted.findIndex((area, position) => {
    const item = searchIndex(area)
    const { explicitLocation, qualified } = localNameTerms(terms, item.locations)
    // Keep a full local district landmark such as 朝阳公园 ahead of a
    // partial park match from an identically named city (朝阳市).
    if (position === 0 && ((qualified.length && nameMatchRank(item.names, terms) === 0) ||
      (terms.compact.endsWith('公园') && normalizeSearch(area.name_zh) === terms.compact))) return true
    // A single remaining character is weak evidence: 千佛山 can split
    // into 千 and 佛山, but that should not promote 千灯湖公园 in Foshan.
    return explicitLocation && qualified.some(local => local.compact.length >= 2 && nameMatchRank(item.names, local) <= 2)
  })
  if (index <= 0) return sorted
  const [local] = sorted.splice(index, 1)
  sorted.unshift(local)
  return sorted
}

export function sortSearchResults(areas: ScenicArea[], query: string): ScenicArea[] {
  const sorted = sortByRank(areas, area => searchResultRank(area, query), true)
  return preferLocalSearchResult(sorted, query)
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

export function locationWithDistrict(area: ScenicArea, language: Language): string {
  const location = locationName(area, language)
  const district = language === 'zh' ? area.district_zh : area.district_en
  const city = language === 'zh' ? area.city_zh : area.city_en
  return district && district !== city ? [location, district].filter(Boolean).join(' · ') : location
}

export function positionLabel(area: ScenicArea) {
  if (!hasVerifiedPosition(area)) return 'coordinatePending'
  if (area.trail_kind === 'segment') return 'segmentPreview'
  if (getScope(area) === 'trail') return 'routePreview'
  return 'representativePoint'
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

import { hasVerifiedPosition, inBounds, viewportCandidates } from './geo.ts'
export { hasVerifiedPosition, inBounds, distanceKm, nearbyPlaces } from './geo.ts'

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

export { ratingSourceUrl } from './rating-subject.ts'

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
  for (const area of viewportCandidates(areas, bounds, selectedSlug)) {
    if (!hasVerifiedPosition(area)) continue
    if (bounds && !inBounds(area, bounds) && area.slug !== selectedSlug) continue
    const sin = Math.sin(area.latitude * Math.PI / 180)
    const x = (area.longitude + 180) / 360 * size
    const y = (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * size
    const key = areas.length <= 8 || zoom >= 15 || area.slug === selectedSlug || favorites.has(area.slug) ? area.slug : `${Math.floor(x / cellSize)}:${Math.floor(y / cellSize)}`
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
