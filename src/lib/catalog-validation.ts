import { validPlaceGrade } from './rating-subject.ts'
import type { ScenicArea } from './place-types.ts'
import { placeRegion } from './regions.ts'

export function validatePlace(place: ScenicArea) {
  const error = (field: string) => { throw Error('Invalid place ' + String(place.slug) + ': ' + field) }
  if (!place.slug || typeof place.slug !== 'string' || /[\r\n]/.test(place.slug)) error('ID')
  if (typeof place.name_zh !== 'string' || !place.name_zh.trim() || typeof place.name_en !== 'string') error('name')
  if (!placeRegion(place)) error('region')
  if (place.district_en !== undefined && (!place.district_zh || typeof place.district_en !== 'string' || !place.district_en.trim())) error('district')
  if (!Number.isFinite(place.longitude) || Math.abs(place.longitude) > 180 ||
      !Number.isFinite(place.latitude) || Math.abs(place.latitude) > 90) error('coordinates')
  if (!validPlaceGrade(place)) error('grade scope, source or date')
  for (const language of ['zh', 'en'] as const) {
    const source = place.description_sources?.[language]
    if (place[`description_${language}`] &&
        (!source?.provider || !/^https?:\/\//.test(source.url))) error('description source (' + language + ')')
  }
}
