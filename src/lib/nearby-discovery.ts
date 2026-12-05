import outingData from '../data/outing-groups.json' with { type: 'json' }
import { distanceKm, getCategories, getScope, hasVerifiedPosition, normalizeSearch, placeRank, subtypeName, type ScenicArea } from './scenic.ts'
import { isTravelPlace } from './discovery.ts'
import { t, type Language } from './i18n.ts'

export type NearbyPlace = ScenicArea & { distance_km: number }
export type Interest = 'walk' | 'museum' | 'heritage'
export interface NearbyView {
  radius?: import('./geo.ts').NearbyRadius
  latitude: number
  longitude: number
  interest?: Interest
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

export function nearbyLine(area: ScenicArea, language: Language) {
  const description = pickById.get(area.slug)?.line[language] || area[`description_${language}`]
  if (description) return description
  const kind = subtypeName(area, language) || t(language, getCategories(area)[0])
  if (visitorInformation(area)) {
    return t(language, 'nearbyWithGuide', { kind })
  }
  return kind + ' · ' + t(language, 'missingVisitorSummary')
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

function eligibleOuting(place: ScenicArea, kind: Interest | undefined) {
  if (!hasVerifiedPosition(place) || place.duplicate_of || place.trail_kind === 'segment' ||
      ['private', 'no'].includes(place.access ?? '') || getScope(place) === 'trail') return false
  if (pickById.has(place.slug)) return true
  return isTravelPlace(place) && (getScope(place) === 'site' || kind === 'museum' ||
    kind === 'heritage' || !!place.grade || visitorInformation(place))
}

function chooseOutings<T extends ScenicArea>(candidates: Candidate<T>[], limit: number, interest?: Interest, spreadCities = false) {
  const sorted = candidates.filter(row => !interest || row.interest === interest)
    .sort((a, b) => a.priority - b.priority || a.score - b.score || a.place.slug.localeCompare(b.place.slug))
  const chosen: T[] = []
  const groups = new Set<string>()
  const kinds = new Set<string>()
  const cities = new Set<string>()
  for (const priority of new Set(sorted.map(row => row.priority))) {
    const tier = sorted.filter(row => row.priority === priority)
    const passes = spreadCities ? ['city-and-type', 'city', 'type', 'any'] : ['type', 'any']
    for (const pass of passes) {
      for (const { place, kind } of tier) {
        const id = outingKey(place)
        if (groups.has(id)) continue
        if ((pass === 'type' || pass === 'city-and-type') && kinds.has(kind)) continue
        if ((pass === 'city' || pass === 'city-and-type') && cities.has(place.city_zh)) continue
        if (chosen.some(other => bilingualDuplicate(other, place))) continue
        chosen.push(place)
        groups.add(id)
        cities.add(place.city_zh)
        kinds.add(kind)
        if (chosen.length === limit) return chosen
      }
    }
  }
  return chosen
}

export function regionalOutings(places: ScenicArea[], language: Language, spreadCities = false) {
  const candidates: Candidate<ScenicArea>[] = []
  for (const place of places) {
    const interest = interestOf(place)
    const pick = pickById.get(place.slug)
    if (!eligibleOuting(place, interest) || pick?.parent ||
        ['peak', 'viewpoint', 'pavilion', 'trailhead', 'saddle'].includes(place.subtype ?? '')) continue
    // A mapped object can carry an encyclopedia link without being a separate outing.
    if (!pick && getScope(place) === 'spot' && place.subtype === 'attraction' && !interest &&
        !place.grade && !Object.values(place.guide_links ?? {}).some(link => link?.kind === 'travelGuide' || link?.kind === 'officialInfo')) continue
    const summary = pick?.line[language] || place[`description_${language}`]
    // Short source glosses such as “庭园” repeat the category on the card.
    const hasOverview = !!summary && summary.trim().length >= (language === 'zh' ? 12 : 45)
    const priority = hasOverview ? 0 : visitorInformation(place) || place.grade ? 1 : 2
    candidates.push({ place, interest, kind: getCategories(place)[0], priority, score: placeRank(place) })
  }
  return {
    interests: new Set(candidates.map(candidate => candidate.interest)),
    select: (interest?: Interest) => chooseOutings(candidates, 8, interest, spreadCities),
  }
}

export function recommendNearby(places: NearbyPlace[], interest?: Interest, selected?: ScenicArea) {
  const selectedGroup = selected && pickById.get(selected.slug)
  const candidates: Candidate<NearbyPlace>[] = []
  for (const place of places) {
    const kind = interestOf(place)
    if (!eligibleOuting(place, kind)) continue
    if (selected && (outingKey(selected) === outingKey(place) || bilingualDuplicate(selected, place))) continue
    const pick = pickById.get(place.slug)
    if (selectedGroup && (selectedGroup === pick || pick?.parent === selectedGroup.ids[0])) continue
    if (!interest && (pick?.parent || (!place.grade && ['peak', 'viewpoint', 'pavilion', 'trailhead', 'saddle'].includes(place.subtype ?? '')))) continue
    const rank = pick ? pick.ids.indexOf(place.slug) * 12 + (pick.parent ? 50 : 0) : placeRank(place)
    candidates.push({ place, interest: kind, kind: kind ?? getCategories(place)[0], priority: pick ? 0 : 1, score: rank + place.distance_km * 3 })
  }
  return chooseOutings(candidates, 5, interest)
}
