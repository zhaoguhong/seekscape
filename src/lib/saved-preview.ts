import { PLACE_CATEGORIES, SCENIC_GRADES, type ScenicArea } from './scenic.ts'

const prefix = 'seekscape:saved-preview:v1:'

// Enough to render the saved card and marker while current city data is loading.
function card(place: ScenicArea): ScenicArea {
  return {
    slug: place.slug, name_zh: place.name_zh, name_en: place.name_en,
    province_zh: place.province_zh, province_en: place.province_en,
    city_zh: place.city_zh, city_en: place.city_en, pinyin: place.pinyin,
    latitude: place.latitude, longitude: place.longitude,
    grade: place.grade && SCENIC_GRADES.includes(place.grade) ? place.grade : null,
    categories: Array.isArray(place.categories) ? place.categories.filter(c => PLACE_CATEGORIES.includes(c)) : undefined,
    coordinate_source: place.coordinate_source, profile_url: '', guide_url: '',
  }
}
export function updateSavedPreview(slug: string, place?: ScenicArea) {
  try {
    if (place) localStorage.setItem(prefix + slug, JSON.stringify(card(place)))
    else localStorage.removeItem(prefix + slug)
  } catch { /* The saved ID is sufficient to reload the record. */ }
}
export function readSavedPreviews(ids: string[]) {
  const records: ScenicArea[] = []
  for (const id of ids) {
    try {
      const raw = localStorage.getItem(prefix + id)
      if (!raw) continue
      const place = JSON.parse(raw)
      if (place?.slug !== id || !Number.isFinite(place.latitude) || !Number.isFinite(place.longitude)) continue
      if (![place.name_zh, place.name_en, place.province_zh, place.province_en, place.city_zh, place.pinyin, place.coordinate_source].every(value => typeof value === 'string')) continue
      records.push(card(place))
    } catch { /* An invalid preview is replaced by the current record. */ }
  }
  return records
}
