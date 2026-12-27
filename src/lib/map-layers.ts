import type { ExpressionSpecification, Map as MapInstance, StyleSpecification } from 'maplibre-gl'
import type { FeatureCollection, Point } from 'geojson'
import type { Language } from './i18n.ts'
import { basemapColors } from './basemap-appearance.ts'

export type DisplayMode = 'names' | 'numbers'
export const emptyPoints: FeatureCollection<Point> = { type: 'FeatureCollection', features: [] }
export const nameLayers = ['named-points', 'named-labels']
const numberLayers = ['clusters', 'cluster-count', 'scenic-points', 'scenic-labels']

function labelExpression(language: Language): ExpressionSpecification {
  return language === 'zh'
    ? ['coalesce', ['get', 'name:zh-Hans'], ['get', 'name:zh'], ['get', 'name:zh-Hant'], ['get', 'name'], ['get', 'name:latin']]
    : ['coalesce', ['get', 'name:en'], ['get', 'name:latin'], ['get', 'name']]
}

// Prepare the downloaded style before constructing the map. Settings can change
// while the style loads, so track which values were actually written to it.
export function prepareBasemap(style: StyleSpecification, compact: boolean, themeMap: boolean,
  language: Language, showAllDetails: boolean) {
  const deferredTerrain: string[] = []
  const labels: string[] = []
  const pois: string[] = []
  for (const layer of style.layers) {
    // Defer decorative relief without changing its place in the layer stack.
    if (layer.type === 'raster' && layer.source === 'ne2_shaded' && layer.layout?.visibility !== 'none') {
      deferredTerrain.push(layer.id)
      layer.layout = { ...layer.layout, visibility: 'none' }
    }
    if (layer.type === 'symbol' && layer.layout?.['text-field'] && !layer.id.includes('shield') && !layer.id.includes('one_way')) {
      labels.push(layer.id)
      // Reuse locally drawn glyphs across label layers on compact displays.
      const fonts = layer.layout['text-font']
      if (compact && Array.isArray(fonts) && fonts.length === 1 && (fonts[0] === 'Noto Sans Italic' || fonts[0] === 'Noto Sans Bold')) {
        layer.layout['text-font'] = ['Noto Sans Regular']
      }
      layer.layout['text-field'] = labelExpression(language) as NonNullable<typeof layer.layout>['text-field']
    }
    if (layer.type === 'symbol' && ((layer['source-layer'] === 'poi' && (themeMap || layer.id !== 'poi_transit')) ||
        (themeMap && ['label_other', 'airport'].includes(layer.id)))) {
      pois.push(layer.id)
      layer.layout = { ...layer.layout, visibility: showAllDetails ? 'visible' : 'none' }
    }
    if (layer.type === 'background') layer.paint = { ...layer.paint, 'background-color': '#f0f1e9' }
    if (layer.id.startsWith('water') && layer.type === 'fill') layer.paint = { ...layer.paint, 'fill-color': '#b8d2d0' }
    if (layer.id.startsWith('landcover') && layer.type === 'fill') layer.paint = { ...layer.paint, 'fill-opacity': 0.3 }
  }
  return {
    colors: basemapColors(style),
    vectorSources: Object.keys(style.sources).filter(id => style.sources[id].type === 'vector'),
    deferredTerrain,
    update(map: MapInstance, nextLanguage: Language, nextDetails: boolean) {
      if (language !== nextLanguage) {
        for (const id of labels) map.setLayoutProperty(id, 'text-field', labelExpression(nextLanguage))
        language = nextLanguage
      }
      if (showAllDetails !== nextDetails) {
        for (const id of pois) map.setLayoutProperty(id, 'visibility', nextDetails ? 'visible' : 'none')
        showAllDetails = nextDetails
      }
    },
  }
}

export function updateVisibility(map: MapInstance, mode: DisplayMode) {
  for (const layer of numberLayers) map.setLayoutProperty(layer, 'visibility', mode === 'numbers' ? 'visible' : 'none')
  for (const layer of nameLayers) map.setLayoutProperty(layer, 'visibility', mode === 'names' ? 'visible' : 'none')
}

export function installPlaceLayers(map: MapInstance, themeMap: boolean) {
  map.addSource('scenic-areas', { type: 'geojson', data: emptyPoints, promoteId: 'slug', cluster: true, clusterMaxZoom: 14, clusterRadius: 42 })
  map.addLayer({
    id: 'clusters', type: 'circle', source: 'scenic-areas', filter: ['has', 'point_count'],
    paint: { 'circle-color': '#2b5a48', 'circle-radius': ['step', ['get', 'point_count'], 21, 10, 25, 40, 30],
      'circle-stroke-width': 6, 'circle-stroke-color': '#ffffff', 'circle-stroke-opacity': 0.75 },
  })
  map.addLayer({
    id: 'cluster-count', type: 'symbol', source: 'scenic-areas', filter: ['has', 'point_count'],
    layout: { 'text-field': ['get', 'point_count_abbreviated'], 'text-font': ['Noto Sans Regular'], 'text-size': 13, 'text-allow-overlap': true },
    paint: { 'text-color': '#ffffff' },
  })
  map.addLayer({
    id: 'scenic-points', type: 'circle', source: 'scenic-areas', filter: ['!', ['has', 'point_count']],
    paint: { 'circle-color': ['case', ['boolean', ['feature-state', 'favorite'], false], '#c98947', '#2b5a48'], 'circle-radius': 7,
      'circle-stroke-width': 3, 'circle-stroke-color': '#ffffff' },
  })
  map.addLayer({
    id: 'scenic-labels', type: 'symbol', source: 'scenic-areas', minzoom: 7, filter: ['!', ['has', 'point_count']],
    layout: { 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Regular'], 'text-size': 12, 'text-offset': [0, 1.35],
      'text-anchor': 'top', 'text-max-width': 10, 'symbol-sort-key': ['get', 'rank'] },
    paint: { 'text-color': '#24483c', 'text-halo-color': '#ffffff', 'text-halo-width': 2 },
  })

  map.addSource('named-areas', { type: 'geojson', data: emptyPoints })
  map.addLayer({
    id: 'named-points', type: 'circle', source: 'named-areas',
    paint: { 'circle-color': ['case', ['get', 'favorite'], '#c98947', '#2b5a48'],
      'circle-radius': themeMap ? 6.5 : ['case', ['get', 'favorite'], 5.5, 4.5], 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 },
  })
  map.addLayer({
    id: 'named-labels', type: 'symbol', source: 'named-areas',
    layout: { 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Regular'], 'text-size': ['interpolate', ['linear'], ['zoom'], 2, 11, 7, 12],
      // At the western edge a label to the left of its pin may run offscreen.
      // Try both centered positions before falling back to that side.
      'text-variable-anchor': themeMap ? ['left', 'top', 'bottom', 'right'] : ['top', 'bottom', 'left', 'right'], 'text-radial-offset': themeMap ? 1.15 : .9,
      'text-max-width': themeMap ? ['interpolate', ['linear'], ['zoom'], 8, 11, 11, 7] : 11,
      'text-padding': themeMap ? 2 : 5, 'symbol-sort-key': ['get', 'rank'] },
    paint: { 'text-color': '#24483c', 'text-halo-color': '#ffffff', 'text-halo-width': 2 },
  })

  const haloRadius = 17
  const haloStroke = 1
  map.addSource('selected-area', { type: 'geojson', data: emptyPoints })
  map.addLayer({
    id: 'selected-halo', type: 'circle', source: 'selected-area',
    paint: { 'circle-radius': haloRadius, 'circle-color': '#bd864c', 'circle-opacity': .22, 'circle-stroke-width': haloStroke, 'circle-stroke-color': '#bd864c' },
  })
  map.addLayer({
    id: 'selected-point', type: 'circle', source: 'selected-area',
    paint: { 'circle-radius': 8, 'circle-color': '#bd864c', 'circle-stroke-color': '#fff', 'circle-stroke-width': 3 },
  })
  map.addLayer({
    id: 'selected-label', type: 'symbol', source: 'selected-area',
    layout: { 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Regular'], 'text-size': 12, 'text-offset': [0, 1.5],
      'text-anchor': 'top', 'text-max-width': 15, 'text-allow-overlap': true },
    paint: { 'text-color': '#684a22', 'text-halo-color': '#fff', 'text-halo-width': 2 },
  })
  if (themeMap) {
    // Circle layers don't participate in symbol collisions. Reserve the halo's
    // footprint above the variable-anchor names, outside the hit-test layers.
    const id = 'selected-halo-space'
    const size = 2 * (haloRadius + haloStroke)
    map.addImage(id, { width: size, height: size, data: new Uint8Array(size * size * 4) })
    map.addLayer({ id, type: 'symbol', source: 'selected-area',
      layout: { 'icon-image': id, 'icon-allow-overlap': true, 'icon-padding': 0 } })
  }
}
