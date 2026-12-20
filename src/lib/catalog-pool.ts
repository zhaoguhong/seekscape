import type { PlaceCategory, ScenicArea } from './place-types.ts'

// A worker message owns fresh structured clones. Share only equal values
// before publishing these immutable rows. Keep the tables local to one load,
// never in the saved data or the IndexedDB records.
export function createCatalogPool() {
  const strings = new Map<string, string>()
  const categories = new Map<PlaceCategory, PlaceCategory[]>()
  const noAliases: string[] = []
  Object.freeze(noAliases)

  function intern<T extends string>(value: T): T {
    const known = strings.get(value)
    if (known !== undefined) return known as T
    strings.set(value, value)
    return value
  }

  return (rows: ScenicArea[]) => {
    for (const area of rows) {
      area.province_zh = intern(area.province_zh)
      area.province_en = intern(area.province_en)
      area.city_zh = intern(area.city_zh)
      if (area.city_en) area.city_en = intern(area.city_en)
      if (area.district_zh) area.district_zh = intern(area.district_zh)
      if (area.district_en) area.district_en = intern(area.district_en)
      area.coordinate_source = intern(area.coordinate_source)
      if (area.source_id) area.source_id = intern(area.source_id)
      if (area.subtype) area.subtype = intern(area.subtype)
      if (area.scope) area.scope = intern(area.scope)
      if (area.name_en_source) area.name_en_source = intern(area.name_en_source)
      if (area.aliases?.length === 0) area.aliases = noAliases
      if (area.categories?.length === 1) {
        const key = area.categories[0]
        const known = categories.get(key)
        if (known) area.categories = known
        else {
          Object.freeze(area.categories)
          categories.set(key, area.categories)
        }
      }
    }
  }
}
