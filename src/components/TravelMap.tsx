import MapSketch from './MapSketch.tsx'
import MapOverlap from './MapOverlap.tsx'
import { connectionLines } from '../lib/collection-lines.ts'
import { useEffect, useMemo, useRef, useState } from 'react'
import * as maplibregl from 'maplibre-gl'
import type { GeoJSONSource, Map as MapInstance, StyleSpecification } from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import { Check, Compass, Globe2, Hash, Layers, LocateFixed, MapPin, Minus, Plus, RotateCcw, Type, WifiOff, X } from 'lucide-react'
import { hasVerifiedPosition, placeName, type MapBounds, type ScenicArea } from '../lib/scenic.ts'
import { t, type Language } from '../lib/i18n.ts'
import type { Region } from '../lib/regions.ts'
import { MOBILE_LAYOUT_QUERY, mobileMapPadding, themeMapPadding, type MapCamera, type SearchCenter } from '../lib/map-layout.ts'
import { useLocationRequest } from '../hooks/useLocationRequest.ts'
import type { UserLocation } from '../lib/geolocation.ts'
import { useAppearance } from '../lib/appearance.ts'
import { applyMapColors } from '../lib/basemap-appearance.ts'
import { emptyPoints, prepareBasemap, type DisplayMode } from '../lib/map-layers.ts'
import { overlapPlaces, pointLayers, resolveMapHit } from '../lib/map-hits.ts'
import { installPlaceSources, mapExtent, reserveMarker, watchBasemap, type TileNotice } from '../lib/map-sources.ts'
import { createMapFocusGuard } from '../lib/map-focus.ts'
import 'maplibre-gl/dist/maplibre-gl.css'

maplibregl.setWorkerUrl(workerUrl)
const STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty'
const CHINA_BOUNDS: [[number, number], [number, number]] = [[73, 18], [135, 54]]

function mapCamera(map: MapInstance): MapCamera {
  const { lng, lat } = map.getCenter()
  return { center: [lng, lat], zoom: map.getZoom(), bearing: map.getBearing(), pitch: map.getPitch() }
}
interface Props {
  connections?: (ScenicArea | undefined)[]
  themeMap?: boolean
  scopeBounds?: Region['bounds']
  areas: ScenicArea[]; showAllDetails: boolean; favorites: Set<string>; selected: ScenicArea | undefined; language: Language; mode: DisplayMode
  onModeChange?: (mode: DisplayMode) => void; focusAreas: ScenicArea[] | null; focusRegion: Region | null; focusVersion: number
  onSelect: (slug: string) => void; onReadyChange?: (ready: boolean) => void; onBoundsChange?: (bounds: MapBounds) => void
  onInteraction?: () => void; sheetExpanded: boolean
  withinView?: boolean; onSearchView?: () => void; onExitPreview?: () => void; resultsScope?: string; visibleCount?: number
  onLocated?: (point: UserLocation) => void
  locatedPoint?: UserLocation
  searchCenter?: SearchCenter
  onNationwide?: () => void
  onChooseCity?: () => void
  onCameraChange?: (camera: MapCamera) => void; restoreCamera?: MapCamera
}
export default function TravelMap({ connections, themeMap = false, scopeBounds, onLocated, locatedPoint, searchCenter, onChooseCity, onNationwide, areas, showAllDetails, favorites, selected, language, mode, onModeChange, focusAreas, focusRegion, focusVersion, onSelect, onReadyChange, onBoundsChange, onInteraction, sheetExpanded, withinView = false, onSearchView, onExitPreview, resultsScope, visibleCount, onCameraChange, restoreCamera }: Props) {
  const appearance = useAppearance()
  const basemap = useRef<ReturnType<typeof prepareBasemap> | null>(null)
  const container = useRef<HTMLDivElement>(null)
  const mapRef = useRef<MapInstance | null>(null)
  const onSelectRef = useRef(onSelect)
  const onBoundsRef = useRef(onBoundsChange)
  const onInteractionRef = useRef(onInteraction)
  const onCameraRef = useRef(onCameraChange)
  const lastRestore = useRef<MapCamera | undefined>(undefined)
  const lastSelection = useRef({ key: '', expanded: false })
  const lastFocus = useRef<{ areas: ScenicArea[] | null; region: Region | null; version: number } | undefined>(undefined)
  const focusGuard = useRef(createMapFocusGuard())
  const fitted = useRef<{ bounds: maplibregl.LngLatBounds; maxZoom: number; compact: boolean;
    expanded: boolean; ids?: string[] } | null>(null)
  const lastCamera = useRef<MapCamera | undefined>(undefined)
  const updateSourcesRef = useRef<(() => void) | null>(null)
  const initialView = useRef({ restoreCamera, focusRegion, focusAreas, scopeBounds })
  initialView.current = { restoreCamera, focusRegion, focusAreas, scopeBounds }
  const current = useRef({ areas, favorites, selected, language, mode, sheetExpanded, showAllDetails })
  onSelectRef.current = onSelect
  onBoundsRef.current = onBoundsChange
  onInteractionRef.current = onInteraction
  onCameraRef.current = onCameraChange
  current.current = { areas, favorites, selected, language, mode, sheetExpanded, showAllDetails }
  const { status: requestStatus, dismissError, locate: requestPoint, cancel: cancelPendingLocation } = useLocationRequest(onLocated)
  const locationStatus = requestStatus === 'idle' && locatedPoint ? 'located' : requestStatus
  const locationAccuracy = Math.ceil(locatedPoint?.accuracy ?? 0)
  const [status, setStatus] = useState<'loading' | 'slow' | 'ready' | 'error'>('loading')
  const [retry, setRetry] = useState(0)
  const [zoom, setZoom] = useState(3)
  const [overlap, setOverlap] = useState<ScenicArea[]>()
  const [offline, setOffline] = useState(() => !navigator.onLine)
  const [partial, setPartial] = useState(false)
  const [tileNotice, setTileNotice] = useState<TileNotice>()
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
  useEffect(() => {
    if (!overlap) return
    const dismiss = () => setOverlap(undefined)
    window.addEventListener('popstate', dismiss)
    return () => window.removeEventListener('popstate', dismiss)
  }, [overlap])
  useEffect(() => { setOverlap(undefined) }, [mode, ready, selected?.slug, areas])
  useEffect(() => {
    if (!ready || !onReadyChange) return
    onReadyChange(true)
    return () => onReadyChange(false)
  }, [ready, onReadyChange])
  const worldTheme = useMemo(() => themeMap && areas.some(area => area.country_codes?.length), [themeMap, areas])
  const mappedCount = useMemo(() => areas.reduce((n, area) => n + Number(hasVerifiedPosition(area)), 0), [areas])
  function padding(nation = false, expanded = current.current.sheetExpanded) {
    if (themeMap) return themeMapPadding(container.current?.clientWidth ?? 0, container.current?.clientHeight ?? 0)
    if (!window.matchMedia(MOBILE_LAYOUT_QUERY).matches) return nation ? 65 : 70
    const height = container.current?.clientHeight ?? window.innerHeight - 62
    const panel = container.current?.closest('main')?.querySelector('.explorer-panel')
    if (panel instanceof HTMLElement && panel.hidden) return { top: 84, bottom: 38, left: 32, right: 42 }
    const safeArea = panel ? parseFloat(getComputedStyle(panel).paddingBottom) || 0 : 0
    return mobileMapPadding(height, expanded, !!current.current.selected, safeArea, nation)
  }
  function resultPadding(compact: boolean) {
    const inset = padding()
    // Keep short-list markers clear of the search field and zoom rail.
    if (compact && typeof inset !== 'number') { inset.left = 54; inset.right = 82 }
    return inset
  }
  function adjustFit(map: MapInstance, duration: number) {
    const fit = fitted.current
    const view = current.current
    if (!fit || view.selected) return
    if (fit.ids && (fit.ids.length !== view.areas.length || fit.ids.some((id, i) => view.areas[i].slug !== id))) return
    fit.expanded = view.sheetExpanded
    map.fitBounds(fit.bounds, { padding: resultPadding(fit.compact), maxZoom: fit.maxZoom, duration })
  }
  function cameraOffset(expanded = current.current.sheetExpanded): [number, number] {
    const inset = padding(false, expanded)
    return typeof inset === 'number' ? [0, 0] : [(inset.left - inset.right) / 2, (inset.top - inset.bottom) / 2]
  }
  function focusPlace(map: MapInstance, place: ScenicArea, expanded: boolean) {
    map.easeTo({ center: [place.longitude, place.latitude], zoom: Math.max(map.getZoom(), 10.5), duration: 650, offset: cameraOffset(expanded) })
  }

  function beginInteraction() {
    fitted.current = null
    focusGuard.current.cancelInitial()
    cancelPendingLocation()
    onInteractionRef.current?.()
  }
  function retryMap() {
    if (mapRef.current) lastCamera.current = mapCamera(mapRef.current)
    setRetry((value) => value + 1)
  }
  function locate() {
    fitted.current = null
    focusGuard.current.cancelInitial()
    requestPoint()
  }

  useEffect(() => {
    const map = mapRef.current
    const point = locatedPoint ?? searchCenter
    if (!map || !ready) return
    reserveMarker(map, point)
    if (!point) return
    const dot = document.createElement('div')
    dot.className = locatedPoint ? 'user-location-dot' : 'search-center-dot'
    dot.setAttribute('role', 'img')
    dot.setAttribute('aria-label', searchCenter?.label ?? t(language, 'myLocation'))
    const marker = new maplibregl.Marker({ element: dot }).setLngLat([point.longitude, point.latitude]).addTo(map)
    return () => { marker.remove() }
  }, [locatedPoint, searchCenter, language, ready])

  useEffect(() => {
    if (!container.current) return
    let disposed = false
    let map: MapInstance | undefined
    const controller = new AbortController()
    let terrainTimer: ReturnType<typeof setTimeout> | undefined
    let hoverFrame: number | undefined
    let sources: ReturnType<typeof installPlaceSources> | undefined
    let mobileAttributionCollapsed = false
    setStatus('loading')
    setPartial(false)
    const timer = setTimeout(() => { if (!disposed) setStatus((value) => value === 'loading' ? 'slow' : value) }, 18000)
    updateSourcesRef.current = () => {
      if (map?.getSource('selected-area')) sources?.update(current.current)
    }
    async function initialize() {
      try {
        const response = await fetch(STYLE_URL, { signal: controller.signal, cache: retry ? 'reload' : 'default' })
        if (!response.ok) throw new Error('Map style unavailable')
        const style: StyleSpecification = await response.json()
        if (style.version !== 8 || !style.sources || !Array.isArray(style.layers)) throw new Error('Invalid map style')
        if (disposed || !container.current) return
        const compact = window.matchMedia(MOBILE_LAYOUT_QUERY).matches
        const prepared = prepareBasemap(style, compact, themeMap, current.current.language, current.current.showAllDetails)
        basemap.current = prepared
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
          if (event.originalEvent && event.originalEvent.type !== 'resize') beginInteraction()
        })
        map.getCanvas().setAttribute('aria-label', t(current.current.language, 'mapCanvas'))
        const reportViewport = () => {
          if (disposed || !map?.getSource('selected-area') || !container.current) return
          const camera = mapCamera(map)
          container.current.dataset.mapCenter = `${camera.center[0].toFixed(4)},${camera.center[1].toFixed(4)}`
          container.current.dataset.mapZoom = camera.zoom.toFixed(2)
          container.current.dataset.tilesLoaded = String(map.areTilesLoaded())
          const bounds = mapExtent(map)
          sources?.updateNames(current.current, bounds)
          onBoundsRef.current?.(bounds)
          lastCamera.current = camera
          onCameraRef.current?.(camera)
        }
        map.on('moveend', reportViewport)
        map.on('error', (event) => {
          if (disposed) return
          console.warn('Basemap resource:', event.error?.message)
          // A failed vector source can leave gaps even when the browser is online.
          // Keep place layers interactive and offer an explicit retry.
          if ('sourceId' in event && typeof event.sourceId === 'string' && style.sources[event.sourceId]?.type === 'vector') {
            setPartial(true)
          }
        })
        map.on('webglcontextlost', () => { if (!disposed) setStatus('error') })
        // MapLibre restores the serialized style on the next frame, after the
        // WebGL restore event. Reapply feature state only once sources exist.
        map.on('webglcontextrestored', () => { if (!disposed && !sources) retryMap() })
        // Custom layers can be installed as soon as the style is ready. Waiting
        // for load also waits for every visible basemap tile and font request.
        map.on('style.load', () => {
          if (disposed || !map) return
          clearTimeout(timer)
          if (sources) {
            if (!map.getSource('selected-area') || !map.getSource('named-areas') || !map.getSource('scenic-areas')) {
              retryMap()
              return
            }
            sources.restore(current.current)
            reportViewport()
            setStatus('ready')
            return
          }
          sources = installPlaceSources(map, themeMap)
          sources.update(current.current)
          const clickableLayers = [...pointLayers, 'selected-label', 'named-labels', 'scenic-labels']
          map.on('click', async (event) => {
            if (!map?.getSource('selected-area')) return
            beginInteraction()
            const activeMap = map
            const hit = resolveMapHit(map.queryRenderedFeatures(event.point, { layers: clickableLayers }), () => {
              const tolerance = window.matchMedia('(pointer: coarse)').matches ? 18 : 9
              const { x, y } = event.point
              const nearby = activeMap.queryRenderedFeatures([[x - tolerance, y - tolerance], [x + tolerance, y + tolerance]], { layers: pointLayers })
              return nearby.flatMap(feature => {
                if (feature.geometry.type !== 'Point') return []
                const point = activeMap.project(feature.geometry.coordinates as [number, number])
                return [{ feature, distance: Math.hypot(point.x - x, point.y - y) }]
              })
            })
            if (!hit) return
            if (hit.kind === 'places') {
              if (hit.slugs.length === 1) { onSelectRef.current(hit.slugs[0]); return }
              const choices = overlapPlaces(hit.slugs, current.current.areas, current.current.selected)
              if (choices.length > 1) {
                map.getCanvas().focus({ preventScroll: true })
                setOverlap(choices)
              } else if (choices.length) onSelectRef.current(choices[0].slug)
              return
            }
            const { feature } = hit
            const properties = feature.properties
            if (feature.layer.id === 'clusters' && feature.geometry.type === 'Point') {
              try {
                const nextZoom = await (map.getSource('scenic-areas') as GeoJSONSource).getClusterExpansionZoom(Number(properties?.cluster_id))
                if (!disposed) map.easeTo({ center: feature.geometry.coordinates as [number, number], zoom: nextZoom + .3, offset: cameraOffset() })
              } catch { /* A filter update may replace the cluster. */ }
              return
            }
            if (properties?.bounds) {
              const extent = JSON.parse(String(properties.bounds)) as MapBounds
              map.fitBounds([[extent[0], extent[1]], [extent[2], extent[3]]], { padding: padding(), maxZoom: 16, duration: 650 })
              return
            }
          })
          const hoverInput = window.matchMedia('(any-hover: hover)')
          map.on('mousemove', (event) => {
            if (!map || map.isMoving() || !hoverInput.matches) return
            if (hoverFrame !== undefined) cancelAnimationFrame(hoverFrame)
            hoverFrame = requestAnimationFrame(() => {
              hoverFrame = undefined
              if (!disposed && map?.getSource('selected-area') && !map.isMoving()) map.getCanvas().style.cursor = map.queryRenderedFeatures(event.point, { layers: clickableLayers }).length ? 'pointer' : ''
            })
          })
          map.on('zoomend', () => { if (!disposed && map) setZoom(map.getZoom()) })
          reportViewport()
          setZoom(map.getZoom())
          setStatus('ready')
          terrainTimer = setTimeout(() => {
            if (disposed || !map?.getSource('selected-area')) return
            for (const id of prepared.deferredTerrain) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', 'visible')
          }, 1500)
        })
      } catch (error) { if (!disposed && !(error instanceof DOMException && error.name === 'AbortError')) setStatus('error') }
    }
    void initialize()
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      if (!width || !height || !map) return
      map.resize()
      // Rotating the phone can cut off most members of the previous overview.
      // A manual camera movement or a selected place takes precedence.
      if (width > 120 && height > 88) adjustFit(map, 0)
    })
    observer.observe(container.current)
    return () => {
      disposed = true
      updateSourcesRef.current = null
      basemap.current = null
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
    if (!connections) { source?.setData(emptyPoints); return }
    const data = connectionLines(connections)
    if (source) { source.setData(data); return }
    map.addSource(sourceId, { type: 'geojson', data })
    map.addLayer({ id: sourceId, type: 'line', source: sourceId,
      paint: { 'line-color': '#a56638', 'line-width': 3, 'line-dasharray': [2, 2] } }, 'clusters')
  }, [connections, ready])
  useEffect(() => {
    if (ready && mapRef.current && basemap.current) applyMapColors(mapRef.current, basemap.current.colors, appearance === 'dark')
  }, [ready, appearance])
  useEffect(() => {
    if (ready) updateSourcesRef.current?.()
  }, [areas, favorites, selected, language, mode, ready])
  useEffect(() => {
    const map = mapRef.current
    if (!map || !ready) return
    map.getCanvas().setAttribute('aria-label', t(language, 'mapCanvas'))
    const attributionButton = container.current?.querySelector<HTMLButtonElement>('.maplibregl-ctrl-attrib-button')
    attributionButton?.setAttribute('aria-label', t(language, 'mapAttribution'))
    attributionButton?.setAttribute('title', t(language, 'mapAttribution'))
  }, [language, ready])
  useEffect(() => {
    if (ready && mapRef.current) basemap.current?.update(mapRef.current, language, showAllDetails)
  }, [language, showAllDetails, ready])
  useEffect(() => {
    const map = mapRef.current
    if (!selected || !hasVerifiedPosition(selected)) { lastSelection.current = { key: '', expanded: sheetExpanded }; return }
    focusGuard.current.cancelInitial()
    if (!map || !ready) return
    fitted.current = null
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
    focusPlace(map, selected, sheetExpanded)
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
    fitted.current = null
    if (focusRegion) { map.fitBounds(focusRegion.bounds, { padding: padding(), maxZoom: 11, duration: 650 }); return }
    const bounds = new maplibregl.LngLatBounds()
    focusAreas?.filter(hasVerifiedPosition).forEach((area) => bounds.extend([area.longitude, area.latitude]))
    if (bounds.isEmpty()) return
    // The origin is a reference, never an extra result. It may be outside
    // the envelope of all matches, especially with a narrow interest.
    const origin = !onExitPreview && !selected && (searchCenter ?? locatedPoint)
    if (origin) bounds.extend([origin.longitude, origin.latitude])
    const compact = !themeMap && !!focusAreas && (focusAreas.length <= 8 || !!origin)
    const maxZoom = themeMap ? 15 : origin ? 14 : compact && focusAreas!.length <= 5 ? 13 : 10.5
    if (themeMap || (compact && !withinView && !selected)) {
      fitted.current = { bounds, maxZoom, compact, expanded: sheetExpanded,
        ids: themeMap ? undefined : focusAreas?.map(place => place.slug) }
    }
    map.fitBounds(bounds, { padding: resultPadding(compact), maxZoom, duration: 650 })
  }, [focusVersion, focusAreas, focusRegion, ready])
  useEffect(() => {
    if (!ready || !mapRef.current || !restoreCamera || lastRestore.current === restoreCamera) return
    focusGuard.current.cancelInitial()
    cancelPendingLocation()
    fitted.current = null
    lastRestore.current = restoreCamera
    mapRef.current.jumpTo(restoreCamera)
  }, [restoreCamera, ready])
  useEffect(() => {
    // Only reframe an untouched automatic selection. A drag, a viewport
    // search and a restored history entry must keep the visitor's camera.
    if (withinView) { fitted.current = null; return }
    if (!ready || !mapRef.current || !fitted.current?.ids || fitted.current.expanded === sheetExpanded ||
        !window.matchMedia(MOBILE_LAYOUT_QUERY).matches) return
    adjustFit(mapRef.current, 300)
  }, [ready, withinView, sheetExpanded])

  useEffect(() => {
    setTileNotice(undefined)
    const map = mapRef.current
    const ids = basemap.current?.vectorSources
    if (!ready || partial || offline || !map || !ids?.length) return
    return watchBasemap(map, ids, setTileNotice)
  }, [ready, partial, offline, focusVersion])

  const notice = offline ? 'mapOfflineReady' : partial ? 'mapPartial'
    : tileNotice === 'loading' ? 'mapTilesLoading' : tileNotice === 'timeout' ? 'mapTilesTimeout' : undefined
  return (
    <section className="map-section" aria-label={t(language, 'mapLabel')} data-display-mode={mode} data-map-status={status}>
      <div ref={container} className="map-canvas" />
      {(!themeMap || !notice) && <div className="map-context"><span className="map-context-dot" /><span>{withinView ? t(language, 'inView') : resultsScope ?? t(language, 'allRegions')}</span>{mappedCount > 0 && <><span className="map-context-divider" /><span className="map-context-count">{t(language, 'pointCount', { count: (withinView ? visibleCount ?? mappedCount : mappedCount).toLocaleString(language === 'zh' ? 'zh-CN' : 'en') })}</span></>}</div>}
      {!themeMap && <details className="map-layers" onKeyDown={e => {
        if (e.key === 'Escape' && e.currentTarget.open) {
          e.preventDefault()
          e.stopPropagation()
          e.currentTarget.open = false
          e.currentTarget.querySelector('summary')?.focus()
        }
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
      {onExitPreview && ready && <button className="map-search-view map-pair-close" onClick={onExitPreview}><X size={16}/>{language === 'zh' ? '返回原地图' : 'Back to map'}</button>}
      {!onExitPreview && !themeMap && ready && (selected && hasVerifiedPosition(selected)
        ? <button type="button" className="map-search-view map-recenter" title={placeName(selected, language)}
          onClick={() => { beginInteraction(); if (mapRef.current) focusPlace(mapRef.current, selected, false) }}>
          <MapPin size={16}/>{language === 'zh' ? '回到该地点' : 'Back to place'}
        </button>
        : onSearchView && <button className={`map-search-view ${withinView ? 'is-active' : ''}`} onClick={onSearchView}>{withinView ? <Check size={16} /> : <MapPin size={16} />}{t(language, withinView ? 'viewAreaResults' : 'searchThisArea')}</button>)}
      {overlap && ready && <MapOverlap places={overlap} selected={selected?.slug} favorites={favorites} language={language}
        onClose={() => setOverlap(undefined)} onSelect={slug => { setOverlap(undefined); onSelect(slug) }}/>}
      <div className="map-tools"><button className="map-tool" onClick={() => { beginInteraction(); mapRef.current?.zoomIn() }} disabled={!ready || zoom >= 17} title={t(language, 'zoomIn')} aria-label={t(language, 'zoomIn')}><Plus size={20} /></button><button className="map-tool" onClick={() => { beginInteraction(); mapRef.current?.zoomOut() }} disabled={!ready || zoom <= -2} title={t(language, 'zoomOut')} aria-label={t(language, 'zoomOut')}><Minus size={20} /></button>{!themeMap && <><button className={`map-tool nearby-map-tool ${locationStatus === 'located' ? 'is-located' : ''}`} onClick={locate} disabled={locationStatus === 'locating'} title={t(language, 'findNearby')} aria-label={t(language, 'findNearby')} aria-busy={locationStatus === 'locating'}><LocateFixed size={20} className={locationStatus === 'locating' ? 'loading-compass' : undefined} /><span>{t(language, 'findNearby')}</span></button><span className="map-tool-divider" /><button className="map-tool map-nationwide" onClick={() => { beginInteraction(); onNationwide?.(); mapRef.current?.fitBounds(CHINA_BOUNDS, { padding: padding(true, false), duration: 650 }) }} disabled={!ready} title={t(language, 'nationwide')} aria-label={t(language, 'nationwide')}><Globe2 size={19} /><span>{t(language, 'nationwideShort')}</span></button></>}</div>
      {locationStatus !== 'idle' && <div className="map-location-status" role="status">{t(language, locationStatus === 'located' ? 'locationFound' : locationStatus, { accuracy: locationAccuracy.toLocaleString(language === 'zh' ? 'zh-CN' : 'en') })}{onChooseCity && locationStatus !== 'located' && locationStatus !== 'locating' && <button className="text-button" onClick={() => { dismissError(); onChooseCity() }}>{language === 'zh' ? '选择地区或城市' : 'Choose a region or city'}</button>}</div>}
      {!themeMap && <div className="map-legend"><span><i className="legend-dot" />{t(language, 'placeLegend')}</span><span><i className="legend-dot saved" />{t(language, 'savedLegend')}</span></div>}
      {ready && notice && <div className="map-network" role="status">
        {notice === 'mapTilesLoading' ? <Compass size={16} aria-hidden="true" className="loading-compass" /> : <WifiOff size={16} aria-hidden="true" />}
        <span>{t(language, notice)}</span>
        {!offline && notice !== 'mapTilesLoading' && <button type="button" className="text-button" onClick={retryMap}>{t(language, 'retry')}</button>}
      </div>}
      {(status === 'error' || status === 'slow') && <MapSketch areas={areas} selected={selected} searchCenter={searchCenter} favorites={favorites} language={language} onSelect={onSelect}/>}
      {status !== 'ready' && <div className={`map-status ${status === 'error' ? 'is-error' : ''}`} role="status">{status !== 'error' ? <Compass size={28} className="loading-compass" /> : <WifiOff size={28} />}<strong>{t(language, offline ? 'mapOffline' : status === 'error' ? 'mapError' : status === 'slow' ? 'mapSlow' : 'mapLoading')}</strong><p>{t(language, status === 'error' ? 'mapErrorBody' : status === 'slow' ? 'mapSlowBody' : 'mapLoadingBody')}</p>{(status === 'error' || status === 'slow') && <button className="text-button" onClick={retryMap}><RotateCcw size={15} />{t(language, 'mapRetry')}</button>}</div>}
    </section>
  )
}
