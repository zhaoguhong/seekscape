import { SCENIC_GRADES, type ScenicArea } from './place-types.ts'

// A translated label can narrow a seemingly exact match to a facility.
// Do not reject generic "gate" or "center" names, which may be landmarks.
const facility = /(?:售票(?:厅|处|点|窗口)|检票口|游客(?:服务)?中心|停车场|\b(?:ticket (?:office|booth|counter)|visitor(?:s|['’]s)? cent(?:er|re)|car park|parking lot))$/iu

export function namesFacility(place: { name_zh: string; name_en?: string }) {
  return [place.name_zh, place.name_en].some(name => name && facility.test(name.normalize('NFKC').trim()))
}

// Check the original object before a verified designation promotes its scope.
// These are the internal features excluded by the editorial matching rules.
const excludedGradeTypes = new Set(['peak', 'mountain', 'range', 'hill', 'ridge', 'saddle', 'pavilion', 'viewpoint',
  'spring', 'waterfall', 'lake', 'cave_entrance', 'trailhead'])
export function canReceiveGrade(place: ScenicArea) {
  return place.scope !== 'trail' && !place.trail_kind && !place.categories?.includes('hiking') &&
    !excludedGradeTypes.has(place.subtype ?? '')
}

export function ratingSourceUrl(area: ScenicArea): string | undefined {
  if (typeof area.grade_source_url !== 'string') return
  try {
    const url = new URL(area.grade_source_url)
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password && url.hostname.endsWith('.gov.cn') ? url.href : undefined
  } catch { return undefined }
}

// Some rosters record only the month. Validate that precision without
// substituting a made-up day in the record or its presentation.
function validSnapshot(value: string | null | undefined): boolean {
  if (typeof value !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])(?:-\d{2})?$/.test(value)) return false
  if (value.length === 7) return true
  const date = new Date(value)
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}

// Release validation, cached rows and city files share the same rule.
// Original 5A records without a per-place link use the dated base roster.
export function validPlaceGrade(place: ScenicArea): boolean {
  if (place.grade === null) return true
  if (!SCENIC_GRADES.includes(place.grade) || !validSnapshot(place.grade_snapshot) ||
      !canReceiveGrade(place) || namesFacility(place) || (place.scope && place.scope !== 'site')) return false
  return !!ratingSourceUrl(place) || (place.grade === '5A' && !place.source_id && !place.grade_source_url)
}
