import type { ExpressionSpecification, Map as TravelMap, StyleSpecification } from 'maplibre-gl'

type PaintKey = Parameters<TravelMap['setPaintProperty']>[1]
type PaintValue = Parameters<TravelMap['setPaintProperty']>[2]
interface PaintChange { layer: string; key: PaintKey; light: PaintValue; dark: string | number }
export function basemapColors(style: StyleSpecification): PaintChange[] {
  const changes: PaintChange[] = []
  for (const layer of style.layers) {
    const paint = ('paint' in layer ? layer.paint : {}) as Partial<Record<PaintKey, PaintValue>> | undefined
    const add = (key: PaintKey, dark: string | number) => changes.push({ layer: layer.id, key, light: paint?.[key], dark })
    if (layer.type === 'background') add('background-color', '#182520')
    if (layer.type === 'fill') {
      const color = /water/.test(layer.id) ? '#223e49' : /park|wood|grass|forest/.test(layer.id) ? '#264438' :
        /building/.test(layer.id) ? '#414c45' : '#303d35'
      add('fill-color', color)
    }
    if (layer.type === 'fill-extrusion') add('fill-extrusion-color', '#414c45')
    if (layer.type === 'line') add('line-color', /water/.test(layer.id) ? '#385966' :
      /boundary/.test(layer.id) ? '#77857b' : /motorway|trunk|primary/.test(layer.id) ? '#867456' : '#526057')
    if (layer.type === 'symbol' && layer.layout?.['text-field']) {
      add('text-color', '#d7e1d9')
      add('text-halo-color', '#1d2b24')
    }
    if (layer.type === 'raster') add('raster-opacity', 0.16)
  }
  return changes
}
export function applyMapColors(map: TravelMap, changes: PaintChange[], dark: boolean) {
  for (const change of changes) map.setPaintProperty(change.layer, change.key, dark ? change.dark : change.light)
  const marker = dark ? '#aed6bd' : '#2b5a48'
  const saved = dark ? '#efc48b' : '#c98947'
  const halo = dark ? '#21312a' : '#ffffff'
  for (const layer of ['scenic-points', 'named-points']) {
    const favorite: ExpressionSpecification = layer === 'scenic-points' ? ['boolean', ['feature-state', 'favorite'], false] : ['get', 'favorite']
    map.setPaintProperty(layer, 'circle-color', ['case', favorite, saved, marker])
  }
  map.setPaintProperty('clusters', 'circle-color', marker)
  map.setPaintProperty('cluster-count', 'text-color', dark ? '#182520' : '#ffffff')
  for (const layer of ['clusters', 'scenic-points', 'named-points', 'selected-point']) map.setPaintProperty(layer, 'circle-stroke-color', halo)
  for (const layer of ['named-labels', 'scenic-labels', 'selected-label']) {
    map.setPaintProperty(layer, 'text-color', dark ? '#e2eee5' : layer === 'selected-label' ? '#684a22' : '#24483c')
    map.setPaintProperty(layer, 'text-halo-color', halo)
  }
}
