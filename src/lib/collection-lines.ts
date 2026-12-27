import type { FeatureCollection, LineString } from 'geojson'
import { distanceKm, hasVerifiedPosition } from './geo.ts'
import type { ScenicArea } from './place-types.ts'

export function connectionLines(places: readonly (ScenicArea | undefined)[]): FeatureCollection<LineString> {
  const features: FeatureCollection<LineString>['features'] = []
  for (let i = 1; i < places.length; i++) {
    const a = places[i - 1], b = places[i]
    if (!a || !b || !hasVerifiedPosition(a) || !hasVerifiedPosition(b)) continue
    const delta = b.longitude - a.longitude
    const end = Math.abs(delta) > 180 ? b.longitude - Math.sign(delta) * 360 : b.longitude
    features.push({ type: 'Feature', properties: {}, geometry: {
      type: 'LineString', coordinates: [[a.longitude, a.latitude], [end, b.latitude]],
    } })
  }
  return { type: 'FeatureCollection', features }
}

// The index of the second stop is also the one-based number of the first.
// Missing or unverified members break the sequence just as they do on the map.
export function orderDistances(ids: readonly string[], places: ReadonlyMap<string, ScenicArea>) {
  let widest: { index: number; km: number } | undefined
  let pairs = 0, total = 0
  for (let i = 1; i < ids.length; i++) {
    const a = places.get(ids[i - 1]), b = places.get(ids[i])
    if (!a || !b) continue
    const km = distanceKm(a, b)
    if (!Number.isFinite(km)) continue
    pairs++
    total += km
    if (!widest || widest.km < km) widest = { index: i, km }
  }
  return { pairs, total, gap: pairs > 1 && widest?.km ? widest : undefined }
}

export function widestGap(ids: string[], places: Map<string, ScenicArea>) {
  return orderDistances(ids, places).gap
}
