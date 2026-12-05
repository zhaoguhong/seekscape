import { SCENIC_GRADES, type ScenicArea } from './place-types.ts'
import { placeRegion } from './regions.ts'
import { ratingSourceUrl } from './scenic.ts'

export function validatePlace(place: ScenicArea) {
  const error = (field: string) => { throw Error('Invalid place ' + String(place.slug) + ': ' + field) }
  if (!place.slug || typeof place.slug !== 'string' || /[\r\n]/.test(place.slug)) error('ID')
  if (typeof place.name_zh !== 'string' || !place.name_zh.trim() || typeof place.name_en !== 'string') error('name')
  if (!placeRegion(place)) error('region')
  if (!Number.isFinite(place.longitude) || Math.abs(place.longitude) > 180 ||
      !Number.isFinite(place.latitude) || Math.abs(place.latitude) > 90) error('coordinates')
  if (place.grade && (!SCENIC_GRADES.includes(place.grade) || (place.scope && place.scope !== 'site') ||
      !place.grade_snapshot || (!ratingSourceUrl(place) && !(place.grade === '5A' && !place.source_id)))) error('grade scope, source or date')
  for (const language of ['zh', 'en'] as const) {
    const source = place.description_sources?.[language]
    if (place[`description_${language}`] &&
        (!source?.provider || !/^https?:\/\//.test(source.url))) error('description source (' + language + ')')
  }
}
