import type { GeoJSONSource, Map as MapInstance } from 'maplibre-gl'
import type { Language } from './i18n.ts'
import { makeGeoJSON, makeNameGroups, type MapBounds, type ScenicArea } from './scenic.ts'
import { bufferedMapBounds, mapViewportIsCovered } from './map-layout.ts'
import { emptyPoints, installPlaceLayers, updateVisibility, type DisplayMode } from './map-layers.ts'

const noFavorites = new Set<string>()
interface SourceState {
  areas: ScenicArea[]
  favorites: Set<string>
  selected?: ScenicArea
  language: Language
  mode: DisplayMode
}

export function mapExtent(map: MapInstance): MapBounds {
  const bounds = map.getBounds()
  return [bounds.getWest(), bounds.getSouth(), bounds.getEast(), bounds.getNorth()]
}

export type TileNotice = 'loading' | 'timeout' | undefined

// A style can accept markers before the first basemap tiles arrive. Check
// the current viewport after paint, excluding GeoJSON and deferred terrain.
export function watchBasemap(map: MapInstance, ids: string[], notify: (notice: TileNotice) => void) {
  const delay = setTimeout(() => notify('loading'), 400)
  const timeout = setTimeout(() => notify('timeout'), 12_000)
  const subscription = map.on('render', () => {
    if (!ids.every(id => map.isSourceLoaded(id))) return
    stop()
    notify(undefined)
  })
  function stop() {
    clearTimeout(delay)
    clearTimeout(timeout)
    subscription.unsubscribe()
  }
  map.triggerRepaint()
  return stop
}

// MapLibre's label placement cannot see a DOM marker. Reserve its on-screen
// footprint so a variable-anchor name can move to another side of the pin.
export function reserveMarker(map: MapInstance, point?: { longitude: number; latitude: number }) {
  const id = 'nearby-marker-space'
  const source = map.getSource(id) as GeoJSONSource | undefined
  if (!point) { source?.setData(emptyPoints); return }
  if (!map.hasImage(id)) map.addImage(id, { width: 22, height: 22, data: new Uint8Array(22 * 22 * 4) })
  const data: GeoJSON.Point = { type: 'Point', coordinates: [point.longitude, point.latitude] }
  if (source) { source.setData(data); return }
  map.addSource(id, { type: 'geojson', data })
  map.addLayer({ id, type: 'symbol', source: id,
    layout: { 'icon-image': id, 'icon-allow-overlap': true, 'icon-ignore-placement': false } })
}

// Snapshots belong to a single map. Resolve sources by ID on each write since
// WebGL recovery recreates source objects from the serialized style.
export function installPlaceSources(map: MapInstance, themeMap: boolean) {
  installPlaceLayers(map, themeMap)
  const source = (id: string) => map.getSource(id) as GeoJSONSource
  let numberFavorites = noFavorites
  let numbers: Pick<SourceState, 'areas' | 'language'> | undefined
  let names: Pick<SourceState, 'areas' | 'favorites' | 'language'> &
    { selectedSlug?: string; bounds: MapBounds; zoom: number } | undefined
  let selection: { area: ScenicArea; favorite: boolean; language: Language } | undefined
  let appliedMode: DisplayMode | undefined

  function updateNames(value: SourceState, bounds: MapBounds) {
    if (value.mode !== 'names') return
    const { areas, favorites, language } = value
    const selectedSlug = value.selected?.slug
    const zoom = map.getZoom()
    if (names && names.areas === areas && names.favorites === favorites && names.language === language &&
      (themeMap || (names.selectedSlug === selectedSlug && mapViewportIsCovered(names, bounds, zoom)))) return
    const prepared = bufferedMapBounds(bounds)
    source('named-areas').setData(themeMap ? makeGeoJSON(areas, favorites, language)
      : makeNameGroups(areas, favorites, language, zoom, selectedSlug, prepared, false))
    names = { areas, favorites, language, selectedSlug, bounds: prepared, zoom }
  }

  function updateNumbers({ areas, favorites, language }: SourceState) {
    if (!numbers || numbers.areas !== areas || numbers.language !== language) {
      source('scenic-areas').setData(makeGeoJSON(areas, noFavorites, language))
      numbers = { areas, language }
    }
    if (numberFavorites === favorites) return
    for (const id of numberFavorites) if (!favorites.has(id)) map.removeFeatureState({ source: 'scenic-areas', id }, 'favorite')
    for (const id of favorites) if (!numberFavorites.has(id)) map.setFeatureState({ source: 'scenic-areas', id }, { favorite: true })
    numberFavorites = favorites
  }

  function updateSelection({ selected, favorites, language }: SourceState) {
    const previousSlug = selection?.area.slug
    if (selected) {
      const favorite = favorites.has(selected.slug)
      if (selection?.area !== selected || selection.favorite !== favorite || selection.language !== language) {
        source('selected-area').setData(makeGeoJSON([selected], favorites, language))
        selection = { area: selected, favorite, language }
      }
    } else if (selection) {
      source('selected-area').setData(emptyPoints)
      selection = undefined
    }
    if (previousSlug === selected?.slug) return
    const slug = selected?.slug ?? ''
    map.setFilter('named-labels', ['!=', ['get', 'slug'], slug])
    map.setFilter('scenic-labels', ['all', ['!', ['has', 'point_count']], ['!=', ['get', 'slug'], slug]])
  }

  function update(value: SourceState) {
    if (value.mode === 'numbers') {
      updateNumbers(value)
      if (names) { source('named-areas').setData(emptyPoints); names = undefined }
    } else {
      updateNames(value, mapExtent(map))
      if (numbers) { source('scenic-areas').setData(emptyPoints); numbers = undefined }
    }
    updateSelection(value)
    if (appliedMode !== value.mode) {
      updateVisibility(map, value.mode)
      appliedMode = value.mode
    }
  }

  return {
    update, updateNames,
    restore(value: SourceState) {
      // MapLibre serializes the source data and filters, but not feature state.
      numberFavorites = noFavorites
      update(value)
    },
  }
}
