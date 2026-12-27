import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Map as MapInstance, StyleSpecification } from 'maplibre-gl'
import type { FeatureCollection } from 'geojson'
import { prepareBasemap } from './map-layers.ts'
import { installPlaceSources, watchBasemap, type TileNotice } from './map-sources.ts'
import type { ScenicArea } from './place-types.ts'

const area: ScenicArea = {
  slug: 'lake', name_zh: '湖', name_en: 'Lake', pinyin: 'hu', grade: null,
  province_zh: '浙江省', province_en: 'Zhejiang', city_zh: '杭州市', longitude: 120, latitude: 30,
  coordinate_source: 'manual', profile_url: '', guide_url: '',
}

function mapFixture() {
  const writes: [string, number][] = []
  const layout: string[] = []
  const filters: string[] = []
  const state: string[] = []
  const layers: string[] = []
  const images = new Map<string, number[]>()
  const colors = new Map<string, unknown>()
  const sources = new Set<string>()
  const map = {
    getBounds: () => ({ getWest: () => 115, getEast: () => 125, getSouth: () => 25, getNorth: () => 35 }),
    getZoom: () => 8,
    addImage(id: string, { width, height }: { width: number; height: number }) { images.set(id, [width, height]) },
    addSource(id: string) { sources.add(id) },
    addLayer(layer: {id: string; source: string; paint?: Record<string, unknown>}) {
      assert(sources.has(layer.source))
      layers.push(layer.id)
      colors.set(layer.id, layer.paint?.['circle-color'])
    },
    getSource(id: string) {
      assert(sources.has(id))
      return { setData(data: FeatureCollection) { writes.push([id, data.features.length]) } }
    },
    setLayoutProperty(id: string, field: string) { layout.push(id + '.' + field) },
    setFilter(id: string) { filters.push(id) },
    setFeatureState({ id }: {id: string}) { state.push('+' + id) },
    removeFeatureState({ id }: {id: string}) { state.push('-' + id) },
  } as unknown as MapInstance
  return { map, writes, layout, state, filters, layers, colors, images }
}

test('basemap preparation applies the initial locale and POIs once, including changes during load', () => {
  const { map, layout } = mapFixture()
  const style: StyleSpecification = { version: 8, sources: { base: { type: 'vector' }, ne2_shaded: { type: 'raster' } }, layers: [
    { id: 'relief', type: 'raster', source: 'ne2_shaded' },
    { id: 'museum', type: 'symbol', source: 'base', 'source-layer': 'poi',
      layout: { 'text-field': 'Museum', 'text-font': ['Noto Sans Bold'] } },
    { id: 'poi_transit', type: 'symbol', source: 'base', 'source-layer': 'poi' },
  ] }
  const base = prepareBasemap(style, true, false, 'zh', false)
  assert.deepEqual(base.vectorSources, ['base'])
  assert.deepEqual(base.deferredTerrain, ['relief'])
  assert.equal(style.layers[0].layout?.visibility, 'none')
  const layer = style.layers[1]
  assert(layer.type === 'symbol')
  assert.equal(layer.layout?.visibility, 'none')
  assert.deepEqual(layer.layout?.['text-font'], ['Noto Sans Regular'])
  base.update(map, 'zh', false)
  assert.deepEqual(layout, [])
  base.update(map, 'en', false)
  base.update(map, 'en', true)
  base.update(map, 'en', true)
  assert.deepEqual(layout, ['museum.text-field', 'museum.visibility'])
})

test('cluster favorites use feature state and recover after context loss without rebuilding the catalog', () => {
  const { map, writes, layout, state, filters, layers, colors } = mapFixture()
  const places = installPlaceSources(map, false)
  const data = { areas: [area], mode: 'numbers' as const, favorites: new Set<string>(), language: 'zh' as const }
  places.update(data)
  places.update(data)
  assert.deepEqual(writes, [['scenic-areas', 1]])
  assert.equal(layers.length, 9)
  assert.deepEqual(colors.get('scenic-points'), ['case', ['boolean', ['feature-state', 'favorite'], false], '#c98947', '#2b5a48'])
  assert.deepEqual(colors.get('named-points'), ['case', ['get', 'favorite'], '#c98947', '#2b5a48'])
  assert.equal(layout.length, 6)
  const selected = { ...data, selected: area }
  places.update(selected)
  places.update({ ...selected, favorites: new Set(['other']) })
  assert.deepEqual(writes.slice(1), [['selected-area', 1]])
  const saved = { ...selected, favorites: new Set(['lake']) }
  places.update(saved)
  places.restore(saved)
  assert.deepEqual(state, ['+other', '-other', '+lake', '+lake'])
  assert.deepEqual(filters, ['named-labels', 'scenic-labels'])
  assert.deepEqual(writes.slice(2), [['selected-area', 1]])
  places.update(data)
  assert.deepEqual(writes.at(-1), ['selected-area', 0])
  assert.equal(filters.length, 4)
})

test('named layers reuse buffered markers, switch cleanly and exclude unverified points', () => {
  const { map, writes } = mapFixture()
  const places = installPlaceSources(map, false)
  const pending = { ...area, slug: 'unknown', coordinate_status: 'unverified' as const }
  const data = { areas: [area, pending], mode: 'names' as const, favorites: new Set<string>(), language: 'zh' as const }
  places.update(data)
  places.updateNames(data, [114, 24, 124, 34])
  assert.deepEqual(writes, [['named-areas', 1]])
  places.updateNames(data, [112, 25, 122, 35])
  places.update({ ...data, mode: 'numbers', selected: pending })
  assert.deepEqual(writes.slice(1), [['named-areas', 1], ['scenic-areas', 1], ['named-areas', 0], ['selected-area', 0]])
  const fixture = mapFixture()
  const theme = installPlaceSources(fixture.map, true)
  assert.deepEqual(fixture.images.get('selected-halo-space'), [36, 36])
  assert(fixture.layers.indexOf('selected-halo-space') > fixture.layers.indexOf('named-labels'))
  theme.update(data)
  theme.updateNames(data, [0, 0, 1, 1])
  assert.deepEqual(fixture.writes, [['named-areas', 1]])
})

test('fast basemaps never flash a notice and replacing a pending view cancels its timers', context => {
  context.mock.timers.enable({ apis: ['setTimeout'] })
  const notices: TileNotice[] = []
  const listeners = new Set<() => void>()
  let loaded = false
  const map = {
    on(event: string, listener: () => void) {
      assert.equal(event, 'render')
      listeners.add(listener)
      return { unsubscribe: () => listeners.delete(listener) }
    },
    isSourceLoaded: (id: string) => id === 'roads' || loaded,
    triggerRepaint: () => listeners.forEach(listener => listener()),
  } as unknown as MapInstance
  const start = () => watchBasemap(map, ['roads', 'land'], notice => notices.push(notice))
  const cancel = start()
  context.mock.timers.tick(399)
  cancel()
  assert.equal(listeners.size, 0)
  assert.deepEqual(notices, [])
  loaded = true
  start()
  context.mock.timers.tick(20_000)
  assert.deepEqual(notices, [undefined])
  assert.equal(listeners.size, 0)
})
