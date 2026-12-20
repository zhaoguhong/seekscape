import { REGIONS, getRegion } from '../../src/lib/regions.ts'

const columns = ['slug', 'name_zh', 'name_en', 'region_id', 'city_zh', 'city_en',
  'latitude', 'longitude', 'category', 'scope', 'subtype', 'pinyin', 'district_zh',
  'aliases', 'name_en_source', 'has_guide']
const summaryFields = ['slug', 'name_zh', 'name_en', 'pinyin', 'province_zh', 'province_en',
  'city_zh', 'city_en', 'grade', 'latitude', 'longitude', 'coordinate_source', 'profile_url',
  'guide_url', 'categories', 'subtype', 'scope', 'source_id', 'name_en_source', 'district_zh', 'district_en', 'aliases']

// The import and the offline restore must produce the same ordered rows and region files.
export function* osmViews(places) {
  const rows = places.map(p => [p.slug, p.name_zh, p.name_en, getRegion(p.province_zh).id,
    p.city_zh, p.city_en, p.latitude, p.longitude, p.categories[0], p.scope, p.subtype,
    p.pinyin, p.district_zh || '', p.aliases || [], p.name_en_source, !!p.guide_links])
  // Keep the original row layout. A compact dictionary may share a label
  // only when it reconstructs every source row, including missing labels.
  const districts = Object.create(null)
  for (const [i, place] of places.entries()) {
    if (!place.district_en) continue
    const cities = districts[rows[i][3]] ??= Object.create(null)
    const names = cities[place.city_zh] ??= Object.create(null)
    names[place.district_zh] = place.district_en
  }
  for (const [i, place] of places.entries()) {
    const name = districts[rows[i][3]]?.[place.city_zh]?.[place.district_zh]
    if (name !== place.district_en) throw Error('Ambiguous district label for ' + place.slug)
  }
  yield ['osm-index.json', { version: 1, columns, rows, ...(Object.keys(districts).length > 0 && { districts }) }]
  for (const region of REGIONS) {
    const details = Object.fromEntries(places.filter(p => p.province_zh === region.name_zh).map(p => {
      const extra = { ...p }
      for (const key of summaryFields) delete extra[key]
      return [p.slug, extra]
    }))
    yield [`osm-details/${region.id}.json`, details]
  }
}
