import { isTravelPlace } from './discovery.ts'
import { getRegion } from './regions.ts'
import type { ScenicArea } from './scenic.ts'

export interface CatalogLookup {
  byId: Map<string, ScenicArea>
  byRegion: Map<string, ScenicArea[]>
  citiesByRegion: Map<string, Map<string, string>>
  travelAreas: ScenicArea[]
}

export function createCatalogLookup(areas: readonly ScenicArea[] = []): CatalogLookup {
  const lookup: CatalogLookup = { byId: new Map(), byRegion: new Map(), citiesByRegion: new Map(), travelAreas: [] }
  appendCatalogLookup(lookup, areas)
  return lookup
}

// Build alongside incoming worker batches, so selecting a place or region does
// not repeatedly scan the complete national catalog on the interaction path.
export function appendCatalogLookup(lookup: CatalogLookup, areas: readonly ScenicArea[]) {
  for (const area of areas) {
    if (lookup.byId.has(area.slug)) continue
    lookup.byId.set(area.slug, area)
    if (isTravelPlace(area)) lookup.travelAreas.push(area)
    const region = getRegion(area.province_zh)
    if (!region) continue
    let places = lookup.byRegion.get(region.id)
    if (!places) lookup.byRegion.set(region.id, places = [])
    places.push(area)
    if (area.city_zh) {
      let cities = lookup.citiesByRegion.get(region.id)
      if (!cities) lookup.citiesByRegion.set(region.id, cities = new Map())
      cities.set(area.city_zh, area.city_en || cities.get(area.city_zh) || area.city_zh)
    }
  }
}
