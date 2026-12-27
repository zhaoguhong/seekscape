import outingData from '../data/outing-groups.json' with { type: 'json' }
import { distanceKm, getCategories, getScope, hasVerifiedPosition, normalizeSearch, placeRank, subtypeName, type PlaceCategory, type ScenicArea } from './scenic.ts'
import { isTravelPlace } from './discovery.ts'
import { t, type Language } from './i18n.ts'

export type NearbyPlace = ScenicArea & { distance_km: number }
export type Interest = 'walk' | 'museum' | 'heritage'
export interface NearbyView {
  accuracy?: number
  radius?: import('./geo.ts').NearbyRadius
  latitude: number
  longitude: number
  interest?: Interest | 'park'
  all?: boolean
  originSlug?: string
}

interface PickInfo {
  ids: string[]
  interest: Interest
  line: Record<Language, string>
  parent?: string
  source?: string
  relationSource?: string
}
const picks = outingData.groups as PickInfo[]
const pickById = new Map(picks.flatMap(p => p.ids.map(id => [id, p] as const)))

// Wikidata descriptions often identify a feature ("river in China"). A
// theme's own text can explain what the visitor will see at that exact ID.
export function prefersThemeText(area: ScenicArea, language: Language) {
  return !pickById.has(area.slug) && (!area[`description_${language}`] || area.description_sources?.[language]?.provider === 'Wikidata')
}

export function nearbyLine(area: ScenicArea, language: Language, themeText?: string, selectedCategory?: PlaceCategory | '' | 'activity') {
  if (themeText && prefersThemeText(area, language)) return themeText
  const description = pickById.get(area.slug)?.line[language] || area[`description_${language}`]
  if (description) return description
  if (selectedCategory === 'activity') return ''
  const category = getCategories(area)[0]
  const subtype = subtypeName(area, language)
  // A filtered list already names the category. Keep specific subtypes
  // (e.g. a gallery among museums) and any actual description above.
  if (category === selectedCategory && (!subtype || area.subtype === category)) return ''
  const kind = subtype || t(language, category)
  if (visitorInformation(area)) {
    return t(language, 'nearbyWithGuide', { kind })
  }
  return kind === t(language, category) ? '' : kind
}

function visitorInformation(area: ScenicArea) {
  return area.has_guide || Object.values(area.guide_links ?? {}).some(link => link && link.kind !== 'sourceInfo')
}

function interestOf(area: ScenicArea) {
  const pick = pickById.get(area.slug)
  if (pick) return pick.interest
  const categories = getCategories(area)
  if (categories.includes('museum')) return 'museum'
  if (categories.some(c => c === 'culture' || c === 'religious')) return 'heritage'
  if (categories.some(c => ['park', 'water', 'viewpoint'].includes(c))) return 'walk'
  return undefined
}

export function outingNote(place: ScenicArea, language: Language) {
  const group = pickById.get(place.slug)
  const source = group?.source ?? group?.relationSource
  return group && source ? { text: group.line[language], source } : undefined
}

export function relationSource(place: ScenicArea) {
  return pickById.get(place.slug)?.relationSource
}

function childGroups(site: ScenicArea) {
  const primary = pickById.get(site.slug)?.ids[0]
  return primary ? picks.filter(pick => pick.parent === primary && pick.relationSource) : []
}

export function missingHighlightIds(site: ScenicArea, loaded: Map<string, ScenicArea>) {
  return childGroups(site).filter(group => !group.ids.some(id => loaded.has(id))).map(group => group.ids[0])
}

export function siteHighlights(site: ScenicArea, places: ScenicArea[]): NearbyPlace[] {
  const groups = childGroups(site)
  if (!groups.length || !hasVerifiedPosition(site)) return []
  const ids = new Set(groups.flatMap(group => group.ids))
  const byId = new Map(places.filter(place => ids.has(place.slug) && hasVerifiedPosition(place)).map(place => [place.slug, place]))
  return groups.flatMap(group => {
    const place = group.ids.map(id => byId.get(id)).find(Boolean)
    return place ? [{ ...place, distance_km: distanceKm(site, place) }] : []
  })
}

// Confirmed catalog representations of the same outing, including the mapped
// building and grounds. Keep their original records and ratings independent.
const sameOuting = new Map(outingData.equivalentIds.flatMap(ids => ids.map(id => [id, ids[0]] as const)))
function outingKey(place: ScenicArea) {
  return place.duplicate_of ?? sameOuting.get(place.slug) ?? pickById.get(place.slug)?.ids[0] ?? place.wikidata_id ?? place.slug
}

// Some sources put the English name in the primary label. Require close
// coordinates and a recorded bilingual counterpart to reconcile those rows.
function bilingualDuplicate(a: ScenicArea, b: ScenicArea) {
  if (a.province_zh !== b.province_zh || Math.abs(a.latitude - b.latitude) > .001 || Math.abs(a.longitude - b.longitude) > .001) return false
  function matches(source: ScenicArea, other: ScenicArea) {
    return source.name_en_source !== 'transliteration' && /[a-z]/i.test(source.name_en) &&
      normalizeSearch(source.name_en) === normalizeSearch(other.name_zh)
  }
  return matches(a, b) || matches(b, a)
}

interface Candidate<T extends ScenicArea> {
  place: T
  interest?: Interest
  kind: string
  score: number
  priority: number
}

function eligibleOuting(place: ScenicArea, kind: Interest | undefined, scoped = false) {
  if (!hasVerifiedPosition(place) || place.duplicate_of || place.trail_kind === 'segment' ||
      ['private', 'no'].includes(place.access ?? '') || getScope(place) === 'trail') return false
  if (pickById.has(place.slug)) return true
  return isTravelPlace(place) && (scoped || getScope(place) === 'site' || kind === 'museum' ||
    kind === 'heritage' || !!place.grade || visitorInformation(place))
}

// Give look-alike labels one slot in the regional overview only. This is
// a display rule, never a merger of records, their grades or their IDs.
function regionalName(place: ScenicArea) {
  const name = place.name_zh.replace(/湿地国家公园$/, '湿地').replace(/(?:旅游)?(?:风景名胜|风景|景)区$|(?:风景)?旅游区$/, '')
  const city = place.city_zh
  return normalizeSearch(city.endsWith('市') && name.startsWith(city) ? city.slice(0, -1) + name.slice(city.length) : name)
}

function overlapsOverview(a: ScenicArea, b: ScenicArea) {
  if (a.city_zh !== b.city_zh || a.province_zh !== b.province_zh) return false
  if (regionalName(a) === regionalName(b)) return true
  if (a.name_en && a.name_en === b.name_en &&
    (a.name_en_source === 'source' || b.name_en_source === 'source' || (a.grade && b.grade))) return true
  if (distanceKm(a, b) > 2) return false
  return a.aliases?.includes(b.name_zh) || b.aliases?.includes(a.name_zh)
}

function compareOutings(a: Candidate<ScenicArea>, b: Candidate<ScenicArea>) {
  return a.priority - b.priority || a.score - b.score || a.place.slug.localeCompare(b.place.slug)
}

function chooseOutings<T extends ScenicArea>(candidates: Candidate<T>[], limit: number, interest?: Interest, regional?: { spreadCities: boolean }) {
  const sorted = candidates.filter(row => !interest || row.interest === interest).sort(compareOutings)
  const chosen: T[] = []
  const groups = new Set<string>()
  const kinds = new Map<string, number>()
  const cities = new Set<string>()
  // First give each type one slot, then a second before filling spare
  // space. Nearby results and a specific interest keep their usual order.
  const typePasses = regional && !interest ? ['type', 'second', 'any'] : ['type', 'any']
  const passes = regional?.spreadCities ? ['city-and-type', 'city', ...typePasses] : typePasses
  for (const priority of new Set(sorted.map(row => row.priority))) {
    const tier = sorted.filter(row => row.priority === priority)
    for (const pass of passes) {
      for (const { place, kind } of tier) {
        const id = outingKey(place)
        if (groups.has(id)) continue
        if ((pass === 'type' || pass === 'city-and-type') && kinds.has(kind)) continue
        if (pass === 'second' && (kinds.get(kind) ?? 0) >= 2) continue
        if ((pass === 'city' || pass === 'city-and-type') && cities.has(place.city_zh)) continue
        if (chosen.some(other => bilingualDuplicate(other, place) || (regional && overlapsOverview(other, place)))) continue
        chosen.push(place)
        groups.add(id)
        cities.add(place.city_zh)
        kinds.set(kind, (kinds.get(kind) ?? 0) + 1)
        if (chosen.length === limit) return chosen
      }
    }
  }
  return chosen
}

// The published park category also contains zoos and amusement parks.
// Prefer literal gardens and parks when that is what the visitor asked
// for, without changing the source categories or dropping alternatives.
function categoryPriority(place: ScenicArea, category?: PlaceCategory | '') {
  if (category === 'mountain') return ['cave_entrance', 'rock', 'saddle'].includes(place.subtype || '') ? 4 : 0
  if (category !== 'park') return 0
  if (['zoo', 'theme_park', 'aquarium'].includes(place.subtype || '')) return 4
  if (place.subtype === 'garden' || /公[园園]|[园園]林|植物[园園]|花[园園]|[湿濕]地/.test(place.name_zh)) return 0
  return 2
}

// A short, category-specific list should keep all results. Use the same
// tie-breaker as the highlights without omitting peaks or secondary types.
export function categoryResults(places: ScenicArea[], category?: PlaceCategory | '') {
  return category === 'mountain' || category === 'park'
    ? [...places].sort((a, b) => categoryPriority(a, category) - categoryPriority(b, category)) : places
}

export function regionalOutings(places: ScenicArea[], _language: Language, spreadCities = false, category?: PlaceCategory | '', scoped = false) {
  const candidates: Candidate<ScenicArea>[] = []
  const fallback: Candidate<ScenicArea>[] = []
  for (const place of places) {
    const interest = interestOf(place)
    const pick = pickById.get(place.slug)
    const explicitPeak = category === 'mountain' && place.subtype === 'peak'
    if (!eligibleOuting(place, interest, scoped || explicitPeak) || pick?.parent ||
        (!explicitPeak && ['peak', 'viewpoint', 'pavilion', 'trailhead', 'saddle'].includes(place.subtype ?? ''))) continue
    // A mapped object can carry an encyclopedia link without being a separate outing.
    const guide = !!place.official_visitor_url || Object.values(place.guide_links ?? {}).some(link =>
      link?.kind === 'travelGuide' || link?.kind === 'officialInfo')
    const documented = !!pick || guide || !!place.grade
    const site = getScope(place) === 'site'
    if (!scoped && !documented && !site && place.subtype === 'attraction' && !interest) continue
    // Rank the same places in either language. Copy and venue evidence break
    // close ties within the existing 15-point grade steps.
    const summary = place.description_zh && place.description_en ? 4 : place.description_zh || place.description_en ? 2 : 0
    const venue = interest === 'museum' || place.subtype === 'zoo' || place.subtype === 'theme_park' || /景区|风景名胜区/.test(place.name_zh)
    const geographic = !documented && !place.importance && ['lake', 'ridge', 'rock', 'cave_entrance'].includes(place.subtype ?? '')
    const priority = categoryPriority(place, category) +
      (!geographic && (documented || place.importance || visitorInformation(place) || summary) ? 0 : 1)
    // Remove the encyclopedia advantage for geographic features so that
    // even a small museum or park without a guide has a chance to appear.
    const score = placeRank(place) + (geographic ? 30 : 0) - (pick || guide || place.importance ? 8 : 0) -
      summary - (venue ? 2 : Number(site))
    // A geographic or historical entry alone says little about visiting.
    // Allow one for a matching interest or a region with no other options.
    const pool = !documented && !place.importance && /水[库庫]$|碑$/.test(place.name_zh) ? fallback : candidates
    pool.push({ place, interest, kind: getCategories(place)[0], priority, score })
  }
  fallback.sort(compareOutings)
  return {
    interests: new Set([...candidates, ...fallback].map(candidate => candidate.interest)),
    matching: (interest: Interest) => [...candidates, ...fallback].filter(row => row.interest === interest).map(row => row.place),
    select: (interest?: Interest, limit = 8) => {
      const extra = interest ? fallback.find(row => row.interest === interest) : !candidates.length && fallback[0]
      return chooseOutings(extra ? [...candidates, extra] : candidates, limit, interest, { spreadCities })
    },
  }
}

export function recommendNearby(places: NearbyPlace[], interest?: NearbyView['interest'], selected?: ScenicArea, byDistance = false) {
  const selectedGroup = selected && pickById.get(selected.slug)
  const candidates: Candidate<NearbyPlace>[] = []
  for (const place of places) {
    const kind = interestOf(place)
    if (interest === 'park' && (!getCategories(place).includes('park') || categoryPriority(place, 'park') > 0)) continue
    if (interest && interest !== 'park' && kind !== interest) continue
    if (!eligibleOuting(place, kind)) continue
    if (selected && (outingKey(selected) === outingKey(place) || bilingualDuplicate(selected, place))) continue
    const pick = pickById.get(place.slug)
    if (selectedGroup && (selectedGroup === pick || pick?.parent === selectedGroup.ids[0])) continue
    if (!interest && (pick?.parent || (!place.grade && ['peak', 'viewpoint', 'pavilion', 'trailhead', 'saddle'].includes(place.subtype ?? '')))) continue
    const rank = pick ? pick.ids.indexOf(place.slug) * 12 + (pick.parent ? 50 : 0) : placeRank(place)
    candidates.push({ place, interest: kind, kind: kind ?? getCategories(place)[0], priority: pick ? 0 : 1, score: rank + place.distance_km * 3 })
  }
  // Nearby places already arrive in distance order. Keep all eligible
  // identities available when the visitor explicitly leaves the five picks.
  if (byDistance) return candidates.map(row => row.place)
  return chooseOutings(candidates, 5, interest === 'park' ? undefined : interest)
}
