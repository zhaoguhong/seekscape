import { lazy, Suspense, useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, Bookmark, Check, ChevronDown, ChevronUp, Compass, Info, MapPin, Search, SlidersHorizontal, Sparkles, X } from 'lucide-react'
import { PLACE_CATEGORIES, SCENIC_GRADES, getCategories, getScope, inBounds, positionLabel, locationName, matchesGrade, matchesSearch, nearbyPlaces, placeName, sortAreas, sortSearchResults, type MapBounds, type PlaceCategory, type PlaceScope, type ScenicArea } from './lib/scenic.ts'
import { loadOsmDetails } from './lib/datasets.ts'
import { matchingCities } from './lib/local-catalog.ts'
import { updateSavedPreview } from './lib/saved-preview.ts'
import { useVisibleViewport } from './hooks/useVisibleViewport.ts'
import { useCityDirectory, usePlaceCatalog } from './hooks/useLocalCatalog.ts'
import { nearbyLine, recommendNearby, regionalOutings, siteHighlights, type NearbyView } from './lib/nearby-discovery.ts'
import { nearbyRadii, type NearbyRadius } from './lib/geo.ts'
import { useFavorites, useLanguage, toggleLanguage, currentFavorites, persistFavorites, publishFavorites } from './lib/visit-preferences.ts'
import { subscribeNavigation, rememberView, siteView } from './lib/site-navigation.ts'
import EmptyResults from './components/EmptyResults.tsx'
import PanelEdge from './components/PanelEdge.tsx'
import SiteHeader from './components/SiteHeader.tsx'
import SheetHandle from './components/SheetHandle.tsx'
import ThemeContext from './components/ThemeContext.tsx'
import AreaCard from './components/AreaCard.tsx'
import { t } from './lib/i18n.ts'
import { BROWSE_REGIONS, getRegion, placeRegion, REGIONS, regionName, type Region } from './lib/regions.ts'
import { DISCOVERY_KEY, isTravelPlace, readDiscoveryMode, visibleInDiscovery, type DiscoveryMode } from './lib/discovery.ts'
import { MOBILE_LAYOUT_QUERY, type MapCamera } from './lib/map-layout.ts'
import { emptyExplorerSnapshot, explorerUrl, readExplorerEntry, type ExplorerSnapshot } from './lib/navigation.ts'
import { SAVED_PLANS_KEY, persistImportedBackup, collectionMembers, isInCollection, readSavedPlans, saveSavedPlans, type SavedPlans } from './lib/saved-plans.ts'

const TravelMap = lazy(() => import('./components/TravelMap.tsx'))
const AreaDetail = lazy(() => import('./components/AreaDetail.tsx'))
const SourcesDialog = lazy(() => import('./components/SourcesDialog.tsx'))
const SavedTools = lazy(() => import('./components/SavedTools.tsx'))
const SavedPlaceEditor = lazy(() => import('./components/SavedTools.tsx').then(module => ({ default: module.SavedPlaceEditor })))
type ToastKey = 'addedToast' | 'removedToast' | 'storageToast' | 'sharedToast' | 'shareError' | 'savedStorageError' | 'restoredToast'

export default function App({ active }: { active: boolean }) {
  const [initialSnapshot] = useState(() => readExplorerEntry(new URL(window.location.href), window.history.state))
  const [startingRegions] = useState(() => {
    const day = Math.floor(Date.now() / 86_400_000)
    return Array.from({ length: 3 }, (_, i) => REGIONS[(day * 3 + i) % REGIONS.length])
  })
  const params = new URLSearchParams(location.search)
  const themeId = params.get('fromTheme') ?? ''
  const member = params.get('fromMember')
  const origin = /^[a-z0-9-]+$/.test(themeId) && member ? { id: themeId, slug: member } : undefined
  const language = useLanguage()
  const [query, setQuery] = useState(initialSnapshot.query)
  const deferredQuery = useDeferredValue(query)
  const [province, setProvince] = useState(initialSnapshot.province)
  const [city, setCity] = useState(initialSnapshot.city)
  const [scope, setScope] = useState<PlaceScope | ''>(initialSnapshot.scope)
  const [advancedFilters, setAdvancedFilters] = useState(false)
  const [desktopFiltersExpanded, setDesktopFiltersExpanded] = useState(() => !!(initialSnapshot.category || initialSnapshot.grade || initialSnapshot.scope))
  const [discoveryMode, setDiscoveryMode] = useState<DiscoveryMode>(() => { try { return readDiscoveryMode(localStorage.getItem(DISCOVERY_KEY)) } catch { return 'travel' } })
  const pendingScopeFocus = useRef<{ province: string; city: string } | null>(null)
  const pendingNearbyFocus = useRef<NearbyView>(undefined)
  const [outings, setOutings] = useState(initialSnapshot.outings)
  const [nearbyView, setNearbyView] = useState<NearbyView | undefined>(initialSnapshot.nearbyView)
  const [withinView, setWithinView] = useState(initialSnapshot.withinView)
  const [mapBounds, setMapBounds] = useState<MapBounds | null>(null)
  const [category, setCategory] = useState<PlaceCategory | ''>(initialSnapshot.category)
  const [grade, setGrade] = useState(initialSnapshot.grade)
  const [view, setView] = useState<'explore' | 'saved'>(initialSnapshot.view)
  const favorites = useFavorites()
  const [plans, setPlans] = useState(() => { try { return readSavedPlans(window.localStorage) } catch { return readSavedPlans({ getItem: () => null }) } })
  const [selectedCollection, setSelectedCollection] = useState(initialSnapshot.selectedCollection)
  const [lineCollection, setLineCollection] = useState('')
  const [selectedSlug, setSelectedSlug] = useState<string | undefined>(initialSnapshot.selectedSlug)
  const [selectedDetails, setSelectedDetails] = useState<{ slug: string; fields: Partial<ScenicArea> } | null>(null)
  const [detailsError, setDetailsError] = useState(false)
  const [detailRetry, setDetailRetry] = useState(0)
  const [sourcesOpen, setSourcesOpen] = useState(false)
  const [panelHidden, setPanelHidden] = useState(!!initialSnapshot.panelHidden)
  const [sheetExpanded, setSheetExpanded] = useState(initialSnapshot.sheetExpanded || !!(origin && origin.slug === initialSnapshot.selectedSlug))
  const [sheetFull, setSheetFull] = useState(!!initialSnapshot.sheetFull)
  const [sheetTab, setSheetTab] = useState<'filters' | 'results'>(initialSnapshot.sheetTab)
  const [visibleCount, setVisibleCount] = useState(initialSnapshot.visibleCount)
  const [toast, setToast] = useState<{ key: ToastKey; undoSlug?: string } | null>(null)
  const [toastPaused, setToastPaused] = useState(false)
  const showToast = useCallback((key: ToastKey, undoSlug?: string) => { setToastPaused(false); setToast({ key, undoSlug }) }, [])
  const desktopSearchRef = useRef<HTMLInputElement>(null)
  const mobileSearchRef = useRef<HTMLInputElement>(null)
  const [mapReady, setMapReady] = useState(false)
  useEffect(() => { if (!active) setMapReady(false) }, [active])
  const [mapMode, setMapMode] = useState<'names' | 'numbers'>(initialSnapshot.mapMode ?? 'names')
  const [focusAreas, setFocusAreas] = useState<ScenicArea[] | null>(null)
  const [focusRegion, setFocusRegion] = useState<Region | null>(null)
  const [focusVersion, setFocusVersion] = useState(0)
  const initialFocusPending = useRef(!initialSnapshot.camera && !initialSnapshot.selectedSlug && !!(initialSnapshot.query || initialSnapshot.province || initialSnapshot.city || initialSnapshot.category || initialSnapshot.grade || initialSnapshot.scope))
  const listRef = useRef<HTMLDivElement>(null)
  const appShellRef = useRef<HTMLDivElement>(null)
  const [restoreCamera, setRestoreCamera] = useState<MapCamera | undefined>(initialSnapshot.camera)
  const cameraRef = useRef<MapCamera>(initialSnapshot.camera)
  const listPositionRef = useRef({ scrollTop: initialSnapshot.scrollTop, focusSlug: initialSnapshot.focusSlug })
  const pendingRestoreRef = useRef<ExplorerSnapshot | null>(initialSnapshot.scrollTop || initialSnapshot.focusSlug || initialSnapshot.visibleCount > 30 ? initialSnapshot : null)
  const historyTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const emptySavedView = view === 'saved' && favorites.size === 0 && !plans.visited?.length && !selectedSlug && !nearbyView
  const browsingRegion = view === 'explore' && !nearbyView
  const savedScope = view === 'saved' ? favorites : undefined
  const lookupIds = useMemo(() => {
    if (nearbyView || emptySavedView) return undefined
    if (savedScope) return [...new Set([...savedScope, ...(plans.visited ?? []), ...(selectedSlug ? [selectedSlug] : [])])]
    if (selectedSlug && !province && !city) return [selectedSlug]
  }, [nearbyView, emptySavedView, savedScope, plans.visited, selectedSlug, province, city])
  const { directory, failed: directoryFailed, retry: retryDirectory } = useCityDirectory(active && (!!nearbyView || !!lookupIds || (browsingRegion && !!(province || city || query))))
  const localRegion = useMemo(() => {
    if (!browsingRegion) return ''
    if (province || !city || !directory) return province
    const regions = Object.keys(directory.regions).filter(id => directory.regions[id].some(item => item.city === city))
    return regions.length === 1 ? regions[0] : ''
  }, [browsingRegion, province, city, directory])
  const { areas, nearbyAreas, neighborError, retryNeighbors, lookup, metadata, loadState, receivedCount, retryCatalog } = usePlaceCatalog(
    localRegion, city, directory, {
      ids: lookupIds, center: nearbyView, query: view === 'explore' ? deferredQuery : '', directoryFailed, retryDirectory,
      active, mapReady, seedOnly: emptySavedView, selectedSlug,
      enabled: !browsingRegion || !city || !!directory || directoryFailed,
      urgent: !!(query || province || city || category || grade || scope || selectedSlug || sheetExpanded || view === 'saved' || discoveryMode === 'all' || withinView || nearbyView),
    })
  const snapshotRef = useRef<ExplorerSnapshot>(initialSnapshot)
  snapshotRef.current = { nearbyView, outings, query, province, city, scope, category, grade, view, withinView, selectedSlug,
    selectedCollection, visibleCount, sheetExpanded, sheetFull, sheetTab, panelHidden, mapMode, ...listPositionRef.current, camera: cameraRef.current }

  const captureSnapshot = useCallback((): ExplorerSnapshot => ({ ...snapshotRef.current,
    scrollTop: listRef.current?.getClientRects().length ? listRef.current.scrollTop : listPositionRef.current.scrollTop, camera: cameraRef.current }), [])
  const saveHistory = useCallback((snapshot: ExplorerSnapshot, push = false) => {
    clearTimeout(historyTimerRef.current)
    if (siteView(new URL(location.href)) === 'themes') return
    const state = { seekscape: { version: 2, view: snapshot.view, snapshot,
      hasParent: push || window.history.state?.seekscape?.hasParent === true || window.history.state?.fromSiteLink === true } }
    window.history[push ? 'pushState' : 'replaceState'](state, '', explorerUrl(new URL(window.location.href), snapshot))
    rememberView()
  }, [])
  // Persist a discrete list selection before a reload can start. Camera and
  // scrolling updates are still coalesced by the history timer.
  useLayoutEffect(() => {
    if (active && view === 'saved') saveHistory(captureSnapshot())
  }, [active, view, selectedCollection, captureSnapshot, saveHistory])
  const scheduleHistory = useCallback(() => {
    clearTimeout(historyTimerRef.current)
    historyTimerRef.current = setTimeout(() => saveHistory(captureSnapshot()), 400)
  }, [captureSnapshot, saveHistory])
  const restoreSnapshot = useCallback((snapshot: ExplorerSnapshot) => {
    setPanelHidden(!!snapshot.panelHidden)
    setSheetFull(!!snapshot.sheetFull)
    if (snapshot.mapMode) setMapMode(snapshot.mapMode)
    pendingRestoreRef.current = snapshot
    listPositionRef.current = { scrollTop: snapshot.scrollTop, focusSlug: snapshot.focusSlug }
    setOutings(snapshot.outings)
    setNearbyView(snapshot.nearbyView)
    setQuery(snapshot.query); setProvince(snapshot.province); setCity(snapshot.city); setScope(snapshot.scope)
    setCategory(snapshot.category); setGrade(snapshot.grade); setView(snapshot.view); setWithinView(snapshot.withinView)
    setSelectedSlug(snapshot.selectedSlug); setSelectedCollection(snapshot.selectedCollection); setVisibleCount(snapshot.visibleCount)
    setSheetTab(snapshot.sheetTab); setSheetExpanded(snapshot.sheetExpanded)
    setFocusAreas(null); setFocusRegion(null)
    cameraRef.current = snapshot.camera
    setRestoreCamera(snapshot.camera)
  }, [])
  useEffect(() => {
    const flush = () => {
      if (siteView(new URL(location.href)) !== 'themes') saveHistory(captureSnapshot())
    }
    const onPopState = () => {
      clearTimeout(historyTimerRef.current)
      const url = new URL(location.href)
      if (siteView(url) === 'themes') return
      const next = readExplorerEntry(url, history.state)
      if (!history.state?.seekscape?.snapshot && url.searchParams.get('fromMember') === next.selectedSlug) next.sheetExpanded = true
      restoreSnapshot(next)
      if (next.view === 'saved' && !next.camera) {
        setFocusAreas(areas.filter(area => currentFavorites().has(area.slug)))
        setFocusVersion(version => version + 1)
      }
    }
    window.addEventListener('pagehide', flush)
    window.addEventListener('seekscape:before-navigation', flush)
    const unsubscribe = subscribeNavigation(onPopState)
    return () => {
      window.removeEventListener('pagehide', flush)
      window.removeEventListener('seekscape:before-navigation', flush)
      unsubscribe()
    }
  }, [captureSnapshot, saveHistory, restoreSnapshot, areas])
  useEffect(() => { scheduleHistory() }, [query, province, city, scope, category, grade, view, withinView, nearbyView, outings, selectedSlug, selectedCollection, visibleCount, sheetExpanded, sheetFull, sheetTab, panelHidden, mapMode, scheduleHistory])
  useEffect(() => () => clearTimeout(historyTimerRef.current), [])
  useLayoutEffect(() => {
    const pending = pendingRestoreRef.current
    if (!pending) {
      if (!selectedSlug && listRef.current?.getClientRects().length) listRef.current.scrollTop = listPositionRef.current.scrollTop
      return
    }
    if (query !== deferredQuery || (!selectedSlug && (loadState === 'loading' || (pending.focusSlug && !lookup.byId.has(pending.focusSlug) && loadState === 'partial')))) return
    // Run after filter effects and layout. A restored search must not be reset
    // by the pagination effect or by deferred-query rendering.
    const frame = requestAnimationFrame(() => {
      if (pendingRestoreRef.current !== pending) return
      if (!selectedSlug && listRef.current?.getClientRects().length) {
        listRef.current.scrollTop = pending.scrollTop
        if (pending.focusSlug) listRef.current.querySelector<HTMLButtonElement>(`[data-place-id="${CSS.escape(pending.focusSlug)}"]`)?.focus({ preventScroll: true })
      }
      pendingRestoreRef.current = null
    })
    return () => cancelAnimationFrame(frame)
  }, [loadState, lookup, selectedSlug, query, deferredQuery, view, visibleCount, sheetExpanded, sheetTab, province, city, category, grade, scope, selectedCollection, nearbyView])
  useEffect(() => {
    if (selectedCollection && !plans.collections.some(collection => collection.id === selectedCollection)) setSelectedCollection('')
  }, [plans, selectedCollection])

  useVisibleViewport(appShellRef)

  useEffect(() => {
    const listen = (event: StorageEvent) => {
      if (event.key === SAVED_PLANS_KEY || event.key === null) {
        try { setPlans(readSavedPlans(window.localStorage)) } catch { /* Keep this visit's notes when storage is unavailable. */ }
      }
      if (event.key === DISCOVERY_KEY || event.key === null) setDiscoveryMode(readDiscoveryMode(event.newValue))
    }
    window.addEventListener('storage', listen)
    return () => window.removeEventListener('storage', listen)
  }, [])
  useEffect(() => {
    if (!toast || toastPaused) return
    const timer = setTimeout(() => setToast(null), toast.undoSlug ? 6500 : 3500)
    return () => clearTimeout(timer)
  }, [toast, toastPaused])
  useEffect(() => {
    if (pendingRestoreRef.current) return
    setVisibleCount(30)
    listPositionRef.current = { scrollTop: 0, focusSlug: undefined }
    listRef.current?.scrollTo({ top: 0 })
  }, [deferredQuery, province, city, scope, category, grade, view, withinView, withinView && !selectedSlug ? mapBounds : null, discoveryMode, selectedCollection, outings, nearbyView])

  const selectedBase = selectedSlug ? lookup.byId.get(selectedSlug) : undefined
  const selected = useMemo(() => {
    if (!selectedBase) return undefined
    const details = selectedDetails?.slug === selectedBase.slug ? selectedDetails.fields : {}
    return { ...selectedBase, ...details, guide_links: { ...selectedBase.guide_links, ...details.guide_links } }
  }, [selectedBase, selectedDetails])
  useEffect(() => {
    if (!active) return
    document.title = selected ? [placeName(selected, language), locationName(selected, language), language === 'zh' ? '寻境' : 'Seekscape'].filter(Boolean).join(' · ') : t(language, 'siteTitle')
    document.querySelector('meta[name="description"]')?.setAttribute('content', t(language, 'siteDescription'))
  }, [language, active, selected])
  useEffect(() => {
    setDetailsError(false)
    if (selectedBase?.source_id !== 'openstreetmap') return
    let active = true
    void loadOsmDetails(getRegion(selectedBase.province_zh)!.id).then((details) => {
      if (active) setSelectedDetails({ slug: selectedBase.slug, fields: details[selectedBase.slug] ?? {} })
    }).catch(() => { if (active) setDetailsError(true) })
    return () => { active = false }
  }, [selectedBase, detailRetry])
  const travelAreas = lookup.travelAreas
  const detailPlaces = useMemo(() => selectedBase ? nearbyPlaces(selectedBase, nearbyAreas, Infinity) : [], [selectedBase, nearbyAreas])
  const highlights = useMemo(() => selectedBase ? siteHighlights(selectedBase, nearbyAreas) : [], [selectedBase, nearbyAreas])
  const nearby = useMemo(() => recommendNearby(detailPlaces, undefined, selectedBase), [selectedBase, detailPlaces])
  const nearbyPlacesInRange = useMemo(() => nearbyView ? nearbyPlaces(nearbyView, areas, Infinity, nearbyView.radius) : [], [nearbyView?.latitude, nearbyView?.longitude, nearbyView?.radius, areas])
  const nearbyResults = useMemo(() => nearbyView?.all ? nearbyPlacesInRange : recommendNearby(nearbyPlacesInRange, nearbyView?.interest, nearbyView?.originSlug ? lookup.byId.get(nearbyView.originSlug) : undefined), [nearbyView, nearbyPlacesInRange, lookup])
  useEffect(() => {
    if (!mapReady || !nearbyView || pendingNearbyFocus.current !== nearbyView || selectedSlug) return
    if (loadState !== 'ready' && loadState !== 'partial-error') return
    pendingNearbyFocus.current = undefined
    if (!nearbyResults.length) return
    setFocusAreas(nearbyResults)
    setFocusRegion(null)
    setFocusVersion(version => version + 1)
  }, [nearbyView, nearbyResults, loadState, selectedSlug, mapReady])
  const savedAreas = useMemo(() => sortAreas([...favorites].flatMap(slug => { const area = lookup.byId.get(slug); return area ? [area] : [] })), [lookup, favorites])
  const savedCount = favorites.size
  const collectionIds = useMemo(() => view === 'saved' ? collectionMembers(plans, favorites, selectedCollection) : [], [view, plans, favorites, selectedCollection])
  const orderedPlaces = useMemo(() => collectionIds.map(id => lookup.byId.get(id)), [lookup, collectionIds])
  const collectionAreas = useMemo(() => orderedPlaces.filter((place): place is ScenicArea => !!place), [orderedPlaces])
  const showConnections = view === 'saved' && !!selectedCollection && lineCollection === selectedCollection && !nearbyView && !selectedSlug
  const candidates = view === 'saved' ? (selectedCollection ? collectionAreas : savedAreas) : province ? lookup.byRegion.get(province) ?? [] : areas
  const collectionEmpty = view === 'saved' && !!selectedCollection && ![...favorites].some(slug => isInCollection(plans, slug, selectedCollection))
  const matchesFilters = useCallback((area: ScenicArea, region = province, search = deferredQuery, targetCity = city) => (!region || placeRegion(area)?.id === region) && (!targetCity || area.city_zh === targetCity) && (!scope || getScope(area) === scope) && (!category || getCategories(area).includes(category)) && matchesGrade(area, grade) && (view !== 'saved' || (favorites.has(area.slug) && isInCollection(plans, area.slug, selectedCollection))) && matchesSearch(area, search), [province, city, scope, deferredQuery, category, grade, view, favorites, plans, selectedCollection])
  const matched = useMemo(() => !province && !city && !scope && !category && !grade && view === 'explore' && !deferredQuery.trim() ? areas : candidates.filter((area) => matchesFilters(area)), [areas, candidates, matchesFilters, province, city, scope, category, grade, view, deferredQuery])
  const filtered = useMemo(() => {
    if (view === 'saved' || discoveryMode === 'all') return matched
    if (matched === areas && !deferredQuery.trim()) {
      const extraFavorite = [...favorites].some(id => {
        const place = lookup.byId.get(id)
        return place && !isTravelPlace(place)
      })
      if (!extraFavorite) return travelAreas
    }
    return matched.filter(area => visibleInDiscovery(area, discoveryMode, deferredQuery, favorites.has(area.slug)))
  }, [matched, areas, travelAreas, view, discoveryMode, deferredQuery, favorites, lookup])
  const hiddenCount = useMemo(() => view === 'saved' || discoveryMode === 'all' ? 0 : withinView && mapBounds ? matched.reduce((n, area) => n + Number(inBounds(area, mapBounds) && !visibleInDiscovery(area, discoveryMode, deferredQuery, favorites.has(area.slug))), 0) : matched.length - filtered.length, [view, discoveryMode, withinView, mapBounds, matched, filtered, deferredQuery, favorites])
  const hiddenExample = useMemo(() => hiddenCount && deferredQuery.trim() ? matched.find(area =>
    (!withinView || !mapBounds || inBounds(area, mapBounds)) && !visibleInDiscovery(area, discoveryMode, deferredQuery, favorites.has(area.slug))) : undefined,
    [hiddenCount, deferredQuery, matched, withinView, mapBounds, discoveryMode, favorites])
  const regional = browsingRegion && !!(province || city) && discoveryMode === 'travel' &&
    !deferredQuery.trim() && !withinView && !category && !scope && !grade
  const overview = useMemo(() => regional ? regionalOutings(filtered, language, !city) : undefined, [regional, filtered, language, city])
  const picks = useMemo(() => overview && outings !== 'all' ? overview.select(outings) : undefined, [overview, outings])
  const listed = useMemo(() => {
    if (picks) return picks
    if (nearbyView) return nearbyResults
    const places = withinView && mapBounds ? filtered.filter((area) => inBounds(area, mapBounds)) : filtered
    return deferredQuery.trim() ? sortSearchResults(places, deferredQuery) : places
  }, [withinView, mapBounds, filtered, deferredQuery, nearbyView, nearbyResults, picks])
  const detailMapPlaces = useMemo(() => [...highlights, ...nearby], [highlights, nearby])
  const mapPlaces = selected && highlights.length && view === 'explore' && discoveryMode !== 'all'
    ? detailMapPlaces : picks ?? (nearbyView ? nearbyResults : filtered)
  const searchRegion = city ? undefined : getRegion(province || query)
  const regionHasNoData = !!searchRegion && !lookup.byRegion.has(searchRegion.id)
  const scopeBounds = useMemo((): Region['bounds'] | undefined => {
    if (!localRegion) return undefined
    const bounds = city && directory?.regions[localRegion]?.find(row => row.city === city)?.bounds
    return bounds ? [[bounds[0], bounds[1]], [bounds[2], bounds[3]]] : getRegion(localRegion)?.bounds
  }, [localRegion, city, directory])
  const availableCities = useMemo(() => {
    const files = directory?.regions[province]
    const cities = files ? files.filter(row => row.city).map(row => [row.city, row.en]) : [...(lookup.citiesByRegion.get(province) ?? [])]
    return cities.sort(([a], [b]) => a.localeCompare(b, 'zh-CN'))
  }, [directory, lookup, province])

  useEffect(() => {
    if (!initialFocusPending.current) return
    if (selectedSlug || query !== initialSnapshot.query || province !== initialSnapshot.province || city !== initialSnapshot.city || category !== initialSnapshot.category || grade !== initialSnapshot.grade || scope !== initialSnapshot.scope || view !== initialSnapshot.view || focusVersion > 0) {
      initialFocusPending.current = false
      return
    }
    const region = !query && !city && !category && !grade && !scope ? getRegion(province) : undefined
    if (!region && loadState !== 'ready') return
    initialFocusPending.current = false
    // Version zero is the initial URL focus; TravelMap cancels it after user navigation.
    setFocusRegion(region ?? null)
    setFocusAreas(region ? [] : picks ?? filtered)
  }, [initialSnapshot, selectedSlug, query, province, city, category, grade, scope, view, focusVersion, loadState, picks, filtered])

  useEffect(() => {
    const target = pendingScopeFocus.current
    if (!target || target.city !== city || target.province !== province || loadState !== 'ready' || deferredQuery !== query) return
    pendingScopeFocus.current = null
    setFocusRegion(null)
    setFocusAreas(picks ?? filtered)
    setFocusVersion(n => n + 1)
  }, [city, province, loadState, filtered, picks, query, deferredQuery])

  const setPlace = useCallback((slug: string | undefined) => {
    if (slug) setPanelHidden(false)
    const current = captureSnapshot()
    if (current.selectedSlug === slug) return
    if (slug && !current.selectedSlug) {
      current.focusSlug = slug
      listPositionRef.current = { scrollTop: current.scrollTop, focusSlug: slug }
    }
    saveHistory(current)
    const next = { ...current, selectedSlug: slug, panelHidden: slug ? false : current.panelHidden, sheetExpanded: slug ? false : current.sheetExpanded }
    saveHistory(next, !!slug)
    setSelectedSlug(slug)
    if (slug) {
      setSheetExpanded(false)
      setAdvancedFilters(false)
      if (window.matchMedia(MOBILE_LAYOUT_QUERY).matches && document.activeElement instanceof HTMLElement) document.activeElement.blur()
    }
  }, [captureSnapshot, saveHistory])
  const closeDetail = useCallback(() => {
    if (window.history.state?.seekscape?.hasParent || window.history.state?.fromSiteLink) window.history.back()
    else if (origin && origin.slug === selectedSlug) {
      const target = new URLSearchParams({ theme: origin.id, member: origin.slug, lang: language })
      const previous = document.referrer && new URL(document.referrer)
      if (previous && previous.origin === location.origin && previous.searchParams.get('theme') === origin.id && previous.searchParams.get('member') === origin.slug && (!previous.searchParams.has('lang') || previous.searchParams.get('lang') === language)) history.back()
      else location.replace('?' + target)
    } else {
      const next = { ...captureSnapshot(), selectedSlug: undefined, sheetExpanded: true, sheetTab: 'results' as const }
      saveHistory(next)
      restoreSnapshot(next)
    }
  }, [captureSnapshot, restoreSnapshot, saveHistory, origin, selectedSlug, language])
  const handleMapReady = useCallback(() => setMapReady(true), [])
  const handleBounds = useCallback((bounds: MapBounds) => setMapBounds(bounds), [])
  const handleCamera = useCallback((camera: MapCamera) => {
    cameraRef.current = camera
    if (!pendingRestoreRef.current) scheduleHistory()
  }, [scheduleHistory])
  const collapseSheet = useCallback(() => {
    if (!window.matchMedia(MOBILE_LAYOUT_QUERY).matches) return
    setSheetExpanded(false)
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  }, [])
  function openSheet(tab: 'filters' | 'results') {
    setPanelHidden(false)
    setSheetTab(tab)
    setSheetExpanded(true)
    if (tab === 'filters') setAdvancedFilters(true)
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  }
  function selectNearby(slug: string) {
    setPlace(slug)
  }

  const toggleFavorite = useCallback((slug: string) => {
    const next = new Set(currentFavorites())
    const wasSaved = next.has(slug)
    if (wasSaved) next.delete(slug)
    else next.add(slug)
    const persisted = persistFavorites(next)
    if (persisted) updateSavedPreview(slug, wasSaved ? undefined : lookup.byId.get(slug))
    showToast(persisted ? wasSaved ? 'removedToast' : 'addedToast' : 'storageToast', wasSaved ? slug : undefined)
  }, [showToast, lookup])
  function undoFavorite() {
    if (!toast?.undoSlug) return
    const next = new Set(currentFavorites())
    next.add(toast.undoSlug)
    showToast(persistFavorites(next) ? 'restoredToast' : 'storageToast')
  }
  function focusResults(results: ScenicArea[] | undefined = undefined, region: Region | null | undefined = !category && !grade && !scope && (!query.trim() || getRegion(query)?.id === searchRegion?.id) ? searchRegion : undefined) {
    results ??= nearbyView ? nearbyResults : query === deferredQuery ? picks ?? filtered : areas.filter(area => matchesFilters(area, province, query, city) && (view === 'saved' || visibleInDiscovery(area, discoveryMode, query, favorites.has(area.slug))))
    if (!results.length && !region) return
    setPlace(undefined)
    setFocusAreas(results)
    setFocusRegion(region ?? null)
    setFocusVersion((value) => value + 1)
  }
  function openNamedRegion() {
    if (view !== 'explore' || !query.trim()) return false
    const term = query.trim().toLowerCase()
    const cities = directory ? matchingCities(directory, term, province).filter(row =>
      [row.city, row.city.replace(/市$/, ''), row.en].some(name => name.toLowerCase() === term)) : []
    const target = cities.length === 1 ? cities[0] : undefined
    const region = target ? undefined : getRegion(term)
    if (!target && !region) return false
    const nextProvince = target?.region ?? region!.id
    const nextCity = target?.city ?? ''
    pendingScopeFocus.current = { province: nextProvince, city: nextCity }
    setQuery(''); setProvince(nextProvince); setCity(nextCity); setOutings(undefined)
    setPlace(undefined); openSheet('results')
    return true
  }
  function submitMobileSearch() {
    if (openNamedRegion()) return
    if (mapReady && (filtered.length || searchRegion) && deferredQuery === query) {
      focusResults()
      collapseSheet()
    } else openSheet('results')
  }
  function startNearby(point: NearbyView, accuracy = 0) {
    const current = captureSnapshot()
    saveHistory(current)
    const camera: MapCamera = { center: [point.longitude, point.latitude], zoom: point.originSlug ? 11 : accuracy > 10000 ? 8 : accuracy > 1000 ? 10 : 12, pitch: 0, bearing: 0 }
    const next = { ...emptyExplorerSnapshot(), nearbyView: point, sheetExpanded: true, camera }
    saveHistory(next, true)
    pendingNearbyFocus.current = point
    restoreSnapshot(next)
  }
  function changeNearbyChoices(next: NearbyView) {
    pendingNearbyFocus.current = next
    setNearbyView(next)
  }
  function changeDiscoveryMode(value: DiscoveryMode) {
    setNearbyView(undefined)
    setDiscoveryMode(value)
    // A display preference does not reset the current camera or other filters.
    try { localStorage.setItem(DISCOVERY_KEY, value) } catch { /* Retain this visit's preference. */ }
  }
  function updateProvince(value: string) {
    setOutings(undefined)
    pendingScopeFocus.current = null
    setProvince(value)
    setCity('')
    setPlace(undefined)
    const region = getRegion(value)
    if (region) focusResults([], region)
    else pendingScopeFocus.current = { province: '', city: '' }
  }
  function clearFilters() { setOutings(undefined); setNearbyView(undefined); setQuery(''); setProvince(''); setCity(''); setScope(''); setCategory(''); setGrade(''); setWithinView(false); setSelectedCollection('') }
  function changePlans(next: SavedPlans): boolean {
    setPlans(next)
    try { saveSavedPlans(window.localStorage, next); return true } catch { showToast('savedStorageError'); return false }
  }
  function importBackup(slugs: string[], merged: SavedPlans): boolean {
    const next = new Set([...currentFavorites(), ...slugs])
    try { persistImportedBackup(window.localStorage, next, merged) } catch { return false }
    publishFavorites(next)
    setPlans(merged)
    return true
  }
  function searchMapView() {
    setNearbyView(undefined)
    setPlace(undefined)
    setWithinView(true)
    openSheet('results')
  }
  async function sharePlace() {
    const shareUrl = explorerUrl(new URL(window.location.href), captureSnapshot())
    shareUrl.searchParams.set('lang', language)
    const url = shareUrl.href
    try {
      if (window.matchMedia(MOBILE_LAYOUT_QUERY).matches && navigator.share) {
        await navigator.share({ title: selected ? placeName(selected, language) : t(language, 'siteTitle'), url })
      } else {
        await navigator.clipboard.writeText(url)
        showToast('sharedToast')
      }
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) showToast('shareError')
    }
  }
  useEffect(() => {
    if (!active) return
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      if (sourcesOpen || target?.closest('input, textarea, select, [contenteditable="true"], dialog')) return
      if (event.key === '/' && !event.metaKey && !event.ctrlKey && !event.altKey) {
        event.preventDefault()
        setPanelHidden(false)
        setPlace(undefined)
        const mobile = window.matchMedia(MOBILE_LAYOUT_QUERY).matches
        if (mobile) { setSheetTab('results'); setSheetExpanded(true) }
        requestAnimationFrame(() => (mobile ? mobileSearchRef : desktopSearchRef).current?.focus())
      } else if (event.key === 'Escape') {
        if (selectedSlug) { event.preventDefault(); closeDetail() }
        else collapseSheet()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [active, sourcesOpen, selectedSlug, setPlace, closeDetail, collapseSheet])

  const cityShortcuts = useMemo(() => directory && view === 'explore' && !province && !nearbyView
    ? matchingCities(directory, deferredQuery) : [], [directory, view, province, nearbyView, deferredQuery])
  const activeFilters = [
    ...(province ? [{ id: 'province', name: regionName(getRegion(province)!, language), clear: () => { setOutings(undefined); setProvince(''); setCity('') } }] : []),
    ...(city ? [{ id: 'city', name: language === 'en' ? availableCities.find(([zh]) => zh === city)?.[1] ?? city : city, clear: () => { setOutings(undefined); setCity('') } }] : []),
    ...(category ? [{ id: 'category', name: t(language, category), clear: () => setCategory('') }] : []),
    ...(grade ? [{ id: 'grade', name: grade === 'rated' ? t(language, 'ratedGrades') : grade === 'unrated' ? t(language, 'otherGrades') : grade, clear: () => setGrade('') }] : []),
    ...(scope ? [{ id: 'scope', name: t(language, scope), clear: () => setScope('') }] : []),
    ...(withinView ? [{ id: 'view', name: t(language, 'onlyInView'), clear: () => setWithinView(false) }] : []),
  ]
  const filterCount = [province, city, scope, category, grade, withinView].filter(Boolean).length
  const countLabel = loadState === 'ready' || areas.length ? `${listed.length.toLocaleString(language === 'zh' ? 'zh-CN' : 'en')}${loadState === 'ready' || emptySavedView ? '' : '+'}` : '…'


  const leadResult = query.trim() && view === 'explore' && !nearbyView ? listed[0] : undefined
  const renderCard = (area: ScenicArea) => <AreaCard key={area.slug} area={area} overview={!!picks} summary={nearbyView || picks ? nearbyLine(area, language) : undefined} distance={'distance_km' in area ? Number(area.distance_km) : undefined} language={language} saved={favorites.has(area.slug)} onSelect={setPlace} onSave={toggleFavorite} />

  return (
    <div ref={appShellRef} className="app-shell" data-has-query={!!query.trim()} data-language={language} data-catalog-state={loadState} data-discovery-mode={discoveryMode}>
      <a className="skip-link" href="#place-results" onClick={() => { setPanelHidden(false); setPlace(undefined); setSheetTab('results'); setSheetExpanded(true); requestAnimationFrame(() => listRef.current?.focus()) }}>{t(language, 'skipToResults')}</a>
      <SiteHeader view={view} language={language} toggleLanguage={toggleLanguage} onAbout={() => setSourcesOpen(true)}/>
      <main className="workspace" data-panel-hidden={panelHidden} data-sheet-full={sheetFull && sheetExpanded} data-empty-saved={emptySavedView}>
        <aside id="explorer-panel" className={`explorer-panel ${sheetExpanded ? 'expanded' : ''} ${selected ? 'has-detail' : ''} ${query || filterCount || view === 'saved' ? 'is-browsing' : ''}`} data-sheet-tab={sheetTab} aria-label={t(language, 'destinations')}>
          <SheetHandle controls="explorer-panel" language={language} size={panelHidden ? 'peek' : sheetFull && sheetExpanded ? 'full' : 'default'}
            onChange={size => { setPanelHidden(size === 'peek'); setSheetFull(size === 'full'); setSheetExpanded(size !== 'peek') }}/>

          {selected ? <>
            <div className="mobile-place-preview">
              <div className="preview-heading"><div><h2>{placeName(selected, language)}</h2><p><MapPin size={13} /><span className="preview-location">{locationName(selected, language)}</span>{selected.grade && <span className="area-grade">{selected.grade}</span>}</p></div><button className="icon-button" aria-label={t(language, 'closeDetail')} onClick={closeDetail}><X size={19} /></button></div>
              <small className="preview-caution">{t(language, positionLabel(selected))}</small>
              <div className="preview-actions"><button className={`secondary-button ${favorites.has(selected.slug) ? 'is-saved' : ''}`} onClick={() => toggleFavorite(selected.slug)} aria-pressed={favorites.has(selected.slug)}><Bookmark size={17} fill={favorites.has(selected.slug) ? 'currentColor' : 'none'} />{t(language, favorites.has(selected.slug) ? 'alreadySaved' : 'addSaved')}</button><button className="primary-button" onClick={() => setSheetExpanded(true)}>{t(language, 'viewDetails')}<ArrowRight size={16} /></button></div>
            </div>
            <Suspense fallback={<p role="status">{t(language, 'loadingInterface')}</p>}><AreaDetail themeContext={<ThemeContext key={'theme-' + selected.slug} id={origin?.slug === selected.slug ? origin.id : undefined} slug={selected.slug} language={language}/>} area={selected} visited={plans.visited?.includes(selected.slug) === true} onToggleVisited={() => {
              const visited = new Set(plans.visited)
              if (visited.has(selected.slug)) visited.delete(selected.slug)
              else visited.add(selected.slug)
              changePlans({ ...plans, visited: [...visited] })
            }} nearby={nearby} neighborError={neighborError} onRetryNeighbors={retryNeighbors} highlights={highlights} onExploreAround={() => startNearby({ latitude: selected.latitude, longitude: selected.longitude, originSlug: selected.slug })} detailsError={detailsError} onRetryDetails={() => setDetailRetry((n) => n + 1)} onSelect={selectNearby} language={language} saved={favorites.has(selected.slug)} onToggleFavorite={toggleFavorite} onClose={closeDetail} backLabel={t(language, 'backPrevious')} savedEditor={favorites.has(selected.slug) ? <Suspense fallback={<p role="status">{t(language, 'loadingInterface')}</p>}><SavedPlaceEditor slug={selected.slug} plans={plans} language={language} onPlansChange={changePlans} /></Suspense> : undefined} onShare={() => void sharePlace()} /></Suspense>
          </> : <>
            <div className="mobile-sheet-actions" role="group" aria-label={t(language, 'destinations')}>
              <button className={`sheet-tab ${sheetExpanded && sheetTab === 'filters' ? 'active' : ''}`} aria-expanded={sheetExpanded && sheetTab === 'filters'} aria-controls="place-filters" onClick={() => { if (sheetExpanded && sheetTab === 'filters') collapseSheet(); else openSheet('filters') }}><SlidersHorizontal size={18} /><span>{t(language, 'filters')}</span>{filterCount > 0 && <span className="sheet-count">{filterCount}</span>}</button>
              <button className={`sheet-tab ${sheetExpanded && sheetTab === 'results' ? 'active' : ''}`} aria-expanded={sheetExpanded && sheetTab === 'results'} aria-controls="place-results" onClick={() => { if (sheetExpanded && sheetTab === 'results') collapseSheet(); else openSheet('results') }}><MapPin size={18} /><span>{t(language, 'placesList')}</span><span className="sheet-count">{countLabel}</span></button>
            </div>
            <h1 className="sr-only">{t(language, view === 'saved' ? 'saved' : 'explore')}</h1>
            <div id="place-filters" className="search-and-filters" onChangeCapture={() => setNearbyView(undefined)}>
              <form className="search-form" role="search" onSubmit={(event) => { event.preventDefault(); if (!openNamedRegion()) focusResults() }}><Search size={18} aria-hidden="true" /><input ref={desktopSearchRef} type="search" autoComplete="off" spellCheck={false} enterKeyHint="search" onKeyDown={event => { if (event.key === 'Enter' && event.nativeEvent.isComposing) event.preventDefault() }} aria-label={t(language, view === 'saved' ? 'savedSearch' : 'searchLabel')} placeholder={t(language, view === 'saved' ? 'savedSearch' : 'searchPlaceholder')} value={query} onChange={(event) => { setNearbyView(undefined); setQuery(event.target.value); setPlace(undefined) }} />{query && <button className="search-clear" type="button" onClick={() => setQuery('')} aria-label={t(language, 'clearSearch')}><X size={15} /></button>}<button className="search-submit" type="submit" aria-label={t(language, 'submitSearch')} disabled={!query.trim() && !filtered.length && !searchRegion}><ArrowRight size={17} /></button></form>
              <button className="desktop-filters-toggle" aria-expanded={desktopFiltersExpanded} aria-controls="filter-options" onClick={() => setDesktopFiltersExpanded(value => !value)}><SlidersHorizontal size={16} /><strong>{t(language, 'filters')}{filterCount > 0 && <span className="sheet-count">{filterCount}</span>}</strong><small>{t(language, 'filterOptionsHint')}</small>{desktopFiltersExpanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}</button>
              <div id="filter-options" className={`filter-options ${desktopFiltersExpanded ? 'is-open' : ''}`}>
              {view === 'explore' && <div className="discovery-control">
                <div className="discovery-switch" role="group" aria-label={t(language, 'discoveryLabel')}>{(['travel', 'all'] as const).map(mode => <button key={mode} aria-pressed={discoveryMode === mode} className={discoveryMode === mode ? 'active' : ''} onClick={() => changeDiscoveryMode(mode)}>{t(language, mode === 'travel' ? 'travelMode' : 'allDetailsMode')}</button>)}</div>
                <p>{t(language, discoveryMode === 'travel' ? 'travelModeHelp' : 'allDetailsHelp')}</p>
              </div>}
              <div className="filter-row"><label className="province-select region-select"><SlidersHorizontal size={14} /><select aria-label={t(language, 'regionFilter')} value={province} onChange={(event) => updateProvince(event.target.value)}><option value="">{t(language, 'allRegions')}</option>{BROWSE_REGIONS.map((item) => <option key={item.id} value={item.id}>{regionName(item, language)}</option>)}</select><ChevronDown size={13} /></label><label className="province-select category-select"><select aria-label={t(language, 'categoryFilter')} value={category} onChange={(event) => setCategory(event.target.value as PlaceCategory | '')}><option value="">{t(language, 'allCategories')}</option>{PLACE_CATEGORIES.map((item) => <option key={item} value={item}>{t(language, item)}</option>)}</select><ChevronDown size={13} /></label></div>
              <div className="city-filter-row">{availableCities.length > 0 && <label className="province-select region-select"><select aria-label={t(language, 'cityFilter')} value={city} onChange={(event) => { const value = event.target.value; pendingScopeFocus.current = value ? { province, city: value } : null; setOutings(undefined); setCity(value); if (!value) focusResults([], getRegion(province)) }}><option value="">{t(language, 'allCities')}</option>{availableCities.map(([zh, en]) => <option key={zh} value={zh}>{language === 'en' ? en : zh}</option>)}</select><ChevronDown size={12} /></label>}</div>
              <div className="rating-row"><label className="province-select rating-select"><select aria-label={t(language, 'gradeFilter')} value={grade} onChange={(event) => setGrade(event.target.value)}><option value="">{t(language, 'allGrades')}</option><option value="rated">{t(language, 'ratedGrades')}</option>{SCENIC_GRADES.map(value => <option key={value} value={value}>{value}</option>)}<option value="unrated">{t(language, 'otherGrades')}</option></select><ChevronDown size={12} /></label><button className={`text-button more-filters-button ${advancedFilters ? 'active' : ''}`} aria-expanded={advancedFilters} aria-controls="advanced-filters" onClick={() => setAdvancedFilters((open) => !open)}>{t(language, 'moreFilters')}<SlidersHorizontal size={12} /></button></div>
              <div id="advanced-filters" className={`advanced-filters ${advancedFilters ? 'is-open' : ''}`}><div className="filter-row"><label className="province-select scope-select"><select aria-label={t(language, 'scopeFilter')} value={scope} onChange={(event) => setScope(event.target.value as PlaceScope | '')}><option value="">{t(language, 'allScopes')}</option>{(['site', 'spot', 'trail'] as const).map((item) => <option value={item} key={item}>{t(language, item)}</option>)}</select><ChevronDown size={12} /></label></div></div>
              <div className="view-filter-row"><label className="viewport-filter"><input type="checkbox" checked={withinView} disabled={!mapReady} onChange={(event) => setWithinView(event.target.checked)} />{t(language, 'onlyInView')}</label>{(query || province || city || scope || category || grade || withinView) && <button className="text-button" onClick={clearFilters}>{t(language, 'clearFilters')}</button>}</div>
              {browsingRegion && !query && !province && <div className="suggestions"><span>{t(language, 'startingPoints')}</span>{startingRegions.map(region =>
                <button key={region.id} onClick={() => updateProvince(region.id)}>{regionName(region, language)}<ArrowRight size={11} /></button>)}</div>}
              </div>
            </div>
            <div className="mobile-filter-footer"><button className="primary-button" onClick={() => { if (!mapReady) openSheet('results'); else { if (!withinView) focusResults(); collapseSheet() } }}><MapPin size={17} />{t(language, mapReady ? 'showMap' : 'placesList')}<span>{countLabel}</span></button></div>
            {activeFilters.length > 0 && <div className="active-filters" aria-label={t(language, 'activeFilters')}>{activeFilters.map(filter => <button key={filter.id} type="button" onClick={filter.clear} aria-label={t(language, 'removeFilter', { name: filter.name })}>{filter.name}<X size={12} aria-hidden="true" /></button>)}</div>}
            {query !== deferredQuery && <p className="search-progress" role="status">{t(language, 'searchingPlaces')}</p>}
            <div className="results-heading"><h2 aria-live="polite" aria-atomic="true">{t(language, picks ? 'regionalPicks' : nearbyView ? nearbyView.all ? 'nearbyAll' : 'nearbyPicks' : withinView ? 'inView' : view === 'saved' ? 'savedList' : query || province || city || scope || category || grade ? 'found' : 'worthVisiting')}<span>{countLabel}</span></h2><button className="text-button results-map-button" disabled={!mapReady || (nearbyView ? !listed.length : !filtered.length && !searchRegion)} onClick={() => { focusResults(); collapseSheet() }}>{t(language, 'mapResults')}<ArrowUpRightIcon /></button></div>
            <div id="place-results" ref={listRef} tabIndex={-1} aria-busy={query !== deferredQuery} className={`results-scroll ${query !== deferredQuery ? 'is-updating' : ''}`} onScroll={(event) => { if (!event.currentTarget.getClientRects().length) return; listPositionRef.current.scrollTop = event.currentTarget.scrollTop; scheduleHistory() }}>
              {overview && <div className="nearby-interests outing-options" role="group" aria-label={t(language, 'regionalPicks')}>
                {([undefined, 'walk', 'museum', 'heritage', 'all'] as const).filter(choice =>
                  !choice || choice === 'all' || overview.interests.has(choice) || outings === choice).map(choice =>
                  <button key={choice ?? 'picks'} aria-pressed={outings === choice} onClick={() => {
                    setOutings(choice)
                    setFocusRegion(null)
                    setFocusAreas(choice === 'all' ? filtered : overview.select(choice))
                    setFocusVersion(n => n + 1)
                  }}>{t(language, choice === 'all' ? 'allTravelPlaces' : choice === 'museum' ? 'museumIntent' : choice ?? 'allInterests')}{choice === 'all' && ' · ' + filtered.length.toLocaleString(language)}</button>)}
              </div>}
              {leadResult && renderCard(leadResult)}
              {!nearbyView && view === 'explore' && !query && !filterCount && lookup.byId.has('west-lake') && <button className="text-button nearby-preview" onClick={() => {
                const lake = lookup.byId.get('west-lake')!
                startNearby({ latitude: lake.latitude, longitude: lake.longitude, originSlug: lake.slug })
              }}>{t(language, 'westLakeNearby')}<ArrowRight size={14} /></button>}
              {nearbyView && <section className="nearby-options">
                <div className="nearby-range"><span>{nearbyView.originSlug && lookup.byId.has(nearbyView.originSlug) && <>{t(language, 'nearbyFrom', { name: placeName(lookup.byId.get(nearbyView.originSlug)!, language) })} · </>}<label>{t(language, 'searchRadius')} <select aria-label={t(language, 'searchRadius')} value={nearbyView.radius ?? 10}
                  onChange={e => changeNearbyChoices({ ...nearbyView, radius: Number(e.target.value) as NearbyRadius })}>
                  {nearbyRadii.map(km => <option key={km} value={km}>{km} km</option>)}</select></label></span><button className="text-button" onClick={clearFilters}>{t(language, 'exitNearby')}</button></div>
                <div className="nearby-interests">{([undefined, 'walk', 'museum', 'heritage'] as const).map(interest => <button key={interest ?? 'picks'} aria-pressed={!nearbyView.all && nearbyView.interest === interest} onClick={() => changeNearbyChoices({ ...nearbyView, all: false, interest })}>{t(language, interest === 'museum' ? 'museumIntent' : interest ?? 'allInterests')}</button>)}</div>
                {!nearbyView.all && <button className="text-button" onClick={() => changeNearbyChoices({ ...nearbyView, all: true, interest: undefined })}>{t(language, 'browseNearby')}<ArrowRight size={14} /></button>}
              </section>}
              {cityShortcuts.slice(0, 3).map(row => <button key={row.file} className="text-button" onClick={() => {
                pendingScopeFocus.current = { province: row.region, city: row.city }
                setOutings(undefined);
                if ([row.city, row.city.replace(/市$/, ''), row.en].some(name => name.toLowerCase() === query.trim().toLowerCase())) setQuery('')
                setProvince(row.region); setCity(row.city); setSelectedSlug(undefined)
              }}>{language === 'zh' ? '只看' + row.city + '地点' : 'Search in ' + row.en}</button>)}
              {view === 'explore' && province && query.trim() && <button className="text-button" onClick={() => {
                pendingScopeFocus.current = { province: '', city: '' }; clearFilters(); setQuery(query)
              }}>{language === 'zh' ? '搜索全部地点中的「' + query.trim() + '」' : 'Search all places for “' + query.trim() + '”'}</button>}
              {view === 'saved' && <Suspense fallback={<p role="status">{t(language, 'loadingInterface')}</p>}><SavedTools collectionIds={collectionIds} lineVisible={showConnections} onToggleLine={() => {
                setLineCollection(showConnections ? '' : selectedCollection)
                if (!showConnections) { setFocusAreas(collectionAreas); setFocusVersion(v => v + 1); collapseSheet() }
              }} byId={lookup.byId} ready={loadState === 'ready'} sources={metadata?.sources} favorites={favorites} plans={plans} language={language} selectedCollection={selectedCollection} onSelectCollection={setSelectedCollection} onPlansChange={changePlans} onImportBackup={importBackup} /></Suspense>}
              {selectedSlug && !selected && (loadState === 'partial' || loadState === 'loading') && <p className="catalog-notice" role="status">{t(language, 'openingSharedPlace')}</p>}
              {view === 'saved' && loadState === 'ready' && favorites.size > savedAreas.length && <p className="catalog-notice" role="status">{t(language, 'missingSavedPlaces', { count: favorites.size - savedAreas.length })}</p>}
              {selectedSlug && !selected && loadState === 'ready' && <div className="catalog-notice" role="status"><strong>{t(language, 'placeUnavailableTitle')}</strong><p>{t(language, 'placeUnavailableBody')}</p><button className="text-button" onClick={() => setPlace(undefined)}>{t(language, 'dismissNotice')}</button></div>}
              {loadState === 'loading' && !areas.length && <div className="empty-state"><span className="skeleton-line" /><span className="skeleton-line" /><p>{t(language, 'loadingPlaces')}</p></div>}
              {!emptySavedView && (loadState === 'partial' || loadState === 'partial-error') && <div className="catalog-notice" role="status"><p>{loadState === 'partial' && receivedCount > 0 ? t(language, 'preparingCatalog', { count: receivedCount.toLocaleString(), total: (metadata?.totalCount ?? areas.length).toLocaleString() }) : t(language, loadState === 'partial' ? 'loadingMore' : 'moreDataError')}</p>{loadState === 'partial-error' && <button className="text-button" onClick={retryCatalog}>{t(language, 'retry')}</button>}</div>}
              {loadState === 'error' && <div className="empty-state"><Info size={28} /><h3>{t(language, 'dataErrorTitle')}</h3><p>{t(language, 'dataErrorBody')}</p><button className="primary-button" onClick={retryCatalog}>{t(language, 'retry')}</button></div>}
              {!picks && !nearbyView && hiddenCount > 0 && <div className={`discovery-notice ${!query && !filterCount ? 'is-overview' : ''}`}><span>{t(language, 'hiddenDetails', { count: hiddenCount.toLocaleString(language === 'zh' ? 'zh-CN' : 'en') })}{hiddenExample && (language === 'zh' ? ' 例如' : ' For example, ') + placeName(hiddenExample, language)}</span><button className="text-button" onClick={() => changeDiscoveryMode('all')}>{t(language, 'showAllDetails')}<ArrowRight size={13} /></button></div>}
              {picks && !listed.length && loadState === 'ready' && <p className="catalog-notice">{t(language, 'noRegionalPicks')}</p>}
              {!picks && (loadState === 'ready' || (emptySavedView && loadState === 'partial')) && !listed.length &&
                <EmptyResults language={language}
                  reason={nearbyView ? 'nearby' : collectionEmpty ? 'collection' : view === 'saved' && !savedCount ? 'saved' : withinView && filtered.length ? 'outside' : regionHasNoData ? 'region' : 'search'}
                  onReset={collectionEmpty ? () => setSelectedCollection('') : withinView && filtered.length ? () => setWithinView(false) : clearFilters} />}
              {listed.slice(leadResult ? 1 : 0, visibleCount).map(renderCard)}
              {!picks && listed.length > 0 && <p className="results-progress">{t(language, 'resultsShown', { shown: Math.min(listed.length, visibleCount).toLocaleString(), total: listed.length.toLocaleString() })}</p>}
              {listed.length > visibleCount && <button className="load-more" onClick={() => setVisibleCount((value) => value + 30)}>{t(language, 'morePlaces')}<ChevronDown size={15} /></button>}
              {loadState === 'ready' && listed.length > 0 && listed.length <= visibleCount && !picks && <p className="list-end"><Sparkles size={13} />{t(language, 'listEnd')}</p>}
            </div>
            <footer className="panel-footer"><span><span className="footer-dot" />{t(language, 'pointsFooter', { count: metadata ? (metadata.totalCount ?? metadata.count).toLocaleString(language === 'zh' ? 'zh-CN' : 'en') : '—' })}</span><button onClick={() => setSourcesOpen(true)}>{t(language, 'sources')}<ArrowRight size={12} /></button></footer>
          </>}
        </aside>
        <PanelEdge hidden={panelHidden} controls="explorer-panel" language={language} onToggle={() => setPanelHidden(hidden => !hidden)}/>
        <Suspense fallback={<section className="map-section" aria-label={t(language, 'mapLabel')}><div className="map-status" role="status"><Compass size={28} className="loading-compass" /><strong>{t(language, 'mapLoading')}</strong><p>{t(language, 'mapLoadingBody')}</p></div></section>}>
          {active && <TravelMap connections={showConnections ? orderedPlaces : undefined} scopeBounds={scopeBounds} onChooseCity={() => {
            setPlace(undefined)
            openSheet('filters')
            setDesktopFiltersExpanded(true)
            requestAnimationFrame(() => appShellRef.current?.querySelector<HTMLSelectElement>('.region-select select')?.focus())
          }} autoLocate={false} onLocated={startNearby} onNationwide={() => { setNearbyView(undefined); if (selected) setPlace(undefined) }} areas={mapPlaces} showAllDetails={nearbyView ? !!nearbyView.all : discoveryMode === 'all'} favorites={favorites} selected={selected} language={language} mode={mapMode} onModeChange={setMapMode} focusAreas={focusAreas} focusRegion={focusRegion} focusVersion={focusVersion} onSelect={setPlace} onReady={handleMapReady} onBoundsChange={handleBounds} onInteraction={() => { pendingScopeFocus.current = null; pendingNearbyFocus.current = undefined; collapseSheet() }} sheetExpanded={sheetExpanded} withinView={withinView} onSearchView={searchMapView} visibleCount={listed.length} resultsScope={nearbyView ? t(language, nearbyView.all ? 'nearbyAll' : 'nearbyPicks') : view === 'saved' ? t(language, 'savedList') : city || (province ? regionName(getRegion(province)!, language) : t(language, 'allRegions'))} onCameraChange={handleCamera} restoreCamera={restoreCamera} />}
        </Suspense>
        <div className="mobile-search"><Search size={17} /><form role="search" onSubmit={(event) => { event.preventDefault(); submitMobileSearch() }}><input ref={mobileSearchRef} type="search" autoComplete="off" spellCheck={false} onKeyDown={event => { if (event.key === 'Enter' && event.nativeEvent.isComposing) event.preventDefault() }} aria-label={t(language, view === 'saved' ? 'savedSearch' : 'mobileSearch')} placeholder={t(language, view === 'saved' ? 'savedSearch' : 'mobilePlaceholder')} value={query} enterKeyHint="search" onFocus={() => { setPanelHidden(false); setPlace(undefined); setSheetTab('results'); setSheetExpanded(true) }} onChange={(event) => { setNearbyView(undefined); setQuery(event.target.value); setPlace(undefined); setSheetTab('results'); setSheetExpanded(true) }} /></form>{query ? <button onClick={() => { setQuery(''); setPlace(undefined) }} aria-label={t(language, 'clearSearch')}><X size={17} /></button> : <Compass size={17} />}</div>
      </main>
      {toast && <div className="toast" role="status" onMouseEnter={() => setToastPaused(true)} onMouseLeave={() => setToastPaused(false)} onFocus={() => setToastPaused(true)} onBlur={() => setToastPaused(false)}><Check size={16} aria-hidden="true" /><span>{t(language, toast.key)}</span>{toast.undoSlug && <button type="button" onClick={undoFavorite}>{t(language, 'undoAction')}</button>}</div>}
      {sourcesOpen && <Suspense fallback={<div className="toast" role="status">{t(language, 'loadingInterface')}</div>}><SourcesDialog metadata={metadata} language={language} onClose={() => setSourcesOpen(false)} /></Suspense>}
    </div>
  )
}
function ArrowUpRightIcon() { return <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M4 12 12 4M4 4h8v8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg> }
