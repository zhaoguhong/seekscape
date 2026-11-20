import { getCategories, getScope, normalizeSearch, placeRank, subtypeName, type ScenicArea } from './scenic.ts'
import { isTravelPlace } from './discovery.ts'
import { t, type Language } from './i18n.ts'

export type NearbyPlace = ScenicArea & { distance_km: number }
export type Interest = 'walk' | 'museum' | 'heritage'
export interface NearbyView {
  latitude: number
  longitude: number
  interest?: Interest
  all?: boolean
  originSlug?: string
}

// Editorial display groups refer to existing catalog IDs. A lake, a scenic
// area and a viewpoint can represent one outing while retaining distinct IDs.
// West Lake landmarks: https://www.moj.gov.cn/pub/sfbgw/flfggz/flfggzdfzwgz/201006/t20100618_138397.html
interface PickInfo {
  ids: string[]
  interest: Interest
  line: Record<Language, string>
  parent?: string
}
const picks: PickInfo[] = [
  { ids: ['west-lake', 'osm-r2308774'], interest: 'walk', line: { zh: '沿苏堤看湖面与西边的群山', en: 'See the lake and western hills from Su Causeway' } },
  { ids: ['osm-n1468743791', 'osm-n4427429075'], parent: 'west-lake', interest: 'walk', line: { zh: '在长堤上看两侧湖景', en: 'See the lake on both sides of the causeway' } },
  { ids: ['osm-w975360503', 'osm-n1468743788', 'wikivoyage-75c5513a1dc218e8'], parent: 'west-lake', interest: 'walk', line: { zh: '看小瀛洲的岛上园林与湖中石塔', en: 'Explore the island garden and see the three stone pagodas' } },
  { ids: ['osm-n775019817', 'wikivoyage-f64f5527b94d5715'], parent: 'west-lake', interest: 'heritage', line: { zh: '到孤山看西泠印社的篆刻文化', en: 'Discover the seal engraving tradition on Gushan Hill' } },
  { ids: ['osm-n1218588822'], interest: 'heritage', parent: 'west-lake', line: { zh: '在飞来峰旁看灵隐寺的佛寺建筑', en: 'Explore Buddhist temple architecture beside Feilai Peak' } },
  { ids: ['overture-0c80c7dd-f6a9-4ea5-8b2b-81a70f421ce6'], interest: 'museum', line: { zh: '去浙江美术馆看艺术展览', en: 'Explore art exhibitions at Zhejiang Art Museum' } },
  { ids: ['wd-q569019', 'osm-r8281187'], interest: 'museum', line: { zh: '从丝织品认识中国丝绸文化', en: 'Discover Chinese silk culture through textiles' } },
  { ids: ['osm-w229726934'], parent: 'west-lake', interest: 'heritage', line: { zh: '在西湖南岸看雷峰塔', en: 'See Leifeng Pagoda on the southern shore' } },
  { ids: ['osm-w489075428'], interest: 'heritage', line: { zh: '走进胡雪岩故居，看杭州的传统宅院', en: 'Explore a traditional Hangzhou residence at Hu Xueyan’s former home' } },
  { ids: ['osm-w4880742'], interest: 'heritage', line: { zh: '沿河坊街看杭州老街风貌', en: 'Explore the old streetscape of Hefang Street' } },
]
const pickById = new Map(picks.flatMap(p => p.ids.map(id => [id, p] as const)))

export function nearbyLine(area: ScenicArea, language: Language) {
  const description = pickById.get(area.slug)?.line[language] || area[`description_${language}`]
  if (description) return description
  const kind = subtypeName(area, language) || t(language, getCategories(area)[0])
  if (visitorInformation(area)) {
    return t(language, 'nearbyWithGuide', { kind })
  }
  return kind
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

export function siteHighlights(site: ScenicArea, places: NearbyPlace[]) {
  const parent = pickById.get(site.slug)?.ids[0]
  if (!parent) return []
  const byId = new Map(places.map(place => [place.slug, place]))
  return picks.filter(pick => pick.parent === parent).flatMap(pick => {
    const place = pick.ids.map(id => byId.get(id)).find(Boolean)
    return place ? [place] : []
  })
}

// Confirmed catalog representations of the same outing, including the mapped
// building and grounds. Keep their original records and ratings independent.
const sameOuting = new Map([
  ...['jokhang', 'osm-r2358701', 'osm-w226201282'].map(id => [id, 'jokhang'] as const),
  ...['potala-palace', 'osm-w176772035'].map(id => [id, 'potala-palace'] as const),
])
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

export function recommendNearby(places: NearbyPlace[], interest?: Interest, selected?: ScenicArea) {
  const selectedGroup = selected && pickById.get(selected.slug)
  const candidates = places.flatMap(place => {
    const pick = pickById.get(place.slug)
    if (selected && (selected.name_zh === place.name_zh || outingKey(selected) === outingKey(place) || bilingualDuplicate(selected, place))) return []
    if (selectedGroup && (selectedGroup === pick || pick?.parent === selectedGroup.ids[0])) return []
    const kind = interestOf(place)
    if (interest && kind !== interest) return []
    if (!pick) {
      const scope = getScope(place)
      if (!isTravelPlace(place) || scope === 'trail') return []
      const venue = scope === 'site' || kind === 'museum' || kind === 'heritage'
      if (!venue && !place.grade && !visitorInformation(place)) return []
      const detail = ['peak', 'viewpoint', 'pavilion', 'trailhead'].includes(place.subtype ?? '')
      if (detail && !interest && !place.grade) return []
    }
    const rank = pick ? -150 + pick.ids.indexOf(place.slug) * 12 + (pick.parent ? 50 : 0) : placeRank(place)
    return [{ place, kind: kind ?? getCategories(place)[0], score: rank + place.distance_km * 3, group: pick?.ids[0] }]
  }).sort((a, b) => a.score - b.score || a.place.slug.localeCompare(b.place.slug))
  // Reserve variety among reviewed outings first, then use catalog candidates
  // wherever there are fewer than five local editorial choices.
  const reviewed = candidates.filter(candidate => candidate.group)
  const result: NearbyPlace[] = []
  const names = new Set<string>()
  const groups = new Set<string>()
  const kinds = new Set<string>()
  for (const [pool, diversify] of [[reviewed, true], [reviewed, false], [candidates, true], [candidates, false]] as const) {
    for (const candidate of pool) {
      const { place, kind } = candidate
      const name = normalizeSearch(place.name_zh || place.name_en)
      const identity = outingKey(place)
      if (names.has(name) || groups.has(identity) || (diversify && kinds.has(kind))) continue
      // Keep the broad overview focused on independent outings. A specific
      // interest can surface an individual landmark within a larger site.
      const parent = pickById.get(place.slug)?.parent
      if (!interest && parent && groups.has(parent)) continue
      if (result.some(other => bilingualDuplicate(other, place))) continue
      result.push(place)
      names.add(name)
      kinds.add(kind)
      groups.add(identity)
      if (result.length === 5) return result
    }
  }
  return result
}
