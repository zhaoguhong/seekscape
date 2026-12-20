import { validateCatalogBatch } from './catalog-assembly.ts'
import type { ScenicArea } from './place-types.ts'

const prefix = 'seekscape:saved-preview:v1:'
const release = import.meta.env?.VITE_DATA_VERSION


// Enough to render the saved card and marker while current city data is loading.
function card(place: ScenicArea): ScenicArea {
  return {
    slug: place.slug, name_zh: place.name_zh, name_en: place.name_en,
    country_codes: place.country_codes, province_zh: place.province_zh, province_en: place.province_en,
    city_zh: place.city_zh, city_en: place.city_en, district_zh: place.district_zh, district_en: place.district_en, pinyin: place.pinyin,
    latitude: place.latitude, longitude: place.longitude,
    grade: place.grade, grade_snapshot: place.grade_snapshot, grade_source_url: place.grade_source_url,
    source_id: place.source_id, categories: place.categories, scope: place.scope, subtype: place.subtype, trail_kind: place.trail_kind,
    coordinate_status: place.coordinate_status, coordinate_source: place.coordinate_source, profile_url: '', guide_url: '',
  }
}
export function updateSavedPreview(slug: string, place?: ScenicArea) {
  try {
    if (!place) localStorage.removeItem(prefix + slug)
    else if (release) localStorage.setItem(prefix + slug, JSON.stringify({ version: release, place: card(place) }))
  } catch { /* The saved ID is sufficient to reload the record. */ }
}
export function readSavedPreviews(ids: string[]) {
  const records: ScenicArea[] = []
  for (const id of ids) {
    try {
      const raw = localStorage.getItem(prefix + id)
      if (!raw) continue
      const cached = JSON.parse(raw)
      if (!release) continue
      if (cached?.version !== release) { localStorage.removeItem(prefix + id); continue }
      const place = cached.place
      if (place?.slug !== id || !validateCatalogBatch([place], new Set())) continue
      records.push(card(place))
    } catch { /* An invalid preview is replaced by the current record. */ }
  }
  return records
}
