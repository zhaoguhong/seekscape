import { getRegion, placeRegion } from './regions.ts'
import { sortAreas } from './place-rank.ts'
import { COORDINATE_SOURCES, PLACE_CATEGORIES, type DatasetMetadata, type PlaceCategory, type PlaceScope, type ScenicArea } from './place-types.ts'
import { canReceiveGrade, validPlaceGrade } from './rating-subject.ts'
export { canReceiveGrade } from './rating-subject.ts'

export interface OsmIndex {
  version: number
  columns: string[]
  rows: (string | number | boolean | string[])[][]
  districts?: Record<string, Record<string, Record<string, string>>>
}

export interface CatalogSeed {
  world?: ScenicArea[]
  preview?: ScenicArea[]
  base: ScenicArea[]
  extra: ScenicArea[]
  enrichments: Record<string, Partial<ScenicArea>>
  metadata: DatasetMetadata
}
export interface CatalogExtras {
  index: OsmIndex
  additional: ScenicArea[]
  ratedOsm: ScenicArea[]
  grades: Record<string, Partial<ScenicArea>>
  voyage: ScenicArea[]
  voyagePatches: Record<string, Partial<ScenicArea>>
}

// Cold loads and cached batches use the same field and uniqueness checks.
export function isCompleteCatalog(areas: ScenicArea[], expectedCount?: number): boolean {
  return areas.length > 0 && (expectedCount === undefined || areas.length === expectedCount) &&
    validateCatalogBatch(areas, new Set())
}

// Keep one set across batches. Discard the entire attempt on any invalid row.
export function validateCatalogBatch(areas: ScenicArea[], ids: Set<string>): boolean {
  for (const area of areas) {
    if (!area || typeof area.slug !== 'string' || !area.slug || ids.has(area.slug) ||
        typeof area.name_zh !== 'string' || typeof area.name_en !== 'string' || typeof area.pinyin !== 'string' ||
        typeof area.province_zh !== 'string' || typeof area.province_en !== 'string' ||
        typeof area.city_zh !== 'string' || (area.city_en !== undefined && typeof area.city_en !== 'string') ||
        (area.district_zh !== undefined && typeof area.district_zh !== 'string') ||
        (area.district_en !== undefined && (typeof area.district_en !== 'string' || !area.district_zh)) ||
        (area.aliases !== undefined && (!Array.isArray(area.aliases) || !area.aliases.every(value => typeof value === 'string'))) ||
        (area.categories !== undefined && (!Array.isArray(area.categories) ||
          !area.categories.every(category => PLACE_CATEGORIES.includes(category)))) ||
        (area.scope !== undefined && area.scope !== 'site' && area.scope !== 'spot' && area.scope !== 'trail') ||
        (area.trail_kind !== undefined && area.trail_kind !== 'segment' && area.trail_kind !== 'route') ||
        !COORDINATE_SOURCES.includes(area.coordinate_source) || !validPlaceGrade(area) ||
        (area.country_codes !== undefined && (!Array.isArray(area.country_codes) ||
          !area.country_codes.every(code => typeof code === 'string' && /^[A-Z]{2}$/.test(code)))) ||
        !placeRegion(area) || (area.coordinate_status !== undefined && area.coordinate_status !== 'unverified') ||
        !Number.isFinite(area.latitude) || Math.abs(area.latitude) > 90 ||
        !Number.isFinite(area.longitude) || Math.abs(area.longitude) > 180) return false
    ids.add(area.slug)
  }
  return true
}

// Domestic importers keep their own source totals. Published catalogs combine
// them with the independently refreshed international collection.
export function withWorldCounts(metadata: DatasetMetadata, count: number): DatasetMetadata {
  return { ...metadata, totalCount: (metadata.totalCount ?? metadata.count) + count,
    sources: metadata.sources?.map(source => source.id === 'wikidata' ? { ...source, count: source.count + count } : source) }
}

export function seedPlaces(seed: CatalogSeed): ScenicArea[] {
  return [...seed.base, ...seed.extra, ...(seed.world ?? [])].map(area => {
    const result = { ...area, grade_snapshot: area.grade ? seed.metadata.snapshot ?? undefined : undefined, ...seed.enrichments[area.slug] }
    // The original Taiwan import kept the official record ID and dataset URL
    // beside its Chinese excerpt. Surface that attribution for legacy records.
    if (result.source_id === 'taiwan-tourism' && result.source_url && result.description_zh && !result.description_sources?.zh) {
      result.description_sources = { ...result.description_sources, zh: { provider: 'Taiwan Tourism Administration',
        url: result.source_url, license: 'Government Data Open License 1.0', license_url: 'https://data.gov.tw/license', source_language: 'zh' } }
    }
    return result
  })
}

export function assembleCatalog(seed: CatalogSeed, extras: CatalogExtras): ScenicArea[] {
  const places = [...seedPlaces(seed), ...decodeOsmIndex(extras.index), ...extras.additional, ...extras.ratedOsm, ...extras.voyage]
  // Only enriched places need a new object. Avoid cloning all 200k records and
  // adding an empty guide_links object to every row.
  const enriched = places.map(area => {
    const patch = extras.voyagePatches[area.slug]
    return patch ? { ...area, ...patch,
      ...(patch.description_sources && { description_sources: { ...area.description_sources, ...patch.description_sources } }),
      ...(patch.guide_links && { guide_links: { ...area.guide_links, ...patch.guide_links } }) } : area
  })
  return sortAreas(applyGradeEnrichments(enriched, extras.grades))
}

export function decodeOsmIndex(index: OsmIndex): ScenicArea[] {
  if (index.version !== 1 || !Array.isArray(index.rows) || index.columns.slice(0, 15).join(',') !== 'slug,name_zh,name_en,region_id,city_zh,city_en,latitude,longitude,category,scope,subtype,pinyin,district_zh,aliases,name_en_source') throw new Error('Invalid OSM index')
  const regions = new Map([...new Set(index.rows.map((r) => r[3]))].map((id) => [id, getRegion(id as string)]))
  // Structured clone preserves shared references within a worker message
  // and an IndexedDB record. Avoid cloning two tiny arrays per OSM point.
  const singleCategories = new Map<PlaceCategory, PlaceCategory[]>()
  const noAliases: string[] = []
  Object.freeze(noAliases)
  return index.rows.map((r) => {
    const region = regions.get(r[3])
    if (!region) throw new Error(`Unknown OSM region: ${r[3]}`)
    const slug = r[0] as string
    const type = slug[4] === 'n' ? 'node' : slug[4] === 'w' ? 'way' : 'relation'
    const category = r[8] as PlaceCategory
    let categories = singleCategories.get(category)
    if (!categories) {
      categories = [category]
      Object.freeze(categories)
      singleCategories.set(category, categories)
    }
    const aliases = Array.isArray(r[13]) && r[13].length === 0 ? noAliases : r[13] as string[]
    return { slug, name_zh: r[1] as string, name_en: r[2] as string, province_zh: region.name_zh, province_en: region.name_en,
      city_zh: r[4] as string, city_en: r[5] as string, latitude: r[6] as number, longitude: r[7] as number,
      categories, scope: r[9] as PlaceScope, subtype: r[10] as string,
      pinyin: r[11] as string, district_zh: r[12] as string, aliases, name_en_source: r[14] as 'source' | 'transliteration',
      has_guide: r[15] === true, district_en: index.districts?.[region.id]?.[r[4] as string]?.[r[12] as string],
      grade: null, coordinate_source: 'openstreetmap', profile_url: '', guide_url: '', source_id: 'openstreetmap', osm_id: `${type}/${slug.slice(5)}` }
  })
}

export function applyGradeEnrichments(places: ScenicArea[], grades: Record<string, Partial<ScenicArea>>): ScenicArea[] {
  return places.map((place) => {
    const patch = Object.hasOwn(grades, place.slug) ? grades[place.slug] : undefined
    if (patch && !canReceiveGrade(place)) throw Error('Invalid grade target: ' + place.slug)
    // Rating patches only update the official designation; they never replace
    // coordinates or names and cannot turn an internal trail into a rated site.
    return patch ? { ...place, grade: patch.grade ?? place.grade, grade_snapshot: patch.grade_snapshot,
      grade_source_url: patch.grade_source_url, grade_official_name: patch.grade_official_name,
      scope: 'site' as const } : place
  })
}

