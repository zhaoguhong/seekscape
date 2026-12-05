import { getRegion } from './regions.ts'
import { sortAreas } from './place-rank.ts'
import type { DatasetMetadata, PlaceCategory, PlaceScope, ScenicArea } from './place-types.ts'

export interface OsmIndex { version: number; columns: string[]; rows: (string | number | boolean | string[])[][] }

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
      guide_links: { ...area.guide_links, ...patch.guide_links } } : area
  })
  return sortAreas(applyGradeEnrichments(enriched, extras.grades))
}

export function decodeOsmIndex(index: OsmIndex): ScenicArea[] {
  if (index.version !== 1 || !Array.isArray(index.rows) || index.columns.slice(0, 15).join(',') !== 'slug,name_zh,name_en,region_id,city_zh,city_en,latitude,longitude,category,scope,subtype,pinyin,district_zh,aliases,name_en_source') throw new Error('Invalid OSM index')
  const regions = new Map([...new Set(index.rows.map((r) => r[3]))].map((id) => [id, getRegion(id as string)]))
  return index.rows.map((r) => {
    const region = regions.get(r[3])
    if (!region) throw new Error(`Unknown OSM region: ${r[3]}`)
    const slug = r[0] as string
    const type = slug[4] === 'n' ? 'node' : slug[4] === 'w' ? 'way' : 'relation'
    return { slug, name_zh: r[1] as string, name_en: r[2] as string, province_zh: region.name_zh, province_en: region.name_en,
      city_zh: r[4] as string, city_en: r[5] as string, latitude: r[6] as number, longitude: r[7] as number,
      categories: [r[8] as PlaceCategory], scope: r[9] as PlaceScope, subtype: r[10] as string,
      pinyin: r[11] as string, district_zh: r[12] as string, aliases: r[13] as string[], name_en_source: r[14] as 'source' | 'transliteration',
      has_guide: r[15] === true,
      grade: null, coordinate_source: 'openstreetmap', profile_url: '', guide_url: '', source_id: 'openstreetmap', osm_id: `${type}/${slug.slice(5)}` }
  })
}

export function applyGradeEnrichments(places: ScenicArea[], grades: Record<string, Partial<ScenicArea>>): ScenicArea[] {
  return places.map((place) => {
    const patch = grades[place.slug]
    // Rating patches only update the official designation; they never replace
    // coordinates or names and cannot turn an internal trail into a rated site.
    return patch ? { ...place, grade: patch.grade ?? place.grade, grade_snapshot: patch.grade_snapshot,
      grade_source_url: patch.grade_source_url, grade_official_name: patch.grade_official_name,
      scope: 'site' as const } : place
  })
}

