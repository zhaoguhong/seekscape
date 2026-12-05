import type { FeatureCollection, LineString } from 'geojson'
import { hasVerifiedPosition } from './geo.ts'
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
