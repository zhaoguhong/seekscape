import { connectionLines } from '../lib/collection-lines.ts'
import { useEffect, useMemo, useRef, useState } from 'react'
import * as maplibregl from 'maplibre-gl'
import type { ExpressionSpecification, GeoJSONSource, Map as MapInstance, StyleSpecification } from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import type { FeatureCollection, Point } from 'geojson'
import { Check, Compass, Globe2, Hash, Layers, LocateFixed, MapPin, Minus, Plus, RotateCcw, Type, WifiOff } from 'lucide-react'
import { hasVerifiedPosition, makeGeoJSON, makeNameGroups, type MapBounds, type ScenicArea } from '../lib/scenic.ts'
import { t, type Language } from '../lib/i18n.ts'
import type { Region } from '../lib/regions.ts'
import { bufferedMapBounds, mapViewportIsCovered, MOBILE_LAYOUT_QUERY, mobileMapPadding, type MapCamera } from '../lib/map-layout.ts'
import { requestLocation, type UserLocation, type LocationError } from '../lib/geolocation.ts'
import { useAppearance } from '../lib/appearance.ts'
import { basemapColors, applyMapColors } from '../lib/basemap-appearance.ts'
import { createMapFocusGuard } from '../lib/map-focus.ts'
import 'maplibre-gl/dist/maplibre-gl.css'

maplibregl.setWorkerUrl(workerUrl)
const noFavorites = new Set<string>()
const STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty'
const CHINA_BOUNDS: [[number, number], [number, number]] = [[73, 18], [135, 54]]
const EMPTY: FeatureCollection<Point> = { type: 'FeatureCollection', features: [] }
const numberLayers = ['clusters', 'cluster-count', 'scenic-points', 'scenic-labels']
const nameLayers = ['named-points', 'named-labels']
type DisplayMode = 'names' | 'numbers'

function labelExpression(language: Language): ExpressionSpecification {
  return language === 'zh' ? ['coalesce', ['get', 'name:zh-Hans'], ['get', 'name:zh'], ['get', 'name:zh-Hant'], ['get', 'name'], ['get', 'name:latin']] : ['coalesce', ['get', 'name:en'], ['get', 'name:latin'], ['get', 'name']]
}
function updateVisibility(map: MapInstance, mode: DisplayMode) {
  for (const layer of numberLayers) map.setLayoutProperty(layer, 'visibility', mode === 'numbers' ? 'visible' : 'none')
  for (const layer of nameLayers) map.setLayoutProperty(layer, 'visibility', mode === 'names' ? 'visible' : 'none')
}
function mapExtent(map: MapInstance): MapBounds {
  const bounds = map.getBounds()
  return [bounds.getWest(), bounds.getSouth(), bounds.getEast(), bounds.getNorth()]
}
function mapCamera(map: MapInstance): MapCamera {
  return { center: [map.getCenter().lng, map.getCenter().lat], zoom: map.getZoom(), bearing: map.getBearing(), pitch: map.getPitch() }
}
interface Props {
  connections?: (ScenicArea | undefined)[]
  themeMap?: boolean
  scopeBounds?: Region['bounds']
  areas: ScenicArea[]; showAllDetails: boolean; favorites: Set<string>; selected: ScenicArea | undefined; language: Language; mode: DisplayMode
  onModeChange?: (mode: DisplayMode) => void; focusAreas: ScenicArea[] | null; focusRegion: Region | null; focusVersion: number
  onSelect: (slug: string) => void; onReady?: () => void; onBoundsChange?: (bounds: MapBounds) => void
  onInteraction?: () => void; sheetExpanded: boolean
  withinView?: boolean; onSearchView?: () => void; resultsScope?: string; visibleCount?: number
  onLocated?: (point: { longitude: number; latitude: number }, accuracy?: number) => void
  onNationwide?: () => void
  onChooseCity?: () => void
  autoLocate: boolean
  onCameraChange?: (camera: MapCamera) => void; restoreCamera?: MapCamera
}
export default function TravelMap({ connections, themeMap = false, scopeBounds, onLocated, onChooseCity, onNationwide, areas, showAllDetails, favorites, selected, language, mode, onModeChange, focusAreas, focusRegion, focusVersion, onSelect, onReady, onBoundsChange, onInteraction, sheetExpanded, withinView = false, onSearchView, resultsScope, visibleCount, onCameraChange, restoreCamera, autoLocate }: Props) {
  const appearance = useAppearance()
  const baseColors = useRef<ReturnType<typeof basemapColors>>([])
  const container = useRef<HTMLDivElement>(null)
  const mapRef = useRef<MapInstance | null>(null)
  const basePois = useRef<string[]>([])
  const baseLabels = useRef<string[]>([])
  const onSelectRef = useRef(onSelect)
  const onReadyRef = useRef(onReady)
  const onBoundsRef = useRef(onBoundsChange)
  const onInteractionRef = useRef(onInteraction)
  const onCameraRef = useRef(onCameraChange)
  const lastRestore = useRef<MapCamera | undefined>(undefined)
  const lastSelection = useRef({ key: '', expanded: false })
  const lastFocus = useRef<{ areas: ScenicArea[] | null; region: Region | null; version: number } | undefined>(undefined)
  const focusGuard = useRef(createMapFocusGuard())
  const lastCamera = useRef<MapCamera | undefined>(undefined)
  const updateSourcesRef = useRef<(() => void) | null>(null)
  const initialView = useRef({ restoreCamera, focusRegion, focusAreas, scopeBounds })
  initialView.current = { restoreCamera, focusRegion, focusAreas, scopeBounds }
  const current = useRef({ areas, favorites, selected, language, mode, sheetExpanded, showAllDetails })
  onSelectRef.current = onSelect
  onReadyRef.current = onReady
  onBoundsRef.current = onBoundsChange
  onInteractionRef.current = onInteraction
  onCameraRef.current = onCameraChange
  current.current = { areas, favorites, selected, language, mode, sheetExpanded, showAllDetails }
  const locationMarker = useRef<maplibregl.Marker | null>(null)
  const cancelLocation = useRef<(() => void) | undefined>(undefined)
  const [locatedPoint, setLocatedPoint] = useState<UserLocation>()
  const autoLocationAttempted = useRef(false)
  const [locationStatus, setLocationStatus] = useState<'idle' | 'locating' | 'located' | LocationError>('idle')
  const [locationAccuracy, setLocationAccuracy] = useState(0)
  const [status, setStatus] = useState<'loading' | 'slow' | 'ready' | 'error'>('loading')
  const [retry, setRetry] = useState(0)
  const [zoom, setZoom] = useState(3)
  const [offline, setOffline] = useState(() => !navigator.onLine)
  useEffect(() => {
    const update = () => setOffline(!navigator.onLine)
    window.addEventListener('online', update)
    window.addEventListener('offline', update)
    return () => { window.removeEventListener('online', update); window.removeEventListener('offline', update) }
  }, [])
  useEffect(() => {
    if (status !== 'error' && status !== 'slow') return
    window.addEventListener('online', retryMap)
    return () => window.removeEventListener('online', retryMap)
  }, [status])
  const ready = status === 'ready'
  const worldTheme = themeMap && areas.some(area => area.country_codes?.length)
  const mappedCount = useMemo(() => areas.reduce((n, area) => n + Number(hasVerifiedPosition(area)), 0), [areas])
  function padding(nation = false, expanded = current.current.sheetExpanded) {
    if (themeMap) return { top: 60, bottom: 52, left: 48, right: 56 }
    if (!window.matchMedia(MOBILE_LAYOUT_QUERY).matches) return nation ? 65 : 70
    const height = container.current?.clientHeight ?? window.innerHeight - 62
    const panel = container.current?.closest('main')?.querySelector('.explorer-panel')
    if (panel instanceof HTMLElement && panel.hidden) return { top: 84, bottom: 38, left: 32, right: 42 }
    const safeArea = panel ? parseFloat(getComputedStyle(panel).paddingBottom) || 0 : 0
    return mobileMapPadding(height, expanded, !!current.current.selected, safeArea, nation)
  }
  function cameraOffset(): [number, number] {
    const inset = padding()
    return typeof inset === 'number' ? [0, 0] : [(inset.left - inset.right) / 2, (inset.top - inset.bottom) / 2]
  }

  function cancelPendingLocation() {
    cancelLocation.current?.()
    cancelLocation.current = undefined
    setLocationStatus((value) => value === 'locating' ? 'idle' : value)
  }
  function beginInteraction() {
    focusGuard.current.cancelInitial()
    autoLocationAttempted.current = true
    cancelPendingLocation()
    onInteractionRef.current?.()
  }
  function retryMap() {
    if (mapRef.current) lastCamera.current = mapCamera(mapRef.current)
    setRetry((value) => value + 1)
  }
  function locate() {
    focusGuard.current.cancelInitial()
    cancelPendingLocation()
    autoLocationAttempted.current = true
    setLocationStatus('locating')
    cancelLocation.current = requestLocation(navigator.geolocation, window.isSecureContext, (position) => {
      setLocatedPoint(position)
      setLocationAccuracy(Math.ceil(position.accuracy))
      setLocationStatus('located')
      onLocated?.({ longitude: position.longitude, latitude: position.latitude }, position.accuracy)
    }, setLocationStatus)
  }

  useEffect(() => () => cancelLocation.current?.(), [])
  useEffect(() => {
    const map = mapRef.current
    if (!map || !ready || !locatedPoint) return
    const { longitude, latitude } = locatedPoint
    const dot = document.createElement('div')
    dot.className = 'user-location-dot'
    dot.setAttribute('role', 'img')
    dot.setAttribute('aria-label', t(current.current.language, 'myLocation'))
    const marker = new maplibregl.Marker({ element: dot }).setLngLat([longitude, latitude]).addTo(map)
    locationMarker.current = marker
    return () => { marker.remove(); locationMarker.current = null }
  }, [locatedPoint, ready])

  useEffect(() => {
    if (!container.current) return
    let disposed = false
    let map: MapInstance | undefined
    const controller = new AbortController()
    let terrainTimer: ReturnType<typeof setTimeout> | undefined
    let hoverFrame: number | undefined
    let numberFavorites = noFavorites
    let numbersSnapshot: { areas: ScenicArea[]; language: Language } | undefined
    let namesSnapshot: { areas: ScenicArea[]; favorites: Set<string>; language: Language; selectedSlug?: string; bounds: MapBounds; zoom: number } | undefined
    let selectionSnapshot: { area: ScenicArea | undefined; favorites: Set<string>; language: Language } | undefined
    let appliedMode: DisplayMode | undefined
    let appliedSelection: string | undefined
    let mobileAttributionCollapsed = false
    setStatus('loading')
    const timer = setTimeout(() => { if (!disposed) setStatus((value) => value === 'loading' ? 'slow' : value) }, 18000)
    const updateNames = () => {
      if (!map || !map.getSource('named-areas') || current.current.mode !== 'names') return
      const value = current.current
      const bounds = mapExtent(map)
      const zoom = map.getZoom()
      const selectedSlug = value.selected?.slug
      if (namesSnapshot && namesSnapshot.areas === value.areas && namesSnapshot.favorites === value.favorites && namesSnapshot.language === value.language && (themeMap || (namesSnapshot.selectedSlug === selectedSlug && mapViewportIsCovered(namesSnapshot, bounds, zoom)))) return
      const preparedBounds = bufferedMapBounds(bounds)
      ;(map.getSource('named-areas') as GeoJSONSource).setData(themeMap ? makeGeoJSON(value.areas, value.favorites, value.language) : makeNameGroups(value.areas, value.favorites, value.language, zoom, selectedSlug, preparedBounds, false))
      namesSnapshot = { areas: value.areas, favorites: value.favorites, language: value.language, selectedSlug, bounds: preparedBounds, zoom }
    }
    const updateSources = () => {
      if (!map?.getSource('selected-area')) return
      const value = current.current
      if (value.mode === 'numbers') {
        if (!numbersSnapshot || numbersSnapshot.areas !== value.areas || numbersSnapshot.language !== value.language) {
          ;(map.getSource('scenic-areas') as GeoJSONSource).setData(makeGeoJSON(value.areas, noFavorites, value.language))
          numbersSnapshot = { areas: value.areas, language: value.language }
        }
        if (numberFavorites !== value.favorites) {
          for (const id of numberFavorites) if (!value.favorites.has(id)) map.removeFeatureState({ source: 'scenic-areas', id }, 'favorite')
          for (const id of value.favorites) if (!numberFavorites.has(id)) map.setFeatureState({ source: 'scenic-areas', id }, { favorite: true })
          numberFavorites = value.favorites
        }
        if (namesSnapshot) { (map.getSource('named-areas') as GeoJSONSource).setData(EMPTY); namesSnapshot = undefined }
      } else {
        updateNames()
        if (numbersSnapshot) { (map.getSource('scenic-areas') as GeoJSONSource).setData(EMPTY); numbersSnapshot = undefined }
      }
      if (!selectionSnapshot || selectionSnapshot.area !== value.selected || selectionSnapshot.favorites !== value.favorites || selectionSnapshot.language !== value.language) {
        ;(map.getSource('selected-area') as GeoJSONSource).setData(value.selected ? makeGeoJSON([value.selected], value.favorites, value.language) : EMPTY)
        selectionSnapshot = { area: value.selected, favorites: value.favorites, language: value.language }
      }
      const slug = value.selected?.slug ?? ''
      if (appliedSelection !== slug) {
        map.setFilter('named-labels', ['!=', ['get', 'slug'], slug])
        map.setFilter('scenic-labels', ['all', ['!', ['has', 'point_count']], ['!=', ['get', 'slug'], slug]])
        appliedSelection = slug
      }
      if (appliedMode !== value.mode) { updateVisibility(map, value.mode); appliedMode = value.mode }
    }
    updateSourcesRef.current = updateSources
    async function initialize() {
      try {
        const response = await fetch(STYLE_URL, { signal: controller.signal })
        if (!response.ok) throw new Error('Map style unavailable')
        const style: StyleSpecification = await response.json()
        if (style.version !== 8 || !style.sources || !Array.isArray(style.layers)) throw new Error('Invalid map style')
        // Decorative relief tiles are large and otherwise block the first map
        // load. Preserve their order and appearance, then reveal them once the
        // vector map and place controls are usable.
        const deferredTerrain: string[] = []
        for (const layer of style.layers) {
          if (layer.type === 'raster' && layer.source === 'ne2_shaded' && layer.layout?.visibility !== 'none') {
            deferredTerrain.push(layer.id)
            layer.layout = { ...layer.layout, visibility: 'none' }
          }
        }
        const compact = window.matchMedia(MOBILE_LAYOUT_QUERY).matches
        baseLabels.current = []
        basePois.current = []
        for (const layer of style.layers) {
          if (layer.type === 'symbol' && layer.layout?.['text-field'] && !layer.id.includes('shield') && !layer.id.includes('one_way')) {
            baseLabels.current.push(layer.id)
            // MapLibre caches locally drawn Chinese glyphs per font stack.
            // Reuse the destination label stack on phones instead of drawing
            // each character again for the basemap's italic and bold variants.
            const fonts = layer.layout['text-font']
            if (compact && Array.isArray(fonts) && fonts.length === 1 && (fonts[0] === 'Noto Sans Italic' || fonts[0] === 'Noto Sans Bold')) {
              layer.layout['text-font'] = ['Noto Sans Regular']
            }
            layer.layout['text-field'] = labelExpression(current.current.language) as NonNullable<typeof layer.layout>['text-field']
          }
          if (layer.type === 'symbol' && ((layer['source-layer'] === 'poi' && (themeMap || layer.id !== 'poi_transit')) || (themeMap && ['label_other', 'airport'].includes(layer.id)))) {
            basePois.current.push(layer.id)
            layer.layout = { ...layer.layout, visibility: current.current.showAllDetails ? 'visible' : 'none' }
          }
          if (layer.type === 'background') layer.paint = { ...layer.paint, 'background-color': '#f0f1e9' }
          if (layer.id.startsWith('water') && layer.type === 'fill') layer.paint = { ...layer.paint, 'fill-color': '#b8d2d0' }
          if (layer.id.startsWith('landcover') && layer.type === 'fill') layer.paint = { ...layer.paint, 'fill-opacity': 0.3 }
        }
        if (disposed || !container.current) return
        baseColors.current = basemapColors(style)
        const { restoreCamera, focusRegion, focusAreas, scopeBounds } = initialView.current
        const place = current.current.selected
        const points = (themeMap ? current.current.areas : focusAreas ?? []).filter(hasVerifiedPosition)
        const initialExtent = focusRegion?.bounds ?? (points.length
          ? points.reduce((bounds, point) => bounds.extend([point.longitude, point.latitude]), new maplibregl.LngLatBounds())
          : scopeBounds ?? CHINA_BOUNDS)
        const initialCamera = lastCamera.current ?? restoreCamera ?? (place && hasVerifiedPosition(place)
          ? { center: [place.longitude, place.latitude] as [number, number], zoom: 10.5 }
          : { bounds: initialExtent, fitBoundsOptions: { padding: padding(true), maxZoom: themeMap ? 15 : 11 } })
        // Keep map labels crisp at rest while reducing the pixels and blending
        // work on every mobile drag frame. The POI and basemap layers are shared.
        map = new maplibregl.Map({ container: container.current, style, ...initialCamera, minZoom: -2, maxZoom: 17,
          pixelRatio: compact ? Math.min(window.devicePixelRatio, 1.5) : window.devicePixelRatio,
          fadeDuration: compact ? 0 : 300,
          attributionControl: { compact: true }, dragRotate: false, touchPitch: false, pitchWithRotate: false, renderWorldCopies: false,
          locale: { 'AttributionControl.ToggleAttribution': t(current.current.language, 'mapAttribution'), 'AttributionControl.MapFeedback': t(current.current.language, 'mapFeedback') },
        })
        mapRef.current = map
        const collapseInitialAttribution = () => {
          if (mobileAttributionCollapsed || !window.matchMedia(MOBILE_LAYOUT_QUERY).matches) return
          const attribution = container.current?.querySelector<HTMLDetailsElement>('.maplibregl-ctrl-attrib')
          if (!attribution || attribution.classList.contains('maplibregl-attrib-empty')) return
          // MapLibre's compact control initially opens its full text. On a
          // phone it can overlap zoom controls above an expanded results sheet.
          // Collapse it once; keep the native disclosure and every source link.
          attribution.open = false
          attribution.classList.remove('maplibregl-compact-show')
          mobileAttributionCollapsed = true
        }
        map.on('sourcedata', collapseInitialAttribution)
        map.on('styledata', collapseInitialAttribution)
        map.on('resize', collapseInitialAttribution)
        map.touchZoomRotate.disableRotation()
        map.on('movestart', (event) => {
          if (event.originalEvent) beginInteraction()
        })
        map.getCanvas().setAttribute('aria-label', t(current.current.language, 'mapCanvas'))
        map.on('moveend', () => {
          if (!map || !container.current) return
          container.current.dataset.mapCenter = `${map.getCenter().lng.toFixed(4)},${map.getCenter().lat.toFixed(4)}`
          container.current.dataset.mapZoom = map.getZoom().toFixed(2)
          container.current.dataset.tilesLoaded = String(map.areTilesLoaded())
          updateNames()
          onBoundsRef.current?.(mapExtent(map))
          lastCamera.current = mapCamera(map)
          onCameraRef.current?.(lastCamera.current)
        })
        map.on('error', (event) => {
          console.warn('Basemap resource:', event.error?.message)
          // Missing individual tiles or glyphs must not disable the place map.
          // Style fetch, malformed styles and WebGL creation fail in initialize.
        })
        map.on('webglcontextlost', () => { if (!disposed) setStatus('error') })
        map.on('webglcontextrestored', () => { if (!disposed && map?.getSource('selected-area')) setStatus('ready') })
        // Custom layers can be installed as soon as the style is ready. Waiting
        // for load also waits for every visible basemap tile and font request.
        map.once('style.load', () => {
          if (disposed || !map) return
          clearTimeout(timer)
          map.addSource('scenic-areas', { type: 'geojson', data: EMPTY, promoteId: 'slug', cluster: true, clusterMaxZoom: 14, clusterRadius: 42 })
          map.addLayer({ id: 'clusters', type: 'circle', source: 'scenic-areas', filter: ['has', 'point_count'], paint: { 'circle-color': '#2b5a48', 'circle-radius': ['step', ['get', 'point_count'], 21, 10, 25, 40, 30], 'circle-stroke-width': 6, 'circle-stroke-color': '#ffffff', 'circle-stroke-opacity': 0.75 } })
          map.addLayer({ id: 'cluster-count', type: 'symbol', source: 'scenic-areas', filter: ['has', 'point_count'], layout: { 'text-field': ['get', 'point_count_abbreviated'], 'text-font': ['Noto Sans Regular'], 'text-size': 13, 'text-allow-overlap': true }, paint: { 'text-color': '#ffffff' } })
          map.addLayer({ id: 'scenic-points', type: 'circle', source: 'scenic-areas', filter: ['!', ['has', 'point_count']], paint: { 'circle-color': ['case', ['get', 'favorite'], '#c98947', '#2b5a48'], 'circle-radius': 7, 'circle-stroke-width': 3, 'circle-stroke-color': '#ffffff' } })
          map.addLayer({ id: 'scenic-labels', type: 'symbol', source: 'scenic-areas', minzoom: 7, filter: ['!', ['has', 'point_count']], layout: { 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Regular'], 'text-size': 12, 'text-offset': [0, 1.35], 'text-anchor': 'top', 'text-max-width': 10, 'symbol-sort-key': ['get', 'rank'] }, paint: { 'text-color': '#24483c', 'text-halo-color': '#ffffff', 'text-halo-width': 2 } })
          map.addSource('named-areas', { type: 'geojson', data: EMPTY })
          map.addLayer({ id: 'named-points', type: 'circle', source: 'named-areas', paint: { 'circle-color': ['case', ['get', 'favorite'], '#c98947', '#2b5a48'], 'circle-radius': themeMap ? 6.5 : ['case', ['get', 'favorite'], 5.5, 4.5], 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 } })
          map.addLayer({ id: 'named-labels', type: 'symbol', source: 'named-areas', layout: { 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Regular'], 'text-size': ['interpolate', ['linear'], ['zoom'], 2, 11, 7, 12], 'text-variable-anchor': ['top', 'bottom', 'left', 'right'], 'text-radial-offset': themeMap ? 1.15 : .9, 'text-max-width': 11, 'text-padding': 5, 'symbol-sort-key': ['get', 'rank'] }, paint: { 'text-color': '#24483c', 'text-halo-color': '#ffffff', 'text-halo-width': 2 } })
          map.addSource('selected-area', { type: 'geojson', data: EMPTY })
          map.addLayer({ id: 'selected-halo', type: 'circle', source: 'selected-area', paint: { 'circle-radius': 17, 'circle-color': '#bd864c', 'circle-opacity': .22, 'circle-stroke-width': 1, 'circle-stroke-color': '#bd864c' } })
          map.addLayer({ id: 'selected-point', type: 'circle', source: 'selected-area', paint: { 'circle-radius': 8, 'circle-color': '#bd864c', 'circle-stroke-color': '#fff', 'circle-stroke-width': 3 } })
          map.addLayer({ id: 'selected-label', type: 'symbol', source: 'selected-area', layout: { 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Regular'], 'text-size': 12, 'text-offset': [0, 1.5], 'text-anchor': 'top', 'text-max-width': 15, 'text-allow-overlap': true }, paint: { 'text-color': '#684a22', 'text-halo-color': '#fff', 'text-halo-width': 2 } })
          updateSources()
          const clickableLayers = ['selected-point', 'selected-label', ...nameLayers, 'clusters', 'scenic-points', 'scenic-labels']
          const pointLayers = ['selected-point', 'named-points', 'clusters', 'scenic-points']
          map.on('click', async (event) => {
            if (!map) return
            beginInteraction()
            // One handler resolves a single target. Labels and overlapping
            // circles must not fire independent navigation events.
            const hits = map.queryRenderedFeatures(event.point, { layers: clickableLayers })
            // A neighbouring text label can overlap an actual marker on a
            // compact map. A direct hit on the marker takes precedence.
            let feature = hits.find(hit => pointLayers.includes(hit.layer.id)) ?? hits[0]
            if (!feature) {
              const tolerance = window.matchMedia('(pointer: coarse)').matches ? 18 : 9
              const { x, y } = event.point
              const nearby = map.queryRenderedFeatures([[x - tolerance, y - tolerance], [x + tolerance, y + tolerance]], { layers: pointLayers })
              feature = nearby.sort((a, b) => {
                const distance = (item: typeof a) => {
                  if (item.geometry.type !== 'Point') return Infinity
                  const point = map!.project(item.geometry.coordinates as [number, number])
                  return (point.x - x) ** 2 + (point.y - y) ** 2
                }
                return distance(a) - distance(b)
              })[0]
            }
            if (!feature) return
            const properties = feature.properties
            if (feature.layer.id === 'clusters' && feature.geometry.type === 'Point') {
              try {
                const nextZoom = await (map.getSource('scenic-areas') as GeoJSONSource).getClusterExpansionZoom(Number(properties?.cluster_id))
                if (!disposed) map.easeTo({ center: feature.geometry.coordinates as [number, number], zoom: nextZoom + .3, offset: cameraOffset() })
              } catch { /* A filter update may replace the cluster. */ }
              return
            }
            if (nameLayers.includes(feature.layer.id) && Number(properties?.count) > 1) {
              const extent = JSON.parse(String(properties.bounds)) as MapBounds
              map.fitBounds([[extent[0], extent[1]], [extent[2], extent[3]]], { padding: padding(), maxZoom: 16, duration: 650 })
              return
            }
            if (typeof properties?.slug === 'string') onSelectRef.current(properties.slug)
          })
          const hoverInput = window.matchMedia('(any-hover: hover)')
          map.on('mousemove', (event) => {
            if (!map || map.isMoving() || !hoverInput.matches) return
            if (hoverFrame !== undefined) cancelAnimationFrame(hoverFrame)
            hoverFrame = requestAnimationFrame(() => {
              hoverFrame = undefined
              if (!disposed && map && !map.isMoving()) map.getCanvas().style.cursor = map.queryRenderedFeatures(event.point, { layers: clickableLayers }).length ? 'pointer' : ''
            })
          })
          map.on('zoomend', () => { if (!disposed && map) setZoom(map.getZoom()) })
          onBoundsRef.current?.(mapExtent(map))
          lastCamera.current = mapCamera(map)
          onCameraRef.current?.(lastCamera.current)
          setZoom(map.getZoom())
          setStatus('ready')
          onReadyRef.current?.()
          terrainTimer = setTimeout(() => {
            if (disposed || !map) return
            for (const id of deferredTerrain) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', 'visible')
          }, 1500)
        })
      } catch (error) { if (!disposed && !(error instanceof DOMException && error.name === 'AbortError')) setStatus('error') }
    }
    void initialize()
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width && entry.contentRect.height) map?.resize()
    })
    observer.observe(container.current)
    return () => {
      disposed = true
      updateSourcesRef.current = null
      controller.abort()
      clearTimeout(timer)
      clearTimeout(terrainTimer)
      if (hoverFrame !== undefined) cancelAnimationFrame(hoverFrame)
      observer.disconnect()
      map?.remove()
      mapRef.current = null
    }
  }, [retry])

  useEffect(() => {
    const map = mapRef.current
    if (!ready || !map) return
    const sourceId = 'collection-connections'
    const source = map.getSource(sourceId) as GeoJSONSource | undefined
    if (!connections) { source?.setData(EMPTY); return }
    const data = connectionLines(connections)
    if (source) { source.setData(data); return }
    map.addSource(sourceId, { type: 'geojson', data })
    map.addLayer({ id: sourceId, type: 'line', source: sourceId,
      paint: { 'line-color': '#a56638', 'line-width': 3, 'line-dasharray': [2, 2] } }, 'clusters')
  }, [connections, ready])
  useEffect(() => {
    if (ready && mapRef.current) applyMapColors(mapRef.current, baseColors.current, appearance === 'dark')
  }, [ready, appearance])
  useEffect(() => {
    if (ready) updateSourcesRef.current?.()
  }, [areas, favorites, selected, language, mode, ready])
  useEffect(() => {
    const map = mapRef.current
    if (!map || !ready) return
    for (const id of baseLabels.current) map.setLayoutProperty(id, 'text-field', labelExpression(language))
    map.getCanvas().setAttribute('aria-label', t(language, 'mapCanvas'))
    locationMarker.current?.getElement().setAttribute('aria-label', t(language, 'myLocation'))
    const attributionButton = container.current?.querySelector<HTMLButtonElement>('.maplibregl-ctrl-attrib-button')
    attributionButton?.setAttribute('aria-label', t(language, 'mapAttribution'))
    attributionButton?.setAttribute('title', t(language, 'mapAttribution'))
  }, [language, ready])
  useEffect(() => {
    if (!ready || !mapRef.current) return
    for (const id of basePois.current) mapRef.current.setLayoutProperty(id, 'visibility', showAllDetails ? 'visible' : 'none')
  }, [showAllDetails, ready])
  useEffect(() => {
    const map = mapRef.current
    if (!selected || !hasVerifiedPosition(selected)) { lastSelection.current = { key: '', expanded: sheetExpanded }; return }
    focusGuard.current.cancelInitial()
    if (!map || !ready) return
    if (themeMap) {
      if (worldTheme || !map.getBounds().contains([selected.longitude, selected.latitude])) {
        map.easeTo({ center: [selected.longitude, selected.latitude], zoom: worldTheme ? 9 : map.getZoom(), duration: 400 })
      }
      return
    }
    const key = `${selected.slug}:${selected.longitude}:${selected.latitude}`
    // Closing the sheet during a drag must not start a competing camera move.
    const alreadyVisible = lastSelection.current.key === key && (!sheetExpanded || lastSelection.current.expanded)
    lastSelection.current = { key, expanded: sheetExpanded }
    if (alreadyVisible) return
    cancelPendingLocation()
    map.easeTo({ center: [selected.longitude, selected.latitude], zoom: Math.max(map.getZoom(), 10.5), duration: 650, offset: cameraOffset() })
  }, [selected?.slug, selected?.latitude, selected?.longitude, selected?.coordinate_status, sheetExpanded, ready, worldTheme])
  useEffect(() => {
    const map = mapRef.current
    if (!map || !ready || (!focusAreas?.length && !focusRegion)) return
    if (lastFocus.current?.areas === focusAreas && lastFocus.current.region === focusRegion && lastFocus.current.version === focusVersion) return
    // A shared world member opens at the landmark. The explicit Fit theme
    // button still fits the full group on its next focus version.
    if (!lastFocus.current && worldTheme && selected && hasVerifiedPosition(selected)) {
      lastFocus.current = { areas: focusAreas, region: focusRegion, version: focusVersion }
      return
    }
    if (restoreCamera) focusGuard.current.cancelInitial()
    if (!focusGuard.current.claim(focusVersion)) return
    lastFocus.current = { areas: focusAreas, region: focusRegion, version: focusVersion }
    cancelPendingLocation()
    if (focusRegion) { map.fitBounds(focusRegion.bounds, { padding: padding(), maxZoom: 11, duration: 650 }); return }
    const bounds = new maplibregl.LngLatBounds()
    focusAreas?.filter(hasVerifiedPosition).forEach((area) => bounds.extend([area.longitude, area.latitude]))
    if (bounds.isEmpty()) return
    const inset = padding()
    const shortlist = focusAreas === areas && areas.length <= 5
    // Leave horizontal space for marker labels and the mobile map tools.
    if (!themeMap && shortlist && typeof inset !== 'number') { inset.left = 54; inset.right = 82 }
    map.fitBounds(bounds, { padding: inset, maxZoom: themeMap ? 15 : shortlist ? 13 : 10.5, duration: 650 })
  }, [focusVersion, focusAreas, focusRegion, ready])
  useEffect(() => {
    if (!ready || !mapRef.current || !restoreCamera || lastRestore.current === restoreCamera) return
    focusGuard.current.cancelInitial()
    cancelPendingLocation()
    lastRestore.current = restoreCamera
    mapRef.current.jumpTo(restoreCamera)
  }, [restoreCamera, ready])

  useEffect(() => {
    if (!ready || autoLocationAttempted.current) return
    autoLocationAttempted.current = true
    if (!autoLocate || selected || focusRegion || focusAreas?.length || restoreCamera) return
    locate()
  }, [ready, autoLocate])

  return (
    <section className="map-section" aria-label={t(language, 'mapLabel')} data-display-mode={mode} data-map-status={status}>
      <div ref={container} className="map-canvas" />
      <div className="map-context"><span className="map-context-dot" /><span>{withinView ? t(language, 'inView') : resultsScope ?? t(language, 'allRegions')}</span><span className="map-context-divider" /><span className="map-context-count">{t(language, 'pointCount', { count: (withinView ? visibleCount ?? mappedCount : mappedCount).toLocaleString(language === 'zh' ? 'zh-CN' : 'en') })}</span></div>
      {!themeMap && <details className="map-layers" onKeyDown={e => {
        if (e.key === 'Escape') { e.currentTarget.open = false; e.currentTarget.querySelector('summary')?.focus() }
      }} onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) e.currentTarget.open = false }}>
        <summary><Layers size={15}/>{language === 'zh' ? '图层' : 'Layers'}</summary>
        <div className="map-display-switch" role="group" aria-label={t(language, 'displayMode')}>
          {(['names', 'numbers'] as const).map(value => <button key={value} className={mode === value ? 'active' : ''} aria-pressed={mode === value}
            onClick={e => {
              onModeChange?.(value)
              const menu = e.currentTarget.closest('details')
              if (menu) { menu.open = false; menu.querySelector('summary')?.focus() }
            }}>{value === 'names' ? <Type size={14}/> : <Hash size={14}/>}
            {t(language, value === 'names' ? 'namesMode' : 'numbersMode')}</button>)}
        </div>
      </details>}
      {onSearchView && ready && <button className={`map-search-view ${withinView ? 'is-active' : ''}`} onClick={onSearchView}>{withinView ? <Check size={16} /> : <MapPin size={16} />}{t(language, withinView ? 'viewAreaResults' : 'searchThisArea')}</button>}
      <div className="map-tools"><button className="map-tool" onClick={() => { beginInteraction(); mapRef.current?.zoomIn() }} disabled={!ready || zoom >= 17} title={t(language, 'zoomIn')} aria-label={t(language, 'zoomIn')}><Plus size={20} /></button><button className="map-tool" onClick={() => { beginInteraction(); mapRef.current?.zoomOut() }} disabled={!ready || zoom <= -2} title={t(language, 'zoomOut')} aria-label={t(language, 'zoomOut')}><Minus size={20} /></button>{!themeMap && <><button className={`map-tool nearby-map-tool ${locationStatus === 'located' ? 'is-located' : ''}`} onClick={locate} disabled={locationStatus === 'locating'} title={t(language, 'findNearby')} aria-label={t(language, 'findNearby')} aria-busy={locationStatus === 'locating'}><LocateFixed size={20} className={locationStatus === 'locating' ? 'loading-compass' : undefined} /><span>{t(language, 'findNearby')}</span></button><span className="map-tool-divider" /><button className="map-tool map-nationwide" onClick={() => { beginInteraction(); onNationwide?.(); mapRef.current?.fitBounds(CHINA_BOUNDS, { padding: padding(true, false), duration: 650 }) }} disabled={!ready} title={t(language, 'nationwide')} aria-label={t(language, 'nationwide')}><Globe2 size={19} /><span>{t(language, 'nationwideShort')}</span></button></>}</div>
      {locationStatus !== 'idle' && <div className="map-location-status" role="status">{t(language, locationStatus === 'located' ? 'locationFound' : locationStatus, { accuracy: locationAccuracy.toLocaleString(language === 'zh' ? 'zh-CN' : 'en') })}{onChooseCity && locationStatus !== 'located' && locationStatus !== 'locating' && <button className="text-button" onClick={() => { setLocationStatus('idle'); onChooseCity() }}>{language === 'zh' ? '选择地区或城市' : 'Choose a region or city'}</button>}</div>}
      {!themeMap && <div className="map-legend"><span><i className="legend-dot" />{t(language, 'placeLegend')}</span><span><i className="legend-dot saved" />{t(language, 'savedLegend')}</span></div>}
      {status !== 'ready' && <div className={`map-status ${status === 'error' ? 'is-error' : ''}`} role="status">{status !== 'error' ? <Compass size={28} className="loading-compass" /> : <WifiOff size={28} />}<strong>{t(language, offline ? 'mapOffline' : status === 'error' ? 'mapError' : status === 'slow' ? 'mapSlow' : 'mapLoading')}</strong><p>{t(language, status === 'error' ? 'mapErrorBody' : status === 'slow' ? 'mapSlowBody' : 'mapLoadingBody')}</p>{(status === 'error' || status === 'slow') && <button className="text-button" onClick={retryMap}><RotateCcw size={15} />{t(language, 'mapRetry')}</button>}</div>}
    </section>
  )
}
