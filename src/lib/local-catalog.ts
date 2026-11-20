import type { DatasetMetadata, MapBounds, ScenicArea } from './scenic.ts'

export interface CityFile { city: string; en: string; file: string; count: number; bounds: MapBounds }
export interface LocalDirectory { metadata: DatasetMetadata; regions: Record<string, CityFile[]> }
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
  const term = query.trim().toLowerCase()
  if (term.length < 2) return []
  return Object.entries(directory.regions).flatMap(([id, cities]) =>
    region && id !== region ? [] : cities.filter(({city, en}) =>
      city && (term.startsWith(city.replace(/市$/, '')) || (en && (term === en.toLowerCase() || term.startsWith(en.toLowerCase() + ' ')))))
      .map(city => ({ ...city, region: id })))
}

export function filesNear(directory: LocalDirectory, place: ScenicArea) {
  // Conservative envelope for the same 10 km great-circle radius used by nearbyPlaces.
  const dy = 0.091
  const dx = dy / Math.cos((Math.abs(place.latitude) + dy) * Math.PI / 180)
  return Object.values(directory.regions).flat().filter(({ bounds: [west, south, east, north] }) =>
    east >= place.longitude - dx && west <= place.longitude + dx &&
    north >= place.latitude - dy && south <= place.latitude + dy)
}

// A saved ID or a complete search term needs only one small, deterministic shard.
export const lookupShardCount = 128
export function lookupShard(value: string) {
  let hash = 2166136261
  for (let i = 0; i < value.length; i++) hash = Math.imul(hash ^ value.charCodeAt(i), 16777619)
  return (hash >>> 0) % lookupShardCount
}
export type SearchCard = [slug: string, zh: string, en: string, region: string, city: string, englishCity: string]
export type ExactNames = Record<string, SearchCard[]>
