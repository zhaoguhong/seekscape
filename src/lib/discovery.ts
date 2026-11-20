import { matchesExactSearchName, type ScenicArea } from './scenic.ts'

export const DISCOVERY_KEY = 'seekscape:discovery:v1'
export type DiscoveryMode = 'travel' | 'all'
export function readDiscoveryMode(value: string | null): DiscoveryMode { return value === 'all' ? 'all' : 'travel' }

const curatedSources = new Set(['wikidata', 'taiwan-tourism', 'hong-kong-afcd', 'wikivoyage'])
const visitorTypes = new Set(['attraction', 'scenic_area', 'park', 'garden', 'theme_park', 'zoo', 'aquarium', 'museum', 'gallery', 'viewpoint', 'beach', 'waterfall'])
const eligibility = new WeakMap<ScenicArea, boolean>()

// A display policy based on recorded visitor use, not a popularity score.
// Geographic names, protected areas and worship buildings alone do not imply
// a visitor destination. Keep all source records available in detail mode.
export function isTravelPlace(area: ScenicArea): boolean {
  if (area.duplicate_of) return false
  const cached = eligibility.get(area)
  if (cached !== undefined) return cached
  const guide = area.has_guide || (area.guide_links && Object.values(area.guide_links).some(link => link && link.kind !== 'sourceInfo'))
  const curated = curatedSources.has(area.source_id ?? '')
  const mappedVisitorPlace = (area.source_id === 'openstreetmap' || area.source_id === 'overture') && visitorTypes.has(area.subtype ?? '')
  // Overture gallery/museum categories can also describe art shops and studios.
  // Require an explicit venue name for these records unless a guide/rating exists.
  const venue = area.source_id !== 'overture' || !['museum', 'gallery'].includes(area.subtype ?? '') || /博物[馆館]|美[术術][馆館]|展[览覽][馆館]|纪念[馆館]|紀念館|陈列[馆館]|陳列館|\bmuseum\b/i.test(`${area.name_zh} ${area.name_en}`)
  const result = !!(area.trail_endpoints || area.grade || guide || curated || (mappedVisitorPlace && venue))
  eligibility.set(area, result)
  return result
}

export function matchesExactPlaceName(area: ScenicArea, query: string): boolean {
  return matchesExactSearchName(area, query)
}

export function visibleInDiscovery(area: ScenicArea, mode: DiscoveryMode, query = '', saved = false): boolean {
  return mode === 'all' || saved || isTravelPlace(area) || (!area.duplicate_of && matchesExactPlaceName(area, query))
}
