import { lazy, Suspense, useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, Check, ChevronDown, ChevronUp, Compass, Info, MapPin, Search, SlidersHorizontal, Sparkles, X } from 'lucide-react'
import { PLACE_CATEGORIES, SCENIC_GRADES, normalizeSearch, locationName, placeName, type MapBounds, type PlaceCategory, type PlaceScope, type ScenicArea } from './lib/scenic.ts'
import { useExplorerResults } from './hooks/useExplorerResults.ts'
import { usePlaceDetails } from './hooks/usePlaceDetails.ts'
import PlaceSelection from './components/PlaceSelection.tsx'
import { matchingCities } from './lib/local-catalog.ts'
import { activities, activityQuery } from './lib/place-activity.ts'
import { destinationName, deviceNeighborhoodRequest, explorerRequest, neighborhoodRequest, neighborhoodCenters, type NeighborhoodOptions, type Destination, type SearchRequest } from './lib/destination-search.ts'
import { DestinationPicker } from './components/OptionalTools.tsx'
import NearbyRecords from './components/NearbyRecords.tsx'
import { groupNearbyNames } from './lib/nearby-names.ts'
import SearchInput from './components/SearchInput.tsx'
import RecentPlaces, { useRememberPlace } from './components/RecentPlaces.tsx'
import LocationSearch from './components/LocationSearch.tsx'
import NeighborhoodChoices from './components/NeighborhoodChoices.tsx'
import ExplorerSuggestions from './components/ExplorerSuggestions.tsx'
import ResultRefinements from './components/ResultRefinements.tsx'
import type { Refinement } from './lib/result-refinements.ts'
import { updateSavedPreview } from './lib/saved-preview.ts'
import { useVisibleViewport } from './hooks/useVisibleViewport.ts'
import { useCityDirectory, usePlaceCatalog } from './hooks/useLocalCatalog.ts'
import { useThemeText } from './hooks/useThemeText.ts'
import { nearbyLine, prefersThemeText, type NearbyView } from './lib/nearby-discovery.ts'
import { distanceKm, nearbyRadii, type NearbyRadius } from './lib/geo.ts'
import { separationLabel } from './lib/place-selection.ts'
import { useFavorites, useLanguage, toggleLanguage, currentFavorites, persistFavorites } from './lib/visit-preferences.ts'
import { restoreFavorite } from './lib/favorites.ts'
import { useSavedPlans } from './hooks/useSavedPlans.ts'
import { followSiteLink, subscribeNavigation, rememberView, siteView } from './lib/site-navigation.ts'
import SearchDetailsNotice from './components/SearchDetailsNotice.tsx'
import EmptyResults from './components/EmptyResults.tsx'
import MapPanel from './components/MapPanel.tsx'
import PanelEdge from './components/PanelEdge.tsx'
import SiteHeader from './components/SiteHeader.tsx'
import SheetHandle from './components/SheetHandle.tsx'
import { CompareControls, CompareStart, compareLimit, useComparison } from './components/CompareControls.tsx'
import AreaCard from './components/AreaCard.tsx'
import { t } from './lib/i18n.ts'
import { BROWSE_REGIONS, getRegion, placeRegion, REGIONS, regionName, type Region } from './lib/regions.ts'
import { DISCOVERY_KEY, readDiscoveryMode, type DiscoveryMode } from './lib/discovery.ts'
import { MOBILE_LAYOUT_QUERY, type MapCamera } from './lib/map-layout.ts'
import { detailFilterKey, emptyExplorerSnapshot, explorerUrl, readExplorerEntry, type ExplorerSnapshot } from './lib/navigation.ts'

const SourcesDialog = lazy(() => import('./components/SourcesDialog.tsx'))
const SavedTools = lazy(() => import('./components/SavedTools.tsx'))
type ToastKey = 'addedToast' | 'removedToast' | 'storageToast' | 'sharedToast' | 'savedStorageError' | 'restoredToast'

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
  const [showRecent, setShowRecent] = useState(false)
  const [editingQuery, setEditingQuery] = useState(false)
  const pendingInterest = useRef<string | undefined>(undefined)
  const searchTerm = useMemo(() => normalizeSearch(query) ? query.trim() : '', [query])
  const deferredQuery = useDeferredValue(searchTerm)
  const updatingQuery = searchTerm !== deferredQuery
  const pendingSubmit = useRef<{ query: string; mobile: boolean; source: Element | null } | undefined>(undefined)
  const [province, setProvince] = useState(initialSnapshot.province)
  const [city, setCity] = useState(initialSnapshot.city)
  const [district, setDistrict] = useState(initialSnapshot.district)
  const [pickPage, setPickPage] = useState(initialSnapshot.pickPage ?? 0)
  const [picker, setPicker] = useState<{ query?: string }>()
  const [scope, setScope] = useState<PlaceScope | ''>(initialSnapshot.scope)
  const [advancedFilters, setAdvancedFilters] = useState(false)
  const [desktopFiltersExpanded, setDesktopFiltersExpanded] = useState(false)
  const [preferredMode, setDiscoveryMode] = useState<DiscoveryMode>(() => { try { return readDiscoveryMode(localStorage.getItem(DISCOVERY_KEY)) } catch { return 'travel' } })
  const pendingScopeFocus = useRef<{ province: string; city: string } | null>(null)
  const pendingNearbyFocus = useRef<NearbyView>(!initialSnapshot.camera ? initialSnapshot.nearbyView : undefined)
  const pendingCollectionFocus = useRef(initialSnapshot.view === 'saved' && !initialSnapshot.camera && !initialSnapshot.selectedSlug
    ? initialSnapshot.selectedCollection : null)
  const [outings, setOutings] = useState(initialSnapshot.outings)
  const [nearbyView, setNearbyView] = useState<NearbyView | undefined>(initialSnapshot.nearbyView)
  const [withinView, setWithinView] = useState(initialSnapshot.withinView)
  const [mapBounds, setMapBounds] = useState<MapBounds | null>(null)
  const [category, setCategory] = useState<PlaceCategory | ''>(initialSnapshot.category)
  const [grade, setGrade] = useState(initialSnapshot.grade)
  const [view, setView] = useState<'explore' | 'saved'>(initialSnapshot.view)
  const favorites = useFavorites()
  const [selectedCollection, setSelectedCollection] = useState(initialSnapshot.selectedCollection)
  const [footprintRegion, setFootprintRegion] = useState(initialSnapshot.footprintRegion)
  const [lineCollection, setLineCollection] = useState('')
  const [selectedSlug, setSelectedSlug] = useState<string | undefined>(initialSnapshot.selectedSlug)
  const [sourcesOpen, setSourcesOpen] = useState(false)
  const [panelHidden, setPanelHidden] = useState(!!initialSnapshot.panelHidden)
  const [sheetExpanded, setSheetExpanded] = useState(initialSnapshot.sheetExpanded || !!(origin && origin.slug === initialSnapshot.selectedSlug))
  const [sheetFull, setSheetFull] = useState(!!initialSnapshot.sheetFull)
  const [sheetTab, setSheetTab] = useState<'filters' | 'results'>(initialSnapshot.sheetTab)
  const [visibleCount, setVisibleCount] = useState(initialSnapshot.visibleCount)
  const [toast, setToast] = useState<{ key: ToastKey; undoSlug?: string; undoIndex: number } | null>(null)
  const [toastPaused, setToastPaused] = useState(false)
  const showToast = useCallback((key: ToastKey, undoSlug?: string, undoIndex = 0) => { setToastPaused(false); setToast({ key, undoSlug, undoIndex }) }, [])
  const { plans, changePlans, importBackup, protectedStorage } = useSavedPlans(() => showToast('savedStorageError'))
  const desktopSearchRef = useRef<HTMLInputElement>(null)
  const mobileSearchRef = useRef<HTMLInputElement>(null)
  const comparison = useComparison()
  const [mapPreview, setMapPreview] = useState<{ places: ScenicArea[]; camera?: MapCamera; comparison: boolean; expanded: boolean }>()
  const [mapReady, setMapReady] = useState(false)
  const [mapMode, setMapMode] = useState<'names' | 'numbers'>(initialSnapshot.mapMode ?? 'names')
  const [focusAreas, setFocusAreas] = useState<ScenicArea[] | null>(null)
  const [focusRegion, setFocusRegion] = useState<Region | null>(null)
  const [focusVersion, setFocusVersion] = useState(0)
  const browsingRegion = view === 'explore' && !nearbyView
  const detailKey = detailFilterKey({ query, province, city, district, category, grade, scope })
  const [expandedFor, setExpandedFor] = useState(() => initialSnapshot.expandedDetails ? detailKey : undefined)
  const expandedDetails = browsingRegion && expandedFor && expandedFor === detailKey ? true : undefined
  const discoveryMode = expandedDetails ? 'all' : preferredMode
  useEffect(() => {
    if (expandedFor && !expandedDetails) setExpandedFor(undefined)
  }, [expandedFor, expandedDetails])
  const canShowGuides = browsingRegion && discoveryMode === 'travel' && outings !== 'all' && !selectedSlug &&
    !scope && !category && !grade && !withinView
  const canSample = canShowGuides && !province && !city
  const starterHome = canSample && (!query || (!!searchTerm && !deferredQuery))
  const initialFocusPending = useRef(!initialSnapshot.camera && !initialSnapshot.selectedSlug && !!(starterHome || initialSnapshot.query || initialSnapshot.province || initialSnapshot.city || initialSnapshot.category || initialSnapshot.grade || initialSnapshot.scope))
  const listRef = useRef<HTMLDivElement>(null)
  const appShellRef = useRef<HTMLDivElement>(null)
  const comparing = !!comparison.places
  const previouslyComparing = useRef(comparing)
  useLayoutEffect(() => {
    if (previouslyComparing.current === comparing) return
    previouslyComparing.current = comparing
    if (!active || selectedSlug) return
    const selector = comparing ? '.compare-actions .text-button' : '.sheet-compare, .compare-start'
    const buttons = appShellRef.current?.querySelectorAll<HTMLButtonElement>(selector)
    if (buttons) Array.from(buttons).find(button => button.getClientRects().length)?.focus({ preventScroll: true })
  }, [comparing, active, selectedSlug])
  const [restoreCamera, setRestoreCamera] = useState<MapCamera | undefined>(initialSnapshot.camera)
  const cameraRef = useRef<MapCamera>(initialSnapshot.camera)
  const listPositionRef = useRef({ scrollTop: initialSnapshot.scrollTop, focusSlug: initialSnapshot.focusSlug })
  const pendingRestoreRef = useRef<ExplorerSnapshot | null>(initialSnapshot.scrollTop || initialSnapshot.focusSlug || initialSnapshot.visibleCount > 30 ? initialSnapshot : null)
  const historyTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const emptySavedView = view === 'saved' && favorites.size === 0 && !plans.visited?.length && !selectedSlug && !nearbyView
  const savedScope = view === 'saved' ? favorites : undefined
  const lookupIds = useMemo(() => {
    if (nearbyView || emptySavedView) return undefined
    if (savedScope) return [...new Set([...savedScope, ...(plans.visited ?? []), ...(selectedSlug ? [selectedSlug] : [])])]
    if (selectedSlug && !province && !city) return [selectedSlug]
  }, [nearbyView, emptySavedView, savedScope, plans.visited, selectedSlug, province, city])
  const { directory, failed: directoryFailed, retry: retryDirectory } = useCityDirectory(active && (!!nearbyView || !!lookupIds || (browsingRegion && !!(province || city || query || grade))))
  const here = browsingRegion && !selectedSlug ? deviceNeighborhoodRequest(searchTerm) : undefined
  const request = useMemo(() => browsingRegion && !selectedSlug ? explorerRequest(deferredQuery, directory, province) : undefined,
    [browsingRegion, selectedSlug, deferredQuery, directory, province])
  const ambiguous = !!request && request.destinations.length > 1
  const target = request?.destinations[0]
  // Preview the typed destination without mutating explicit filters.
  // Crossing a chosen boundary requires selecting the new destination.
  const conflict = !!target && ((province && target.region !== province) || (city && target.city !== city))
  const preview = !ambiguous && !conflict ? request : undefined
  const previewCity = preview?.destinations[0]
  const searchProvince = previewCity?.region || province
  const searchCity = previewCity?.city || city
  const searchDistrict = previewCity?.district || district
  const neighborhood = browsingRegion && !request?.destinations.length ? neighborhoodRequest(deferredQuery) : undefined
  const landmark = neighborhood?.term
  const guides = canShowGuides && !request && !landmark && deferredQuery ? directory?.guides : undefined
  const guideKey = guides && normalizeSearch(deferredQuery)
  const guideIndex = guides && guideKey && Object.hasOwn(guides.queries, guideKey) ? guides.queries[guideKey] : undefined
  const guide = typeof guideIndex === 'number' ? guides?.results[guideIndex] : undefined
  const resultQuery = preview || guide ? '' : landmark || deferredQuery
  const activity = preview?.activity
  const refinedQuery = activity ? activityQuery(activity, language) : guide ? deferredQuery : resultQuery
  const resultCategory = (here && request?.category) || category || preview?.category || ''
  const resultGrade = grade || preview?.grade || ''
  const unscoped = canSample && !!preview && !preview.term && !previewCity && !preview.here && !preview.grade
  const sampleKey = unscoped && (activity || resultCategory)
  const sample = sampleKey ? directory?.samples?.[sampleKey] : undefined
  const interestPreview = !!sample || !!(unscoped && preview?.outings)
  const starter = starterHome || interestPreview
  const resultOutings = preview?.outings || (sample ? undefined : outings)
  const ratedOnly = browsingRegion && !!resultGrade && resultGrade !== 'unrated' && !searchProvince && !searchCity
  const localRegion = useMemo(() => {
    if (!browsingRegion) return ''
    if (searchProvince || !searchCity || !directory) return searchProvince
    const regions = Object.keys(directory.regions).filter(id => directory.regions[id].some(item => item.city === searchCity))
    return regions.length === 1 ? regions[0] : ''
  }, [browsingRegion, searchProvince, searchCity, directory])
  const { areas, nearbyAreas, neighborError, retryNeighbors, lookup, metadata, loadState, receivedCount, retryCatalog } = usePlaceCatalog(
    localRegion, searchCity, directory, {
      ids: lookupIds, center: nearbyView, editingQuery, query: view === 'explore' ? resultQuery : '', directoryFailed, retryDirectory,
      active, mapReady, ratedOnly, sample, seedOnly: emptySavedView || !!guide || (starter && !sample), selectedSlug,
      // Leaving a location search clears 'here' before the deferred request
      // changes. Its empty place query must never start the national catalog.
      enabled: !here && !request?.here && !ambiguous && (!browsingRegion || (!query && !searchCity && !ratedOnly) || !!directory || directoryFailed),
      urgent: !!(query || province || city || category || grade || scope || selectedSlug || sheetExpanded || view === 'saved' || discoveryMode === 'all' || withinView || nearbyView),
    })
  const snapshotRef = useRef<ExplorerSnapshot>(initialSnapshot)
  snapshotRef.current = { expandedDetails, nearbyView, outings, query, province, city, district, pickPage, scope, category, grade, view, withinView, selectedSlug,
    selectedCollection, footprintRegion, visibleCount, sheetExpanded, sheetFull, sheetTab, panelHidden, mapMode, ...listPositionRef.current, camera: cameraRef.current }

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
  }, [active, view, selectedCollection, footprintRegion, captureSnapshot, saveHistory])
  const scheduleHistory = useCallback(() => {
    clearTimeout(historyTimerRef.current)
    historyTimerRef.current = setTimeout(() => saveHistory(captureSnapshot()), 400)
  }, [captureSnapshot, saveHistory])
  const restoreSnapshot = useCallback((snapshot: ExplorerSnapshot) => {
    pendingSubmit.current = undefined
    pendingInterest.current = undefined
    setEditingQuery(false)
    setShowRecent(false)
    setExpandedFor(snapshot.expandedDetails ? detailFilterKey(snapshot) : undefined)
    setPanelHidden(!!snapshot.panelHidden)
    setSheetFull(!!snapshot.sheetFull)
    if (snapshot.mapMode) setMapMode(snapshot.mapMode)
    pendingRestoreRef.current = snapshot
    listPositionRef.current = { scrollTop: snapshot.scrollTop, focusSlug: snapshot.focusSlug }
    setPicker(undefined)
    setPickPage(snapshot.pickPage ?? 0); setDistrict(snapshot.district)
    setOutings(snapshot.outings)
    setNearbyView(snapshot.nearbyView)
    if (snapshot.nearbyView && !snapshot.camera) pendingNearbyFocus.current = snapshot.nearbyView
    setQuery(snapshot.query); setProvince(snapshot.province); setCity(snapshot.city); setScope(snapshot.scope)
    setCategory(snapshot.category); setGrade(snapshot.grade); setView(snapshot.view); setWithinView(snapshot.withinView)
    setSelectedSlug(snapshot.selectedSlug); setSelectedCollection(snapshot.selectedCollection); setVisibleCount(snapshot.visibleCount)
    setFootprintRegion(snapshot.footprintRegion)
    setSheetTab(snapshot.sheetTab); setSheetExpanded(snapshot.sheetExpanded)
    setMapPreview(undefined)
    pendingScopeFocus.current = snapshot.view === 'explore' && !snapshot.camera && !snapshot.selectedSlug &&
      !snapshot.nearbyView && !snapshot.withinView ? { province: snapshot.province, city: snapshot.city } : null
    pendingCollectionFocus.current = snapshot.view === 'saved' && !snapshot.camera && !snapshot.selectedSlug
      ? snapshot.selectedCollection : null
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
    }
    window.addEventListener('pagehide', flush)
    window.addEventListener('seekscape:before-navigation', flush)
    const unsubscribe = subscribeNavigation(onPopState)
    return () => {
      window.removeEventListener('pagehide', flush)
      window.removeEventListener('seekscape:before-navigation', flush)
      unsubscribe()
    }
  }, [captureSnapshot, saveHistory, restoreSnapshot])
  useEffect(() => { scheduleHistory() }, [expandedDetails, query, province, city, district, pickPage, scope, category, grade, view, withinView, nearbyView, outings, selectedSlug, selectedCollection, visibleCount, sheetExpanded, sheetFull, sheetTab, panelHidden, mapMode, scheduleHistory])
  useEffect(() => () => clearTimeout(historyTimerRef.current), [])
  useLayoutEffect(() => {
    const pending = pendingRestoreRef.current
    if (!pending) {
      if (!selectedSlug && listRef.current?.getClientRects().length) listRef.current.scrollTop = listPositionRef.current.scrollTop
      return
    }
    if (searchTerm !== deferredQuery || (!selectedSlug && (loadState === 'loading' || (pending.focusSlug && !lookup.byId.has(pending.focusSlug) && loadState === 'partial')))) return
    // Run after filter effects and layout. A restored search must not be reset
    // by the pagination effect or by deferred-query rendering.
    const frame = requestAnimationFrame(() => {
      if (pendingRestoreRef.current !== pending) return
      if (!selectedSlug && listRef.current?.getClientRects().length) {
        const target = pending.focusSlug ? listRef.current.querySelector<HTMLButtonElement>(
          `[data-place-id="${CSS.escape(pending.focusSlug)}"]`) : undefined
        const group = target?.closest<HTMLDetailsElement>('details.nearby-records')
        if (group) group.open = true
        listRef.current.scrollTop = pending.scrollTop
        target?.focus({ preventScroll: true })
      }
      pendingRestoreRef.current = null
    })
    return () => cancelAnimationFrame(frame)
  }, [loadState, lookup, selectedSlug, query, deferredQuery, view, visibleCount, sheetExpanded, sheetTab, province, city, district, pickPage, category, grade, scope, selectedCollection, nearbyView, expandedDetails, outings, withinView])
  useEffect(() => {
    if (selectedCollection && !plans.collections.some(collection => collection.id === selectedCollection)) setSelectedCollection('')
  }, [plans, selectedCollection])

  const shortViewport = useVisibleViewport(appShellRef)

  useEffect(() => {
    const listen = (event: StorageEvent) => {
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
  }, [deferredQuery, province, city, district, pickPage, scope, category, grade, view, withinView, withinView && !selectedSlug ? mapBounds : null, discoveryMode, selectedCollection, outings, nearbyView])

  const { selected, nearby, highlights, detailMapPlaces, detailsError, retryDetails } = usePlaceDetails(
    selectedSlug ? lookup.byId.get(selectedSlug) : undefined, nearbyAreas)
  useRememberPlace(active && selected?.slug === selectedSlug ? selected : undefined)
  useEffect(() => {
    if (!active) return
    document.title = selected ? [placeName(selected, language), locationName(selected, language), language === 'zh' ? '寻境' : 'Seekscape'].filter(Boolean).join(' · ') : t(language, 'siteTitle')
    document.querySelector('meta[name="description"]')?.setAttribute('content', t(language, 'siteDescription'))
  }, [language, active, selected])

  const { nearbyResults, savedAreas, collectionIds, orderedPlaces, collectionAreas, collectionEmpty,
    alternatives, filtered, visiblePlaces, refinementPlaces, hiddenCount, hiddenExample, overview, pages, page, picks, listed, immediateResults } = useExplorerResults({
    areas, lookup, language, guideIds: guide?.ids, starter, deferredQuery: resultQuery, discoveryMode: guide ? 'all' : discoveryMode, nearbyView, outings: resultOutings, pickPage, withinView,
    viewport: withinView && mapReady && !selectedSlug ? mapBounds : null,
    suggestRecovery: loadState === 'ready' && !ratedOnly && !ambiguous && !conflict && !selectedSlug && deferredQuery === searchTerm,
    province: searchProvince, city: searchCity, district: searchDistrict, activity, scope, category: resultCategory, grade: resultGrade, view, favorites, plans, selectedCollection,
  })
  useEffect(() => {
    if (!mapReady || !nearbyView || pendingNearbyFocus.current !== nearbyView || selectedSlug) return
    if (loadState !== 'ready' && loadState !== 'partial-error') return
    pendingNearbyFocus.current = undefined
    if (!nearbyResults.length) return
    setFocusAreas(nearbyResults)
    setFocusRegion(null)
    setFocusVersion(version => version + 1)
  }, [nearbyView, nearbyResults, loadState, selectedSlug, mapReady])
  const needsIntro = active && !selectedSlug && (!!guide || ((!!picks || !!nearbyView) &&
    listed.slice(0, visibleCount).some(p => prefersThemeText(p, language))))
  const themeText = useThemeText(needsIntro, province + city)
  const savedCount = favorites.size
  const showConnections = view === 'saved' && !!selectedCollection && lineCollection === selectedCollection && !nearbyView && !selectedSlug
  const detailFocus = !!selected && view === 'explore' && discoveryMode !== 'all' && !nearbyView?.all
  const mapPlaces = detailFocus
    ? detailMapPlaces : picks ?? (nearbyView ? nearbyResults : filtered)
  useEffect(() => { setMapPreview(undefined) }, [active, selectedCollection, selectedSlug, view, query, province, city, district, pickPage, category, grade, scope, nearbyView, withinView, collectionIds])
  const searchRegion = city ? undefined : getRegion(province || searchTerm)
  const regionHasNoData = !!searchRegion && !lookup.byRegion.has(searchRegion.id)
  const scopeBounds = useMemo((): Region['bounds'] | undefined => {
    if (!localRegion) return undefined
    const bounds = searchCity && directory?.regions[localRegion]?.find(row => row.city === searchCity)?.bounds
    return bounds ? [[bounds[0], bounds[1]], [bounds[2], bounds[3]]] : getRegion(localRegion)?.bounds
  }, [localRegion, searchCity, directory])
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
    const region = !query && !city && !district && !category && !grade && !scope ? getRegion(province) : undefined
    if (!region && loadState !== 'ready') return
    initialFocusPending.current = false
    // Version zero is the initial URL focus; TravelMap cancels it after user navigation.
    setFocusRegion(region ?? null)
    setFocusAreas(region ? [] : picks ?? filtered)
  }, [initialSnapshot, selectedSlug, query, province, city, category, grade, scope, view, focusVersion, loadState, picks, filtered])

  useEffect(() => {
    if (!active || selectedSlug || loadState !== 'ready' || deferredQuery !== searchTerm || withinView) return
    const target = pendingScopeFocus.current
    const entered = (starter || guide) && pendingInterest.current === query
    if (!entered && (!target || target.city !== city || target.province !== province)) return
    pendingScopeFocus.current = null
    pendingInterest.current = undefined
    setFocusRegion(null)
    setFocusAreas(picks ?? filtered)
    setFocusVersion(n => n + 1)
  }, [active, selectedSlug, city, province, loadState, filtered, picks, query, deferredQuery, searchTerm, starter, guide, withinView])

  // Re-entering from a theme can leave the explorer mounted with an older
  // catalog. Fit only after the destination list has its own records.
  useEffect(() => {
    if (!active || view !== 'saved' || selectedSlug || pendingCollectionFocus.current !== selectedCollection ||
        deferredQuery !== searchTerm || (loadState !== 'ready' && loadState !== 'partial-error')) return
    pendingCollectionFocus.current = null
    if (!filtered.length) return
    setFocusRegion(null)
    setFocusAreas(filtered)
    setFocusVersion(n => n + 1)
  }, [active, view, selectedSlug, selectedCollection, deferredQuery, searchTerm, loadState, filtered])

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
  const handleBounds = useCallback((bounds: MapBounds) => {
    setMapBounds(previous => previous && bounds.every((value, i) => value === previous[i]) ? previous : bounds)
  }, [])
  const handleCamera = useCallback((camera: MapCamera) => {
    cameraRef.current = camera
    if (!pendingRestoreRef.current) scheduleHistory()
  }, [scheduleHistory])
  const collapseSheet = useCallback(() => {
    if (!window.matchMedia(MOBILE_LAYOUT_QUERY).matches) return
    setSheetExpanded(false)
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  }, [])
  const exitPreview = useCallback(() => {
    if (mapPreview && document.activeElement?.classList.contains('map-pair-close')) {
      const selector = mapPreview.comparison ? '.compare-actions .primary-button' : '.collection-gap button'
      requestAnimationFrame(() => appShellRef.current?.querySelector<HTMLButtonElement>(selector)?.focus({ preventScroll: true }))
    }
    setMapPreview(undefined)
    setFocusRegion(null)
    setFocusAreas(null)
    if (mapPreview?.expanded) setSheetExpanded(true)
    if (mapPreview?.camera) setRestoreCamera({ ...mapPreview.camera })
  }, [mapPreview])
  useEffect(() => {
    // The desktop list remains usable beside the map. Never keep markers
    // for a previous selection after a removal or cancellation.
    if (mapPreview?.comparison && mapPreview.places !== comparison.places) exitPreview()
  }, [mapPreview, comparison.places, exitPreview])
  function previewOnMap(places: ScenicArea[], compare = false) {
    setMapPreview({ places, camera: mapPreview?.camera ?? cameraRef.current, comparison: compare,
      expanded: mapPreview?.expanded ?? sheetExpanded })
    setFocusRegion(null)
    setFocusAreas(places)
    setFocusVersion(n => n + 1)
    collapseSheet()
    requestAnimationFrame(() => appShellRef.current?.querySelector<HTMLButtonElement>('.map-pair-close')?.focus({ preventScroll: true }))
  }
  function openPreviewPlace(slug: string) {
    // A comparison or an exact namesake may be outside the current city package.
    const next = { ...emptyExplorerSnapshot(), selectedSlug: slug, sheetExpanded: true }
    saveHistory(captureSnapshot())
    saveHistory(next, true)
    restoreSnapshot(next)
  }
  function openSheet(tab: 'filters' | 'results') {
    setPanelHidden(false)
    setSheetTab(tab)
    setSheetExpanded(true)
    if (tab === 'filters') setAdvancedFilters(true)
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  }

  const toggleFavorite = useCallback((slug: string) => {
    const next = new Set(currentFavorites())
    const wasSaved = next.has(slug)
    const undoIndex = wasSaved ? [...next].indexOf(slug) : 0
    if (wasSaved) next.delete(slug)
    else next.add(slug)
    const persisted = persistFavorites(next)
    if (persisted) updateSavedPreview(slug, wasSaved ? undefined : lookup.byId.get(slug))
    showToast(persisted ? wasSaved ? 'removedToast' : 'addedToast' : 'storageToast', wasSaved ? slug : undefined, undoIndex)
  }, [showToast, lookup])
  function undoFavorite() {
    if (!toast?.undoSlug) return
    const next = restoreFavorite(currentFavorites(), toast.undoSlug, toast.undoIndex)
    showToast(persistFavorites(next) ? 'restoredToast' : 'storageToast')
  }
  function focusResults(results: ScenicArea[] | undefined = undefined, region: Region | null | undefined = !category && !grade && !scope && (!query.trim() || getRegion(query)?.id === searchRegion?.id) ? searchRegion : undefined) {
    results ??= nearbyView ? nearbyResults : searchTerm === deferredQuery ? picks ?? filtered : immediateResults(query)
    if (!results.length && !region) return
    if (withinView && !region) return
    setMapPreview(undefined)
    setPlace(undefined)
    setFocusAreas(results)
    setFocusRegion(region ?? null)
    setFocusVersion((value) => value + 1)
  }
  function browseResults(changes: Partial<ExplorerSnapshot>) {
    const current = captureSnapshot()
    const next: ExplorerSnapshot = {
      ...current, selectedSlug: undefined, nearbyView: undefined, expandedDetails: undefined, sheetExpanded: true,
      sheetTab: 'results', panelHidden: false, visibleCount: 30, scrollTop: 0, pickPage: 0, focusSlug: undefined,
      ...changes,
    }
    if (!next.withinView) next.camera = undefined
    saveHistory(current)
    saveHistory(next, true)
    restoreSnapshot(next)
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  }
  function chooseDestination(place: Pick<Destination, 'region' | 'city' | 'district'>, typed?: SearchRequest, keepQuery = false) {
    browseResults({
      view: 'explore', province: place.region, city: place.city,
      district: place.district,
      query: typed?.activity ? activityQuery(typed.activity, language) : keepQuery ? query : '', category: typed?.category || category, grade: typed?.grade || grade,
      outings: typed?.outings || (typed?.category || typed?.grade ? undefined : outings),
      withinView: false,
    })
  }
  function refine(field: Refinement, value: string) {
    if (!value) return
    const next: Partial<ExplorerSnapshot> = {
      province: searchProvince, city: searchCity, district: searchDistrict, category: resultCategory, grade: resultGrade,
      query: refinedQuery, outings: field === 'category' && resultOutings !== 'all' ? undefined : resultOutings,
    }
    if (field === 'province') { next.province = value; next.city = ''; next.district = undefined }
    if (field === 'city') { next.city = value; next.district = undefined }
    if (field === 'district') next.district = value
    if (field === 'category') next.category = value as PlaceCategory
    if (field === 'grade') next.grade = value
    browseResults(next)
  }
  function relax(field: typeof alternatives[number]['field']) {
    browseResults({ province: searchProvince, city: searchCity, district: field === 'district' ? undefined : searchDistrict,
      query: field === 'query' ? '' : refinedQuery, grade: field === 'grade' ? '' : resultGrade, outings: undefined,
      category: field === 'category' ? '' : resultCategory, scope: field === 'scope' ? '' : scope })
  }
  function openNamedRegion() {
    if (!browsingRegion || !query.trim()) return false
    if (preview?.around && target) {
      openSheet('results')
      requestAnimationFrame(() => listRef.current?.querySelector<HTMLElement>('[data-search-around]')?.focus())
      return true
    }
    if (neighborhood) {
      if (centers.length === 1 && searchTerm === deferredQuery) showAround(centers[0], neighborhood.around)
      else {
        openSheet('results')
        if (centers.length) requestAnimationFrame(() => listRef.current?.querySelector<HTMLElement>('[data-search-around]')?.focus())
      }
      return true
    }
    const typed = explorerRequest(query, directory, province)
    if (!typed) return false
    if (typed.destinations.length > 1 || (!typed.destinations.length && !province && !city && !typed.grade)) {
      setPicker({ query: typed.destinations.length > 1 ? typed.term : '' })
      return true
    }
    chooseDestination(typed.destinations[0] ?? { region: province, city, district }, typed)
    return true
  }
  function focusRecent(event: React.KeyboardEvent<HTMLInputElement>) {
    if (query || event.key !== 'ArrowDown') return
    const first = listRef.current?.querySelector<HTMLElement>('[data-recent-place]')
    if (first) { event.preventDefault(); first.focus() }
  }
  function editQuery(value: string) {
    setShowRecent(!value)
    pendingInterest.current = value
    pendingScopeFocus.current = null
    setEditingQuery(!!value)
    if (outings === 'all' && !province && !city && !category && !grade && !scope && !withinView) setOutings(undefined)
    setNearbyView(undefined)
    setPickPage(0)
    setQuery(value)
    setPlace(undefined)
  }
  function submitSearch(mobile: boolean) {
    setEditingQuery(false)
    if (here) {
      openSheet('results')
      requestAnimationFrame(() => listRef.current?.querySelector<HTMLElement>('[data-search-here]')?.focus())
      return
    }
    // A paste and Enter can arrive before either the directory or the
    // deferred filter. Do not interpret the last list as the new query.
    if (browsingRegion && searchTerm && ((!directory && !directoryFailed) || deferredQuery !== searchTerm)) {
      pendingSubmit.current = { query, mobile, source: document.activeElement }
      return
    }
    pendingSubmit.current = undefined
    if (openNamedRegion()) return
    if (!mobile) { focusResults(); return }
    if (withinView) { openSheet('results'); return }
    if (mapReady && (filtered.length || searchRegion) && deferredQuery === searchTerm) {
      focusResults()
      collapseSheet()
    } else openSheet('results')
  }
  useEffect(() => {
    const submission = pendingSubmit.current
    if (!submission) return
    if (!active || !browsingRegion || selectedSlug || query !== submission.query || document.activeElement !== submission.source) {
      pendingSubmit.current = undefined
      return
    }
    if ((directory || directoryFailed) && searchTerm === deferredQuery) submitSearch(submission.mobile)
  }, [active, browsingRegion, selectedSlug, directory, directoryFailed, searchTerm, deferredQuery, query])
  function startNearby(point: NearbyView) {
    const accuracy = point.accuracy ?? 0
    const current = captureSnapshot()
    saveHistory(current)
    const camera: MapCamera = { center: [point.longitude, point.latitude], zoom: point.originSlug ? 11 : accuracy > 10000 ? 8 : accuracy > 1000 ? 10 : 12, pitch: 0, bearing: 0 }
    const next = { ...emptyExplorerSnapshot(), nearbyView: point, sheetExpanded: true, camera }
    saveHistory(next, true)
    pendingNearbyFocus.current = point
    restoreSnapshot(next)
  }
  function showAround(place: ScenicArea, options?: NeighborhoodOptions) {
    startNearby({ ...options, latitude: place.latitude, longitude: place.longitude, originSlug: place.slug })
  }
  function changeNearbyChoices(next: NearbyView) {
    // A reload can start before the scroll/camera history timer fires.
    saveHistory({ ...captureSnapshot(), nearbyView: next, visibleCount: 30, scrollTop: 0, focusSlug: undefined })
    pendingNearbyFocus.current = next
    setNearbyView(next)
  }
  function changeDiscoveryMode(value: DiscoveryMode) {
    setNearbyView(undefined)
    setExpandedFor(undefined)
    setDiscoveryMode(value)
    // A display preference does not reset the current camera or other filters.
    try { localStorage.setItem(DISCOVERY_KEY, value) } catch { /* Retain this visit's preference. */ }
  }
  function updateProvince(value: string) {
    setOutings(undefined)
    pendingScopeFocus.current = null
    setProvince(value)
    setPickPage(0)
    setCity('')
    setDistrict(undefined)
    setPlace(undefined)
    const region = getRegion(value)
    if (region) focusResults([], region)
    else pendingScopeFocus.current = { province: '', city: '' }
  }
  function clearFilters() { setDistrict(undefined); setPickPage(0); setOutings(undefined); setNearbyView(undefined); setQuery(''); setProvince(''); setCity(''); setScope(''); setCategory(''); setGrade(''); setWithinView(false); setSelectedCollection('') }
  function searchMapView() {
    setNearbyView(undefined)
    setPlace(undefined)
    setWithinView(true)
    setPickPage(0)
    pendingScopeFocus.current = null
    openSheet('results')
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
        if (mapPreview) { event.preventDefault(); exitPreview() }
        else if (selectedSlug) { event.preventDefault(); closeDetail() }
        else if (comparison.places) { event.preventDefault(); comparison.cancel() }
        else collapseSheet()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [active, sourcesOpen, selectedSlug, setPlace, closeDetail, collapseSheet, mapPreview, exitPreview, comparison.places, comparison.cancel])

  function compareFromDetail(place: ScenicArea) {
    if (!comparison.places?.some(p => p.slug === place.slug)) comparison.toggle(place)
    // A detail link can open with no list behind it. Continue locally so
    // finding the second place does not require the national catalog.
    if (view === 'explore' && !query && !province && !city && !category && !grade && !scope && !withinView && !nearbyView) {
      const region = placeRegion(place)
      if (region && region.id !== 'world') {
        pendingScopeFocus.current = { province: region.id, city: place.city_zh }
        setProvince(region.id)
        setDistrict(undefined)
        setCity(place.city_zh)
      }
    }
    setPlace(undefined)
    openSheet('results')
  }
  const cityName = language === 'en' && city ? availableCities.find(([zh]) => zh === city)?.[1] || city : city
  const cityShortcuts = useMemo(() => directory && browsingRegion && !province && !request && !guide
    ? matchingCities(directory, deferredQuery) : [], [directory, browsingRegion, province, request, guide, deferredQuery])
  const districtName = language === 'en' && district ? areas.find(row => row.district_zh === district && row.district_en)?.district_en || district : district
  const zh = language === 'zh'
  const locationLabel = cityName || (province ? regionName(getRegion(province)!, language) : '')
  const locationButton = browsingRegion && !selected && <button type="button" className="destination-trigger" aria-haspopup="dialog"
    aria-label={locationLabel ? locationLabel + (zh ? '，切换城市或地区' : ', change city or region') :
      zh ? '选城市或地区' : 'City or region'} onClick={() => setPicker({})}>
    <span>{locationLabel || (zh ? '选城市' : 'City')}</span><ChevronDown size={14} aria-hidden="true"/>
  </button>
  const activeFilters = [
    ...(districtName ? [{ id: 'district', name: districtName, clear: () => { setPickPage(0); setDistrict(undefined) } }] : []),
    ...(category ? [{ id: 'category', name: t(language, category), clear: () => setCategory('') }] : []),
    ...(grade ? [{ id: 'grade', name: grade === 'rated' ? t(language, 'ratedGrades') : grade === 'unrated' ? t(language, 'otherGrades') : grade, clear: () => setGrade('') }] : []),
    ...(scope ? [{ id: 'scope', name: t(language, scope), clear: () => setScope('') }] : []),
    ...(withinView ? [{ id: 'view', name: t(language, 'onlyInView'), clear: () => setWithinView(false) }] : []),
    ...(city ? [{ id: 'city', name: cityName, clear: () => { setPickPage(0); setOutings(undefined); setCity(''); setDistrict(undefined) } }] : []),
    ...(province ? [{ id: 'province', name: regionName(getRegion(province)!, language), clear: () => { setPickPage(0); setOutings(undefined); setProvince(''); setCity(''); setDistrict(undefined) } }] : []),
  ]
  const filterCount = activeFilters.length
  const countLabel = here ? '' : loadState === 'ready' || listed.length ? `${listed.length.toLocaleString(language === 'zh' ? 'zh-CN' : 'en')}${loadState === 'ready' || emptySavedView ? '' : '+'}` : '…'


  const mapConnections = mapPreview ? (mapPreview.comparison ? undefined : mapPreview.places) :
    showConnections ? orderedPlaces : undefined
  const nearbyTitle = nearbyView?.all && nearbyView.interest ? zh ? '按距离排序' : 'By distance' :
    t(language, nearbyView?.all ? 'nearbyAll' : 'nearbyPicks')
  const resultTitle = guide ? zh ? '主题里的地点' : 'Theme matches' : starter ? zh ? '先看这几处' : 'A few ideas' : nearbyView ? nearbyTitle :
    t(language, picks ? 'regionalPicks' : withinView && mapReady ? 'inView' : view === 'saved' ? 'savedList' :
      query || province || city || scope || category || grade ? 'found' : 'worthVisiting')
  const locatedPoint = useMemo(() => nearbyView?.accuracy !== undefined && !nearbyView.originSlug
    ? { longitude: nearbyView.longitude, latitude: nearbyView.latitude, accuracy: nearbyView.accuracy } : undefined, [nearbyView])
  const searchCenter = useMemo(() => {
    if (!nearbyView?.originSlug) return
    const origin = lookup.byId.get(nearbyView.originSlug)
    if (origin) return { longitude: nearbyView.longitude, latitude: nearbyView.latitude,
      label: t(language, 'nearbyFrom', { name: placeName(origin, language) }) }
  }, [nearbyView, lookup, language])
  const mapScope = guide ? (guide.label ?? guide.title)[language] : here ? t(language, 'findNearby') : detailFocus ? (zh ? '附近看点' : 'Nearby sights') : previewCity ? destinationName(previewCity, language) : nearbyView ? nearbyTitle :
    view === 'saved' ? t(language, 'savedList') :
    districtName || cityName || (province ? regionName(getRegion(province)!, language) : t(language, 'allRegions'))
  const previewScope = mapPreview?.comparison ? (language === 'zh' ? '地点对比' : 'Compare places') :
    mapPreview && (language === 'zh' ? '直线约 ' : 'Straight line · ') +
      separationLabel(distanceKm(mapPreview.places[0], mapPreview.places[1]), language)
  // Keep the first result above the fold and first in keyboard order on short screens.
  const compactResults = !!query.trim() || (shortViewport && browsingRegion)
  const groupRecords = browsingRegion && loadState === 'ready' && discoveryMode === 'travel' &&
    !picks && !guide && !comparison.places && !selectedSlug
  const resultPage = useMemo(() => {
    const rows = listed.slice(0, visibleCount)
    return groupRecords ? groupNearbyNames(rows, 'results') : { primary: rows, siblings: undefined, more: [] }
  }, [listed, visibleCount, groupRecords])
  const leadResult = (resultQuery || shortViewport) && browsingRegion && !ambiguous ? resultPage.primary[0] : undefined
  const around = neighborhood?.around ?? preview?.around
  const centers = preview?.around && target && loadState === 'ready' ? neighborhoodCenters(preview.term, listed, true) :
    landmark && leadResult ? neighborhoodCenters(landmark, listed) : []
  function selectOutings(choice: ExplorerSnapshot['outings'], next = 0) {
    if (starter && choice === 'all') {
      browseResults({ outings: 'all', query: refinedQuery, category: resultCategory })
      return
    }
    if (preview && !interestPreview) {
      browseResults({ province: searchProvince, city: searchCity, district: searchDistrict, category: resultCategory, grade: resultGrade,
        query: refinedQuery, outings: choice, pickPage: next })
      return
    }
    saveHistory({ ...captureSnapshot(), outings: choice, pickPage: next, visibleCount: 30, scrollTop: 0, focusSlug: undefined })
    setOutings(choice)
    setPickPage(next)
    if (withinView || !overview) return
    setFocusRegion(null)
    setFocusAreas(choice === 'all' ? filtered : overview.select(choice, (next + 1) * 8).slice(next * 8))
    setFocusVersion(n => n + 1)
  }
  const showInterests = !activity && !resultCategory && !resultGrade && !scope
  const interestRow = showInterests || !picks || (!!resultOutings && resultOutings !== 'all')
  const allText = sample ? (zh ? '看全部' : 'See all') : starter ? (zh ? '全部地点' : 'All places') : (zh ? '全部 ' : 'All ') + visiblePlaces.length.toLocaleString(language)
  const allLabel = starter ? allText : t(language, 'allTravelPlaces') + ' · ' + visiblePlaces.length.toLocaleString(language)
  const allButton = (sample || (overview && !interestPreview)) && <button className="outings-all" aria-label={starter ? allText : allText + ' · ' + t(language, 'allTravelPlaces')} title={allLabel}
    aria-pressed={resultOutings === 'all'} onClick={() => selectOutings('all')}>
    {allText}</button>
  const interest = nearbyView?.interest ?? resultOutings
  const cardCategory = activity || guide ? 'activity' : interest === 'park' || interest === 'museum' ? interest : resultCategory
  const renderCard = (area: ScenicArea, record?: string) => <AreaCard key={area.slug} area={area}
    compareIndex={comparison.places ? comparison.places.findIndex(p => p.slug === area.slug) + 1 : undefined}
    compareFull={comparison.places?.length === compareLimit} onCompare={comparison.places ? comparison.toggle : undefined}
    overview={!!picks} selectedCategory={cardCategory}
    summary={record || (guide ? themeText?.[area.slug]?.[language === 'zh' ? 0 : 1] : nearbyView || picks ? nearbyLine(area, language, themeText?.[area.slug]?.[language === 'zh' ? 0 : 1], cardCategory) : undefined)}
    distance={'distance_km' in area ? Number(area.distance_km) : undefined} language={language} saved={favorites.has(area.slug)} onSelect={setPlace} onSave={toggleFavorite} />
  function renderResult(place: ScenicArea) {
    const others = resultPage.siblings?.get(place.slug)
    return others ? <NearbyRecords key={place.slug} main={place} others={others} language={language}
      favorites={favorites} renderCard={renderCard}/> : renderCard(place)
  }

  return (
    <div ref={appShellRef} className="app-shell" data-compact-results={compactResults} data-language={language} data-catalog-state={loadState} data-discovery-mode={discoveryMode}>
      <a className="skip-link" href="#place-results" onClick={() => { setPanelHidden(false); setPlace(undefined); setSheetTab('results'); setSheetExpanded(true); requestAnimationFrame(() => listRef.current?.focus()) }}>{t(language, 'skipToResults')}</a>
      <SiteHeader view={view} language={language} toggleLanguage={toggleLanguage} onAbout={() => setSourcesOpen(true)}/>
      <main className="workspace" data-panel-hidden={panelHidden} data-sheet-expanded={sheetExpanded && !panelHidden}
        data-has-detail={!!selected} data-sheet-full={sheetFull && sheetExpanded} data-empty-saved={emptySavedView}>
        <aside id="explorer-panel" className={`explorer-panel ${sheetExpanded ? 'expanded' : ''} ${selected ? 'has-detail' : ''} ${query || filterCount || view === 'saved' ? 'is-browsing' : ''}`} data-sheet-tab={sheetTab} aria-label={t(language, 'destinations')}>
          <SheetHandle controls="explorer-panel" language={language} size={panelHidden ? 'peek' : sheetFull && sheetExpanded ? 'full' : 'default'}
            onChange={size => { setPanelHidden(size === 'peek'); setSheetFull(size === 'full'); setSheetExpanded(size !== 'peek') }}/>

          {selected ? <PlaceSelection
            area={selected} language={language} themeId={origin?.slug === selected.slug ? origin.id : undefined}
            plans={plans} onPlansChange={changePlans} saved={favorites.has(selected.slug)} onToggleFavorite={toggleFavorite}
            comparisonIndex={comparison.places ? comparison.places.findIndex(p => p.slug === selected.slug) + 1 : 0}
            comparisonFull={comparison.places?.length === compareLimit} onCompare={() => compareFromDetail(selected)}
            nearby={nearby} highlights={highlights} neighborError={neighborError} onRetryNeighbors={retryNeighbors}
            detailsError={detailsError} onRetryDetails={retryDetails} onSelect={setPlace}
            onExploreAround={() => showAround(selected)}
            onExpand={() => setSheetExpanded(true)} onClose={closeDetail} onCopied={() => showToast('sharedToast')}
          /> : <>
            <div className="mobile-sheet-actions" role="group" aria-label={t(language, 'destinations')}>
              <button className={`sheet-tab ${sheetExpanded && sheetTab === 'filters' ? 'active' : ''}`} aria-expanded={sheetExpanded && sheetTab === 'filters'} aria-controls="place-filters" onClick={() => { if (sheetExpanded && sheetTab === 'filters') collapseSheet(); else openSheet('filters') }}><SlidersHorizontal size={18} /><span>{t(language, 'filters')}</span>{filterCount > 0 && <span className="sheet-count">{filterCount}</span>}</button>
              <button className={`sheet-tab ${sheetExpanded && sheetTab === 'results' ? 'active' : ''}`} aria-expanded={sheetExpanded && sheetTab === 'results'} aria-controls="place-results" onClick={() => { if (sheetExpanded && sheetTab === 'results') collapseSheet(); else openSheet('results') }}><MapPin size={18} /><span>{t(language, 'placesList')}</span>{!here && <span className="sheet-count">{countLabel}</span>}</button>
              {compactResults && sheetExpanded && sheetTab === 'results' && !comparison.places && listed.length > 0 &&
                <CompareStart compact language={language} onStart={comparison.start}/>}
            </div>
            <h1 className="sr-only">{t(language, view === 'saved' ? 'saved' : 'explore')}</h1>
            <div id="place-filters" className="search-and-filters" onChangeCapture={event => {
              if (event.target instanceof HTMLInputElement && event.target.type === 'search') return
              setPickPage(0); setNearbyView(undefined)
            }}>
              <form className="search-form" role="search" onSubmit={(event) => { event.preventDefault(); submitSearch(false) }}>{locationButton || <Search size={18} aria-hidden="true" />}<SearchInput inputRef={desktopSearchRef} autoComplete="off" spellCheck={false} onKeyDown={focusRecent} enterKeyHint="search" aria-label={t(language, view === 'saved' ? 'savedSearch' : 'searchLabel')} placeholder={t(language, view === 'saved' ? 'savedSearch' : 'searchPlaceholder')} value={query} onFocus={() => setShowRecent(true)} onValueChange={editQuery} />{query && <button className="search-clear" type="button" onClick={() => editQuery('')} aria-label={t(language, 'clearSearch')}><X size={15} /></button>}<button className="search-submit" type="submit" aria-label={t(language, 'submitSearch')} disabled={!query.trim() && !filtered.length && !searchRegion}><ArrowRight size={17} /></button></form>
              <button className="desktop-filters-toggle" aria-expanded={desktopFiltersExpanded} aria-controls="filter-options" onClick={() => setDesktopFiltersExpanded(value => !value)}><SlidersHorizontal size={16} /><strong>{t(language, 'filters')}{filterCount > 0 && <span className="sheet-count">{filterCount}</span>}</strong><small>{t(language, 'filterOptionsHint')}</small>{desktopFiltersExpanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}</button>
              <div id="filter-options" className={`filter-options ${desktopFiltersExpanded ? 'is-open' : ''}`}>
              {view === 'explore' && <div className="discovery-control">
                <div className="discovery-switch" role="group" aria-label={t(language, 'discoveryLabel')}>{(['travel', 'all'] as const).map(mode => <button key={mode} aria-pressed={discoveryMode === mode} className={discoveryMode === mode ? 'active' : ''} onClick={() => changeDiscoveryMode(mode)}>{t(language, mode === 'travel' ? 'travelMode' : 'allDetailsMode')}</button>)}</div>
                <p>{t(language, expandedDetails ? 'matchesRevealed' : discoveryMode === 'travel' ? 'travelModeHelp' : 'allDetailsHelp')}</p>
              </div>}
              <div className="filter-row"><label className="province-select region-select"><SlidersHorizontal size={14} /><select aria-label={t(language, 'regionFilter')} value={province} onChange={(event) => updateProvince(event.target.value)}><option value="">{t(language, 'allRegions')}</option>{BROWSE_REGIONS.map((item) => <option key={item.id} value={item.id}>{regionName(item, language)}</option>)}</select><ChevronDown size={13} /></label><label className="province-select category-select"><select aria-label={t(language, 'categoryFilter')} value={category} onChange={(event) => { setCategory(event.target.value as PlaceCategory | ''); if (outings !== 'all') setOutings(undefined) }}><option value="">{t(language, 'allCategories')}</option>{PLACE_CATEGORIES.map((item) => <option key={item} value={item}>{t(language, item)}</option>)}</select><ChevronDown size={13} /></label></div>
              <div className="city-filter-row">{availableCities.length > 0 && <label className="province-select region-select"><select aria-label={t(language, 'cityFilter')} value={city} onChange={(event) => { const value = event.target.value; pendingScopeFocus.current = value ? { province, city: value } : null; setOutings(undefined); setDistrict(undefined); setCity(value); if (!value) focusResults([], getRegion(province)) }}><option value="">{t(language, 'allCities')}</option>{availableCities.map(([zh, en]) => <option key={zh} value={zh}>{language === 'en' ? en : zh}</option>)}</select><ChevronDown size={12} /></label>}</div>
              <div className="rating-row"><label className="province-select rating-select"><select aria-label={t(language, 'gradeFilter')} value={grade} onChange={(event) => setGrade(event.target.value)}><option value="">{t(language, 'allGrades')}</option><option value="rated">{t(language, 'ratedGrades')}</option>{SCENIC_GRADES.map(value => <option key={value} value={value}>{value}</option>)}<option value="unrated">{t(language, 'otherGrades')}</option></select><ChevronDown size={12} /></label><button className={`text-button more-filters-button ${advancedFilters ? 'active' : ''}`} aria-expanded={advancedFilters} aria-controls="advanced-filters" onClick={() => setAdvancedFilters((open) => !open)}>{t(language, 'moreFilters')}<SlidersHorizontal size={12} /></button></div>
              <div id="advanced-filters" className={`advanced-filters ${advancedFilters ? 'is-open' : ''}`}><div className="filter-row"><label className="province-select scope-select"><select aria-label={t(language, 'scopeFilter')} value={scope} onChange={(event) => setScope(event.target.value as PlaceScope | '')}><option value="">{t(language, 'allScopes')}</option>{(['site', 'spot', 'trail'] as const).map((item) => <option value={item} key={item}>{t(language, item)}</option>)}</select><ChevronDown size={12} /></label></div></div>
              <div className="view-filter-row"><label className="viewport-filter"><input type="checkbox" checked={withinView} disabled={!mapReady} onChange={(event) => setWithinView(event.target.checked)} />{t(language, 'onlyInView')}</label>{(query || province || city || scope || category || grade || withinView) && <button className="text-button" onClick={clearFilters}>{t(language, 'clearFilters')}</button>}</div>
              {browsingRegion && !query && !province && <div className="suggestions"><span>{t(language, 'startingPoints')}</span>{startingRegions.map(region =>
                <button key={region.id} onClick={() => updateProvince(region.id)}>{regionName(region, language)}<ArrowRight size={11} /></button>)}</div>}
              </div>
            </div>
            <div className="mobile-filter-footer"><button className="primary-button" onClick={() => { if (!mapReady) openSheet('results'); else { if (!withinView) focusResults(); collapseSheet() } }}><MapPin size={17} />{t(language, mapReady ? 'showMap' : 'placesList')}<span>{countLabel}</span></button></div>
            {activeFilters.length > 0 && <div className="active-filters" data-location-only={browsingRegion && !query && !district && !scope && !category && !grade && !withinView} aria-label={t(language, 'activeFilters')}>{activeFilters.map(filter => <button key={filter.id} type="button" onClick={filter.clear} aria-label={t(language, 'removeFilter', { name: filter.name })}>{filter.name}<X size={12} aria-hidden="true" /></button>)}</div>}
            {updatingQuery && <p className="search-progress" role="status">{t(language, 'searchingPlaces')}</p>}
            {here ? null : comparison.places ? <CompareControls selection={comparison} language={language}
              onMap={mapReady ? places => previewOnMap(places, true) : undefined}/> :
              <div className="results-heading"><h2 aria-live="polite" aria-atomic="true">{resultPage.more.length ? zh ? '地点记录' : 'Place records' : resultTitle}<span>{countLabel}</span></h2>
                {listed.length > 0 && <CompareStart language={language} onStart={comparison.start}/>}
                <button className="text-button results-map-button" disabled={!mapReady || (nearbyView ? !listed.length : !filtered.length && !searchRegion)} onClick={() => { if (!withinView) focusResults(); collapseSheet() }}>{t(language, 'mapResults')}<ArrowUpRightIcon /></button>
              </div>}
            <div id="place-results" ref={listRef} tabIndex={-1} aria-busy={updatingQuery} className={`results-scroll ${updatingQuery ? 'is-updating' : ''}`} onScroll={(event) => { if (!event.currentTarget.getClientRects().length) return; listPositionRef.current.scrollTop = event.currentTarget.scrollTop; scheduleHistory() }}>
              {here ? active && <LocationSearch key={query} language={language} options={here}
                onLocated={startNearby} onChooseCity={() => setPicker({})}/> : <>
              {browsingRegion && !request && !landmark && resultQuery && !withinView && !filtered.length && deferredQuery === searchTerm &&
                (!searchProvince || loadState === 'ready') &&
                <ExplorerSuggestions term={resultQuery} language={language} province={searchProvince} city={searchCity} district={searchDistrict}
                  category={resultCategory} grade={resultGrade} scope={scope} directory={directory} onOpen={openPreviewPlace}
                  onCity={row => chooseDestination(row, undefined, true)} onSearch={name => browseResults({ query: name })}/>}
              {!updatingQuery && guides && Array.isArray(guideIndex) && guideIndex.map(index => {
                const option = guides.results[index]
                return <div className="guide-result" key={index}>
                  <a onClick={followSiteLink} href={'?' + new URLSearchParams({ theme: option.theme, lang: language })}>
                    {zh ? '主题' : 'Theme'} · {option.title[language]} <ArrowRight size={14}/></a>
                </div>
              })}
              {!updatingQuery && guide && <div className="guide-result">
                <a onClick={followSiteLink} href={'?' + new URLSearchParams({ theme: guide.theme, lang: language })}>
                  {guide.title[language]}{guide.label && ' · ' + guide.label[language]} <ArrowRight size={14}/></a>
                <button type="button" className="text-button" onClick={() => browseResults({ outings: 'all' })}>
                  {zh ? '按地名搜' : 'Search names'}</button>
              </div>}
              {request && request.destinations.length > 0 && <div className="search-destinations">
                {ambiguous && <strong>{target?.district ? zh ? '你想去哪个区县？' : 'Which district do you mean?' : zh ? '你想去哪个城市？' : 'Which city do you mean?'}</strong>}
                {request.destinations.map(place => <button key={place.region + '/' + place.city + '/' + place.district} type="button"
                  onClick={() => chooseDestination(place, request)}>
                  {conflict ? zh ? '切换到' : 'Switch to ' : zh ? '查看' : 'Explore '}{destinationName(place, language)}
                  {ambiguous && ' · ' + regionName(getRegion(place.region)!, language)}
                  {request.activity && ' · ' + activities[request.activity].label[language]}
                  {request.category && ' · ' + t(language, request.category)}
                  {request.grade && ' · ' + request.grade}
                  {request.outings && ' · ' + t(language, request.outings === 'museum' ? 'museumIntent' : request.outings)}
                  <ArrowRight size={14}/></button>)}
              </div>}
              {around && <NeighborhoodChoices term={landmark || preview?.term || ''} regional={!!preview?.around}
                language={language} centers={centers} options={around}
                onChoose={place => showAround(place, around)}/>}
              {active && starterHome && !query && showRecent && !outings && !pickPage && <RecentPlaces language={language}
                focusSearch={() => (mobileSearchRef.current?.getClientRects().length ? mobileSearchRef : desktopSearchRef).current?.focus()}
                onOpen={openPreviewPlace}/>}
              {leadResult && renderResult(leadResult)}
              {overview && interestRow && !interestPreview && <div className="nearby-interests outing-options" role="group" aria-label={t(language, 'regionalPicks')}>
                {([undefined, 'walk', 'museum', 'heritage'] as const).filter(choice =>
                  (!choice && (showInterests || !picks)) || (choice && ((showInterests && overview.interests.has(choice)) || resultOutings === choice))).map(choice =>
                  <button key={choice ?? 'picks'} aria-pressed={resultOutings === choice} onClick={() => selectOutings(choice)}>
                    {t(language, choice === 'museum' ? 'museumIntent' : choice ?? 'allInterests')}
                  </button>)}
                {allButton}
              </div>}
              {browsingRegion && !ambiguous && !guide && <div className="narrow-tools">
                {interestPreview && <button className="starter-nearby" aria-haspopup="dialog" onClick={() => setPicker({})}>
                  {zh ? '按城市找' : 'By city'} <ChevronDown size={14}/></button>}
                {starterHome && lookup.byId.has('west-lake') && <button className="starter-nearby" onClick={() => showAround(lookup.byId.get('west-lake')!)}>
                  {t(language, 'westLakeNearby')} <ArrowRight size={14}/></button>}
                {!starter && refinementPlaces.length > 8 && loadState === 'ready' &&
                  <ResultRefinements language={language} places={refinementPlaces} province={searchProvince} city={searchCity}
                    district={searchDistrict} category={resultCategory} grade={resultGrade} onChange={refine}
                    limit={picks && pages > 1 ? (interestRow ? 2 : 1) : undefined}/>}
                {picks && pages > 1 && <button className="pick-next" onClick={() => selectOutings(resultOutings, (page + 1) % pages)}>
                  {zh ? '换一组' : 'Next'} <span>{page + 1}/{pages}</span></button>}
                {(!interestRow || interestPreview) && allButton}
              </div>}

              {!starter && !nearbyView && view === 'explore' && !query && !filterCount && lookup.byId.has('west-lake') && <button className="text-button nearby-preview"
                onClick={() => showAround(lookup.byId.get('west-lake')!)}>{t(language, 'westLakeNearby')}<ArrowRight size={14} /></button>}
              {nearbyView && <section className="nearby-options">
                <div className="nearby-range"><span>{searchCenter && <><i className="search-center-key" aria-hidden="true" />{searchCenter.label} · </>}<label>{t(language, 'searchRadius')} <select aria-label={t(language, 'searchRadius')} value={nearbyView.radius ?? 10}
                  onChange={e => changeNearbyChoices({ ...nearbyView, radius: Number(e.target.value) as NearbyRadius })}>
                  {nearbyRadii.map(km => <option key={km} value={km}>{km} km</option>)}</select></label></span><button className="text-button" onClick={clearFilters}>{t(language, 'exitNearby')}</button></div>
                <div className="nearby-interests">{([undefined, 'walk', 'museum', 'park', 'heritage'] as const).map(interest =>
                  <button key={interest ?? 'picks'} aria-pressed={(!nearbyView.all || !!interest) && nearbyView.interest === interest}
                    onClick={() => changeNearbyChoices({ ...nearbyView, all: false, interest })}>
                    {interest === 'park' ? zh ? '公园' : 'Parks' : t(language, interest === 'museum' ? 'museumIntent' : interest ?? 'allInterests')}
                  </button>)}</div>
                {nearbyView.interest && <button className="text-button nearby-sort" onClick={() => changeNearbyChoices({ ...nearbyView, all: !nearbyView.all })}>
                  {nearbyView.all ? zh ? '返回精选' : 'Back to picks' : zh ? '按距离看同类地点' : 'Same type by distance'}<ArrowRight size={14}/></button>}
                {(!nearbyView.all || nearbyView.interest) && <button className="text-button" onClick={() => changeNearbyChoices({ ...nearbyView, all: true, interest: undefined })}>{t(language, 'browseNearby')}<ArrowRight size={14} /></button>}
              </section>}
              {cityShortcuts.slice(0, 3).map(row => <button key={row.file} className="text-button"
                onClick={() => chooseDestination(row, undefined, true)}>
                {zh ? '只看' + row.city + '地点' : 'Search in ' + row.en}</button>)}
              {browsingRegion && (province || city) && !request && query.trim() && <button className="text-button" onClick={() => browseResults({
                province: '', city: '', district: undefined, query, category: '', grade: '', scope: '', outings: undefined, withinView: false,
              })}>{language === 'zh' ? '搜索全部地点中的「' + query.trim() + '」' : 'Search all places for “' + query.trim() + '”'}</button>}
              {view === 'saved' && <Suspense fallback={<p role="status">{t(language, 'loadingInterface')}</p>}><SavedTools protectedStorage={protectedStorage} footprintRegion={footprintRegion} onFootprintRegion={setFootprintRegion} collectionIds={collectionIds}
                outputResults={loadState === 'ready' && (filterCount || searchTerm) && deferredQuery === searchTerm && !nearbyView ? listed : undefined}
                onShowPair={mapReady ? (first, second) => previewOnMap([first, second]) : undefined}
                lineVisible={showConnections} onToggleLine={() => {
                setMapPreview(undefined)
                setLineCollection(showConnections ? '' : selectedCollection)
                if (!showConnections) { setFocusAreas(collectionAreas); setFocusVersion(v => v + 1); collapseSheet() }
              }} byId={lookup.byId} ready={loadState === 'ready'} sources={metadata?.sources} favorites={favorites} plans={plans} language={language} selectedCollection={selectedCollection} onSelectCollection={id => {
                pendingCollectionFocus.current = id
                setSelectedCollection(id)
              }} onPlansChange={changePlans} onImportBackup={importBackup} /></Suspense>}
              {selectedSlug && !selected && (loadState === 'partial' || loadState === 'loading') && <p className="catalog-notice" role="status">{t(language, 'openingSharedPlace')}</p>}
              {view === 'saved' && loadState === 'ready' && favorites.size > savedAreas.length && <p className="catalog-notice" role="status">{t(language, 'missingSavedPlaces', { count: favorites.size - savedAreas.length })}</p>}
              {selectedSlug && !selected && loadState === 'ready' && <div className="catalog-notice" role="status"><strong>{t(language, 'placeUnavailableTitle')}</strong><p>{t(language, 'placeUnavailableBody')}</p><button className="text-button" onClick={() => setPlace(undefined)}>{t(language, 'dismissNotice')}</button></div>}
              {!ambiguous && loadState === 'loading' && !areas.length && <div className="empty-state"><span className="skeleton-line" /><span className="skeleton-line" /><p>{t(language, 'loadingPlaces')}</p></div>}
              {!ambiguous && !emptySavedView && (loadState === 'partial' || loadState === 'partial-error') && <div className="catalog-notice" role="status"><p>{loadState === 'partial' && receivedCount > 0 ? t(language, 'preparingCatalog', { count: receivedCount.toLocaleString(), total: (metadata?.totalCount ?? areas.length).toLocaleString() }) : t(language, loadState === 'partial' ? 'loadingMore' : 'moreDataError')}</p>{loadState === 'partial-error' && <button className="text-button" onClick={retryCatalog}>{t(language, 'retry')}</button>}</div>}
              {!ambiguous && loadState === 'error' && <div className="empty-state"><Info size={28} /><h3>{t(language, 'dataErrorTitle')}</h3><p>{t(language, 'dataErrorBody')}</p><button className="primary-button" onClick={retryCatalog}>{t(language, 'retry')}</button></div>}
              {!picks && browsingRegion && !ambiguous && <SearchDetailsNotice language={language} hidden={hiddenCount} example={hiddenExample}
                empty={!listed.length} expanded={expandedDetails} scoped={!!detailKey} trails={resultCategory === 'hiking' || scope === 'trail'}
                onToggle={() => detailKey ? browseResults({ expandedDetails: expandedDetails ? undefined : true }) : changeDiscoveryMode('all')}/>}
              {picks && !listed.length && loadState === 'ready' && <div className="catalog-notice">
                <p>{t(language, 'noRegionalPicks')}</p>{withinView && <button className="text-button" onClick={() => setWithinView(false)}>
                  {t(language, 'showOutsideView')}</button>}
              </div>}
              {!picks && !ambiguous && !conflict && (!hiddenCount || !browsingRegion) && (loadState === 'ready' || (emptySavedView && loadState === 'partial')) && !listed.length &&
                <EmptyResults language={language} location={browsingRegion ? districtName || locationLabel : undefined}
                  reason={nearbyView ? 'nearby' : collectionEmpty ? 'collection' : view === 'saved' && !savedCount ? 'saved' : withinView && filtered.length ? 'outside' : regionHasNoData ? 'region' : 'search'}
                  onReset={collectionEmpty ? () => setSelectedCollection('') : withinView && filtered.length ? () => setWithinView(false) : clearFilters}>
                  {guide && (city || province) ? <div className="recovery-options">
                    <button type="button" onClick={() => browseResults({ province: '', city: '', district: undefined })}>
                      {zh ? '不限地区，查看这组的 ' + guide.ids.length + ' 处' : 'Show all ' + guide.ids.length + ' places across regions'} <ArrowRight size={14}/>
                    </button>
                  </div> : !!alternatives.length ? <div className="recovery-options">
                    {resultGrade && resultGrade !== 'unrated' && <p>{zh ? '评级仅限已收录的景区名录，部分地区和等级尚未覆盖。' :
                      'The catalog covers only some regions and rating levels.'}</p>}
                    {alternatives.map(({ field, count }) => {
                      const name = field === 'query' ? query : field === 'category' && resultCategory ? t(language, resultCategory) :
                        field === 'grade' && resultGrade && !grade ? resultGrade : field === 'district' && previewCity?.district ?
                          (zh ? previewCity.district : previewCity.districtEn || previewCity.district) : activeFilters.find(item => item.id === field)?.name
                      return <button key={field} onClick={() => relax(field)}>
                        {zh ? '去掉“' + name + '”可看 ' + count.toLocaleString(language) + ' 处' :
                          'Remove “' + name + '” · ' + count.toLocaleString(language) + ' places'} <ArrowRight size={14}/></button>
                    })}
                  </div> : undefined}
                </EmptyResults>}
              {resultPage.primary.slice(leadResult ? 1 : 0).map(renderResult)}
              {picks && (pages > 1 || visiblePlaces.length > picks.length) && <div className="more-picks">
                {pages > 1 && <button className="text-button" onClick={() => selectOutings(resultOutings, (page + 1) % pages)}>
                  {zh ? '换一组' : 'Next picks'} {page + 1}/{pages}</button>}
                {interestPreview && !sample
                  ? <button className="text-button" aria-haspopup="dialog" onClick={() => setPicker({})}>{zh ? '按城市找' : 'By city'}<ChevronDown size={14}/></button>
                  : <button className="text-button" onClick={() => selectOutings('all')}>{allLabel}<ArrowRight size={14}/></button>}
              </div>}
              {!guide && !starter && !picks && listed.length > 0 && <p className="results-progress">{t(language, 'resultsShown', {
                shown: Math.min(listed.length, visibleCount).toLocaleString(), total: listed.length.toLocaleString() })}
                {resultPage.more.length > 0 && (zh ? '，含 ' + resultPage.more.length + ' 条同名记录' :
                  ' · ' + resultPage.more.length + (resultPage.more.length === 1 ? ' grouped record' : ' grouped records'))}</p>}
              {listed.length > visibleCount && <button className="load-more" onClick={() => setVisibleCount((value) => value + 30)}>{t(language, 'morePlaces')}<ChevronDown size={15} /></button>}
              {!guide && !starter && loadState === 'ready' && listed.length > 0 && listed.length <= visibleCount && !picks && <p className="list-end"><Sparkles size={13} />{t(language, 'listEnd')}</p>}
              </>}
            </div>
            <footer className="panel-footer"><span><span className="footer-dot" />{t(language, 'pointsFooter', { count: metadata ? (metadata.totalCount ?? metadata.count).toLocaleString(language === 'zh' ? 'zh-CN' : 'en') : '—' })}</span><button onClick={() => setSourcesOpen(true)}>{t(language, 'sources')}<ArrowRight size={12} /></button></footer>
          </>}
        </aside>
        <PanelEdge hidden={panelHidden} controls="explorer-panel" language={language} onToggle={() => setPanelHidden(hidden => !hidden)}/>
        {active && <MapPanel
          areas={mapPreview?.places ?? mapPlaces} connections={mapConnections} resultsScope={previewScope ?? mapScope}
          onExitPreview={mapPreview ? exitPreview : undefined} onSelect={mapPreview?.comparison ? openPreviewPlace : setPlace}
          showAllDetails={nearbyView ? !!nearbyView.all && !nearbyView.interest : discoveryMode === 'all'}
          favorites={favorites} selected={selected} language={language} mode={mapMode} onModeChange={setMapMode}
          scopeBounds={scopeBounds} focusAreas={focusAreas} focusRegion={focusRegion} focusVersion={focusVersion}
          sheetExpanded={sheetExpanded} withinView={!mapPreview && !selectedSlug && withinView} onSearchView={searchMapView} visibleCount={listed.length}
          onReadyChange={setMapReady} onBoundsChange={handleBounds} onCameraChange={handleCamera} restoreCamera={restoreCamera}
          onLocated={startNearby} locatedPoint={locatedPoint} searchCenter={!mapPreview && !selectedSlug ? searchCenter : undefined}
          onNationwide={() => { setMapPreview(undefined); setNearbyView(undefined); if (selected) setPlace(undefined) }}
          onChooseCity={() => {
            setPlace(undefined)
            openSheet('filters')
            setDesktopFiltersExpanded(true)
            requestAnimationFrame(() => appShellRef.current?.querySelector<HTMLSelectElement>('.region-select select')?.focus())
          }}
          onInteraction={() => {
            pendingInterest.current = undefined
            pendingCollectionFocus.current = null
            pendingScopeFocus.current = null
            pendingNearbyFocus.current = undefined
            collapseSheet()
          }}/>}
        <div className="mobile-search">{locationButton || <Search size={17} />}<form role="search" onSubmit={(event) => { event.preventDefault(); submitSearch(true) }}><SearchInput inputRef={mobileSearchRef} autoComplete="off" spellCheck={false} onKeyDown={focusRecent} aria-label={t(language, view === 'saved' ? 'savedSearch' : 'mobileSearch')} placeholder={t(language, view === 'saved' ? 'savedSearch' : 'mobilePlaceholder')} value={query} enterKeyHint="search" onFocus={() => { setShowRecent(true); setPanelHidden(false); setPlace(undefined); setSheetTab('results'); setSheetExpanded(true) }} onValueChange={text => { editQuery(text); setSheetTab('results'); setSheetExpanded(true) }} /></form>{query ? <button onClick={() => editQuery('')} aria-label={t(language, 'clearSearch')}><X size={17} /></button> : <Compass size={17} />}</div>
      </main>
      {toast && <div className="toast" role="status" onMouseEnter={() => setToastPaused(true)} onMouseLeave={() => setToastPaused(false)} onFocus={() => setToastPaused(true)} onBlur={() => setToastPaused(false)}><Check size={16} aria-hidden="true" /><span>{t(language, toast.key)}</span>{toast.undoSlug && <button type="button" onClick={undoFavorite}>{t(language, 'undoAction')}</button>}</div>}
      {active && picker && <Suspense fallback={<span className="toast" role="status">{t(language, 'loadingInterface')}</span>}>
        <DestinationPicker language={language} current={province || (city && localRegion) ? { region: province || localRegion, city, en: cityName, district } : undefined}
          activity={request?.activity} category={resultCategory || undefined} grade={resultGrade || undefined}
          filtered={!!scope || !!resultQuery || discoveryMode !== 'travel'}
          outings={resultOutings === 'all' ? undefined : resultOutings} query={picker.query}
          onChoose={place => chooseDestination(place, request, !!query && !request)} onClose={() => setPicker(undefined)}/>
      </Suspense>}
      {sourcesOpen && <Suspense fallback={<div className="toast" role="status">{t(language, 'loadingInterface')}</div>}><SourcesDialog metadata={metadata} language={language} onClose={() => setSourcesOpen(false)} /></Suspense>}
    </div>
  )
}
function ArrowUpRightIcon() { return <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M4 12 12 4M4 4h8v8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg> }
