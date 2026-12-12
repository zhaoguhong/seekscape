import { visibleInDiscovery } from './discovery.ts'
import { inBounds, viewportCandidates } from './geo.ts'
import type { MapBounds, ScenicArea } from './place-types.ts'

// The map still needs all filtered places while a pan is in progress. The list
// and its "more details" notice must use the same exact, unbuffered viewport.
export function viewportResults(matched: ScenicArea[], filtered: ScenicArea[], bounds: MapBounds | null,
  query: string, favorites: ReadonlySet<string>) {
  const hasHidden = matched.length !== filtered.length
  const isHidden = (place: ScenicArea) => hasHidden && !visibleInDiscovery(place, 'travel', query, favorites.has(place.slug))
  if (!bounds) {
    return { places: filtered, hiddenCount: matched.length - filtered.length,
      hiddenExample: hasHidden && query ? matched.find(isHidden) : undefined }
  }
  const places: ScenicArea[] = []
  let hiddenCount = 0
  let hiddenExample: ScenicArea | undefined
  for (const place of viewportCandidates(matched, bounds)) {
    if (!inBounds(place, bounds)) continue
    if (isHidden(place)) {
      hiddenCount++
      if (query) hiddenExample ??= place
    } else places.push(place)
  }
  return { places, hiddenCount, hiddenExample }
}
