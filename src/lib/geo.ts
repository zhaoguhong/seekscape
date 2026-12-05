import type { MapBounds, ScenicArea } from './place-types.ts'

type Position = Pick<ScenicArea, 'latitude' | 'longitude' | 'coordinate_status'>

export function hasVerifiedPosition(area: Position) {
  return area.coordinate_status !== 'unverified' && Number.isFinite(area.latitude) && Math.abs(area.latitude) <= 90 && Number.isFinite(area.longitude) && Math.abs(area.longitude) <= 180
}

export function distanceKm(a: Position, b: Position): number {
  if (!hasVerifiedPosition(a) || !hasVerifiedPosition(b)) return Infinity
  const rad = Math.PI / 180
  const haversine = Math.sin((b.latitude - a.latitude) * rad / 2) ** 2 +
    Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin((b.longitude - a.longitude) * rad / 2) ** 2
  return 12742 * Math.asin(Math.min(1, Math.sqrt(haversine)))
}

export function inBounds(area: ScenicArea, bounds: MapBounds): boolean {
  return hasVerifiedPosition(area) && area.longitude >= bounds[0] && area.longitude <= bounds[2] && area.latitude >= bounds[1] && area.latitude <= bounds[3]
}

const nearbyIndexes = new WeakMap<readonly ScenicArea[], Map<number, number[]>>()

function nearbyIndex(areas: readonly ScenicArea[]): Map<number, number[]> {
  const cached = nearbyIndexes.get(areas)
  if (cached) return cached
  const cells = new Map<number, number[]>()
  for (let index = 0; index < areas.length; index++) {
    const area = areas[index]
    if (!hasVerifiedPosition(area)) continue
    // One tenth of a degree; 3601 distinct longitude cells cover the globe.
    const key = Math.floor(area.latitude * 10) * 3601 + Math.floor(area.longitude * 10)
    let cell = cells.get(key)
    if (!cell) { cell = []; cells.set(key, cell) }
    cell.push(index)
  }
  nearbyIndexes.set(areas, cells)
  return cells
}

export const nearbyRadii = [1, 3, 5, 10, 20] as const
export type NearbyRadius = typeof nearbyRadii[number]
export function nearbyBounds(center: Position, radius: NearbyRadius = 10): MapBounds[] {
  const angle = radius / 6371
  const dy = angle * 180 / Math.PI
  const south = Math.max(-90, center.latitude - dy), north = Math.min(90, center.latitude + dy)
  if (south === -90 || north === 90) return [[-180, south, 180, north]]
  const dx = Math.asin(Math.min(1, Math.sin(angle) / Math.cos(center.latitude * Math.PI / 180))) * 180 / Math.PI
  const west = center.longitude - dx, east = center.longitude + dx
  if (west < -180) return [[west + 360, south, 180, north], [-180, south, east, north]]
  if (east > 180) return [[west, south, 180, north], [-180, south, east - 360, north]]
  return [[west, south, east, north]]
}

export function nearbyPlaces(area: Position & { slug?: string; duplicate_of?: string }, areas: ScenicArea[], limit = 6, radius: NearbyRadius = 10): (ScenicArea & { distance_km: number })[] {
  const count = Math.max(0, Math.floor(limit))
  if (!count || !areas.length || !hasVerifiedPosition(area)) return []
  const cells = nearbyIndex(areas)
  const nearest: { index: number; distance: number }[] = []
  for (const bounds of nearbyBounds(area, radius)) {
    const [west, south, east, north] = bounds.map(v => Math.floor(v * 10))
    for (let y = south; y <= north; y++) for (let x = west; x <= east; x++) {
      const cell = cells.get(y * 3601 + x)
      if (!cell) continue
      for (const index of cell) {
        const place = areas[index]
        if (place.duplicate_of || place.slug === area.slug || place.slug === area.duplicate_of) continue
        const distance = distanceKm(area, place)
        if (distance > radius) continue
        nearest.push({ index, distance })
      }
    }
  }
  nearest.sort((a, b) => a.distance - b.distance || a.index - b.index)
  return nearest.slice(0, count).map(({ index, distance }) => ({ ...areas[index], distance_km: distance }))
}

// At street zoom, inspect intersecting grid cells. At country zoom a linear
// pass costs less than enumerating empty cells. Preserve source order for ties.
export function viewportCandidates(areas: ScenicArea[], bounds?: MapBounds, selectedSlug?: string) {
  if (!bounds || areas.length < 2000) return areas
  const [west, south, east, north] = [Math.max(-180, bounds[0]), Math.max(-90, bounds[1]),
    Math.min(180, bounds[2]), Math.min(90, bounds[3])].map(v => Math.floor(v * 10))
  if ((east - west + 1) * (north - south + 1) > areas.length / 4) return areas
  const grid = nearbyIndex(areas)
  const indices: number[] = []
  for (let y = south; y <= north; y++) for (let x = west; x <= east; x++) {
    const cell = grid.get(y * 3601 + x)
    if (cell) for (const index of cell) indices.push(index)
  }
  if (selectedSlug) {
    const index = areas.findIndex(area => area.slug === selectedSlug)
    if (index >= 0 && !indices.includes(index)) indices.push(index)
  }
  return indices.sort((a, b) => a - b).map(i => areas[i])
}
