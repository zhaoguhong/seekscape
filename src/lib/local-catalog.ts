import { nearbyBounds, type NearbyRadius } from './geo.ts'
import { normalizeSearch, distanceKm, placeRank, type DatasetMetadata, type MapBounds, type ScenicArea } from './scenic.ts'
import { getRegion, placeRegion, shortCity } from './regions.ts'
import type { TravelCounts } from './city-coverage.ts'
import type { Theme } from './themes.ts'
import type { Activity } from './place-activity.ts'
import type { PlaceCategory } from './place-types.ts'

export interface PlaceFile { file: string; count: number; bounds: MapBounds }
export interface CityFile extends PlaceFile {
  city: string; en: string; parts?: PlaceFile[]
  districts?: [name: string, english?: string][]
  travel?: TravelCounts
}
export type GuideResult = { theme: string; title: Theme['name']; label?: Theme['name']; ids: string[] }
export interface LocalDirectory {
  guides?: { queries: Record<string, number | number[]>; results: GuideResult[] }
  venueNames?: string[]
  rated?: PlaceFile
  samples?: Partial<Record<Activity | PlaceCategory, PlaceFile>>
  metadata: DatasetMetadata
  regions: Record<string, CityFile[]>
  spatial: string[]
}
export type Center = Pick<ScenicArea, 'latitude' | 'longitude'> & { radius?: NearbyRadius }
export type SpatialTile = Record<string, [longitude: number, latitude: number][]>
export function cityParts(city: CityFile): PlaceFile[] { return city.parts ?? [city] }

// Tiles contain only coordinates and references to the existing place packages.
// Their keys are public geographic cells, independent of the visitor's location.
export function spatialTile(x: number, y: number) { return 'local/v2/near-' + x + '-' + y + '.json' }
export function nearbyTiles(available: string[], center: Center) {
  const bounds = nearbyBounds(center, center.radius)
  return available.filter(tile => {
    const match = /near-(-?\d+)-(-?\d+)\.json$/.exec(tile)
    if (!match) return false
    const x = Number(match[1]), y = Number(match[2])
    return bounds.some(([w, s, e, n]) => x >= Math.floor(w) && x <= Math.floor(e) && y >= Math.floor(s) && y <= Math.floor(n))
  })
}
export function nearbyFileNames(tiles: SpatialTile[], center: Center) {
  const files = new Set<string>()
  for (const tile of tiles) for (const [file, points] of Object.entries(tile)) {
    if (!files.has(file) && points.some(([longitude, latitude]) => distanceKm(center, { longitude, latitude }) <= (center.radius ?? 10))) files.add(file)
  }
  return files
}
export interface PlaceTable { schemas: string[][]; rows: [number, ...unknown[]][] }

// Records from the same source usually have identical keys. Store those keys
// once while preserving order, nulls, nested guides and official rating fields.
export function packPlaces(places: ScenicArea[]): PlaceTable {
  const schemas: string[][] = []
  const ids = new Map<string, number>()
  const rows: PlaceTable['rows'] = []
  for (const place of places) {
    const entries = Object.entries(place).filter(([, value]) => value !== undefined)
    const keys = entries.map(([key]) => key)
    const signature = keys.join('|')
    let id = ids.get(signature)
    if (id === undefined) { id = schemas.length; schemas.push(keys); ids.set(signature, id) }
    rows.push([id, ...entries.map(([, value]) => value)])
  }
  return { schemas, rows }
}
export function unpackPlaces(table: PlaceTable): ScenicArea[] {
  return table.rows.map(([schema, ...values]) => Object.fromEntries(
    table.schemas[schema].map((key, index) => [key, values[index]])) as unknown as ScenicArea)
}
export function matchingCities(directory: LocalDirectory, query: string, region = '') {
  const spelling = normalizeSearch(query)
  if (spelling.length < 2) return []
  // Use the same folding as the name index for joined pinyin and Xi'an /
  // Xi’an. Prefer Xianyang over Xian, but preserve both cities named Suzhou.
  const matches: (CityFile & { region: string })[] = []
  let longest = 0
  for (const [id, cities] of Object.entries(directory.regions)) {
    if (region && id !== region) continue
    for (const city of cities) {
      if (!city.city) continue
      const local = normalizeSearch(shortCity(city.city))
      const english = normalizeSearch(city.en)
      const full = normalizeSearch(city.city)
      // A bare 海南 normally denotes the province, not 海南藏族自治州.
      const conflict = !region && city.city.endsWith('自治州') && getRegion(local)
      const length = Math.max(spelling.startsWith(full) ? full.length : 0,
        !conflict && local.length >= 2 && spelling.startsWith(local) ? local.length : 0,
        spelling.startsWith(english) ? english.length : 0)
      if (!length || length < longest) continue
      if (length > longest) { matches.length = 0; longest = length }
      matches.push({ ...city, region: id })
    }
  }
  return matches
}

// A saved ID or a complete search term needs only one small, deterministic shard.
export const lookupShardCount = 512
export function lookupShard(value: string, count = lookupShardCount) {
  let hash = 2166136261
  for (let i = 0; i < value.length; i++) hash = Math.imul(hash ^ value.charCodeAt(i), 16777619)
  return (hash >>> 0) % count
}
export type SearchCard = [slug: string, zh: string, en: string, region: string, city: string, englishCity: string,
  longitude: number, latitude: number, rank: number, coordinateSource: ScenicArea['coordinate_source'],
  grade: ScenicArea['grade'], file: string, coordinateStatus: 'unverified' | null,
  categories: ScenicArea['categories'] | null, subtype: string | null, scope: ScenicArea['scope'] | null,
  source: string | null, importance: number | null, guide: boolean, countries?: string[] | null, district?: string, districtEn?: string]
export function searchCard(place: ScenicArea, file = ''): SearchCard {
  const card: SearchCard = [place.slug, place.name_zh, place.name_en, placeRegion(place)!.id, place.city_zh, place.city_en || place.city_zh,
    place.longitude, place.latitude, placeRank(place), place.coordinate_source, place.grade, file, place.coordinate_status ?? null,
    place.categories ?? null, place.subtype ?? null, place.scope ?? null, place.source_id ?? null,
    place.importance ?? null, !!place.has_guide]
  // Append fields so cached v2 cards and older readers keep their original offsets.
  if (place.district_zh && place.district_zh !== place.city_zh) {
    card.push(place.country_codes ?? null, place.district_zh)
    if (place.district_en) card.push(place.district_en)
  }
  else if (place.country_codes) card.push(place.country_codes)
  return card
}

// Exact name hits carry the source fields used by result cards, sorting and
// filters. The full row is still loaded by stable ID before opening details.
export function previewFromCard(card: SearchCard): ScenicArea {
  const [slug, name_zh, name_en, regionId, city_zh, city_en, longitude, latitude, , coordinate_source, grade, ,
    status, categories, subtype, scope, source, importance, has_guide, countries, district_zh, district_en] = card
  const country_codes = countries ?? undefined
  const region = getRegion(regionId)!
  return { slug, name_zh, name_en, country_codes, province_zh: country_codes ? '' : region.name_zh, province_en: country_codes ? '' : region.name_en, city_zh, city_en,
    district_zh, district_en, longitude, latitude, coordinate_source, coordinate_status: status ?? undefined, grade, pinyin: '', profile_url: '', guide_url: '',
    categories: categories ?? undefined, subtype: subtype ?? undefined, scope: scope ?? undefined,
    source_id: source ?? undefined, importance: importance ?? undefined, has_guide }
}
export type ExactNames = Record<string, SearchCard[]>
