import { namesFacility } from './rating-subject.ts'
import { SCENIC_GRADES, type ScenicArea } from './place-types.ts'
import { placeRegion } from './regions.ts'
import { ratingSourceUrl } from './scenic.ts'
import { canReceiveGrade } from './catalog-assembly.ts'

// Some rosters record only the month. Validate that precision without
// substituting a made-up day in the record or its presentation.
function validSnapshot(value: string | null | undefined): boolean {
  if (!value || !/^\d{4}-(0[1-9]|1[0-2])(?:-\d{2})?$/.test(value)) return false
  if (value.length === 7) return true
  const date = new Date(value)
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}

export function validatePlace(place: ScenicArea) {
  const error = (field: string) => { throw Error('Invalid place ' + String(place.slug) + ': ' + field) }
  if (!place.slug || typeof place.slug !== 'string' || /[\r\n]/.test(place.slug)) error('ID')
  if (typeof place.name_zh !== 'string' || !place.name_zh.trim() || typeof place.name_en !== 'string') error('name')
  if (!placeRegion(place)) error('region')
  if (!Number.isFinite(place.longitude) || Math.abs(place.longitude) > 180 ||
      !Number.isFinite(place.latitude) || Math.abs(place.latitude) > 90) error('coordinates')
  if (place.grade && (!SCENIC_GRADES.includes(place.grade) || !canReceiveGrade(place) || namesFacility(place) || (place.scope && place.scope !== 'site') ||
      !validSnapshot(place.grade_snapshot) || (!ratingSourceUrl(place) && !(place.grade === '5A' && !place.source_id)))) error('grade scope, source or date')
  for (const language of ['zh', 'en'] as const) {
    const source = place.description_sources?.[language]
    if (place[`description_${language}`] &&
        (!source?.provider || !/^https?:\/\//.test(source.url))) error('description source (' + language + ')')
  }
}
