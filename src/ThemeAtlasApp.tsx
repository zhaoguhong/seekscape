import { readAtlasVisit, type AtlasVisit } from './lib/atlas-visit.ts'
import { updateSavedPreview } from './lib/saved-preview.ts'
import SearchInput from './components/SearchInput.tsx'
import RecentPlaces, { useRememberPlace } from './components/RecentPlaces.tsx'
import LocationSearch from './components/LocationSearch.tsx'
import { subscribeNavigation, openNearbyView } from './lib/site-navigation.ts'
import { currentFavorites, useFavorites, persistFavorites, useLanguage, toggleLanguage } from './lib/visit-preferences.ts'
import { Fragment, lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentProps } from 'react'
import { ArrowLeft, ArrowRight, ArrowUpRight, Bookmark, BookOpen, ChevronDown, ChevronRight, Globe2, ListPlus, Shuffle, LocateFixed, SlidersHorizontal, Search } from 'lucide-react'
import { followSiteLink, siteView, rememberView } from './lib/site-navigation.ts'
import MapPanel from './components/MapPanel.tsx'
import PanelEdge from './components/PanelEdge.tsx'
import PlaceSuggestion from './components/PlaceSuggestion.tsx'
import SiteHeader from './components/SiteHeader.tsx'
import { loadDataset } from './lib/datasets.ts'
import { t } from './lib/i18n.ts'
import { REGIONS, placeRegion, regionName } from './lib/regions.ts'
import { chooseGuide, hasVerifiedPosition, locationName, normalizeSearch, placeName, type ScenicArea } from './lib/scenic.ts'
import { isWideTheme, TOPICS, themeRoute, type Theme, type ThemeAtlas } from './lib/themes.ts'
import SheetHandle from './components/SheetHandle.tsx'
import { useVisibleViewport } from './hooks/useVisibleViewport.ts'
import ThemeResult from './components/ThemeResult.tsx'
import { DestinationPicker, RelatedReading, ToolUnavailable } from './components/OptionalTools.tsx'
import { useAtlasSearch } from './hooks/useAtlasSearch.ts'
import { activities } from './lib/place-activity.ts'
import { destinationUrl } from './lib/destination-search.ts'
import type { MapCamera } from './lib/map-layout.ts'
import './themes.css'

const ThemePlanner = lazy(() => import('./components/ThemePlanner.tsx').catch(() => ({ default: ToolUnavailable })))
const ThemeQuestions = lazy(() => import('./components/ThemePlanner.tsx').then(m => ({ default: m.ThemeQuestions }))
  .catch(() => ({ default: ToolUnavailable })))
const loadHomeSearch = () => import('./components/HomePlaceSearch.tsx')
type SearchProps = ComponentProps<typeof import('./components/HomePlaceSearch.tsx').default>
function SearchUnavailable({ onPreview, searchKey, language, intent, region }: SearchProps) {
  useEffect(() => { onPreview({ key: searchKey, areas: [], loading: false }) }, [onPreview, searchKey])
  const { term, category } = intent
  const params = new URLSearchParams({ view: 'explore', q: term, lang: language })
  if (region) params.set('region', region)
  if (category) params.set('type', category)
  if (intent.grade) params.set('grade', intent.grade)
  return <div className="home-places">
    <small role="status">{language === 'zh' ? '暂时无法加载地点建议。' : 'Place suggestions could not load.'}</small>
    <a className="atlas-link" onClick={followSiteLink} href={'?' + params}>
      {language === 'zh' ? '在自由探索中搜索' : 'Search in Explore'} →
    </a>
  </div>
}
const HomePlaceSearch = lazy(() => loadHomeSearch().catch(() => ({ default: SearchUnavailable })))
function prepareHomeSearch() {
  // Keyboard focus and touch often precede the first committed IME character.
  void loadHomeSearch().then(module => module.loadCityDirectory()).catch(() => { /* Typing retries the same request. */ })
}
const emptyPlaces: ScenicArea[] = []
const starterThemes = ['five-peaks', 'west-lake-ten', 'water-towns', 'beijing-axis', 'suzhou-gardens', 'hk-lights', 'grottoes', 'terraces']
const queryExamples = {
  zh: ['杭州公园', '杭州西湖附近', '苏州看水景'],
  en: ['Hangzhou parks', 'Near the Bund', '5A'],
}
const resultTargets = '[data-recent-place],[data-search-here],[data-search-example],[data-search-around],[data-search-interest],[data-search-region],[data-search-city],[data-search-place],[data-search-more],[data-theme],[data-theme-member]'
type Notes = Record<string, Pick<ScenicArea, 'description_zh' | 'description_en' | 'guide_links'>>
const copy = {
  zh: { title: '主题地图', all: '全部主题', region: '全部地区', local: '本地主题', related: '含本地景点的跨地区主题', interest: '全部兴趣', search: '搜主题、城市或景点', world: '世界名胜', national: '全国与跨省', city: '城市主题', regionScope: '省域主题', scope: '全部范围', places: '处', documented: '名录主题', editorial: '寻境选编', fit: '查看整组', reference: '主题参考', further: '地点资料', details: '地点详情', empty: '没有找到相符的主题', reset: '清除筛选', unavailable: '这个主题链接暂不可用', members: '主题地点', license: '数据来源与许可' },
  en: { title: 'Theme maps', all: 'All themes', region: 'All regions', local: 'Local themes', related: 'Across regions, with places here', interest: 'All interests', search: 'Search themes, cities or places', world: 'World landmarks', national: 'Across China', city: 'City themes', regionScope: 'Regional themes', scope: 'All scales', places: ' places', documented: 'Documented group', editorial: 'Seekscape selection', fit: 'Fit theme', reference: 'Theme reference', further: 'Place reference', details: 'Place details', empty: 'No matching themes', reset: 'Clear filters', unavailable: 'This theme link is unavailable', members: 'Places in this theme', license: 'Sources and licenses' },
}

export default function ThemeAtlasApp({ active }: { active: boolean }) {
  const language = useLanguage()
  const c = copy[language]
  const [atlas, setAtlas] = useState<ThemeAtlas>()
  const [error, setError] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [route, setRoute] = useState(() => themeRoute(new URL(location.href)))
  const [resume] = useState(() => readAtlasVisit(history.state))
  const [restoreCamera, setRestoreCamera] = useState(resume?.camera)
  const [returnPlace, setReturnPlace] = useState(resume?.focusPlace)
  const lastPlace = useRef<string | undefined>(undefined)
  const restored = useRef(false)
  const camera = useRef<MapCamera | undefined>(resume?.camera)
  const [query, setQuery] = useState(resume?.query ?? '')
  const [sampling, setSampling] = useState(false)
  const hasQuery = useMemo(() => !!normalizeSearch(query), [query])
  const searchInput = useRef<HTMLInputElement>(null)
  const previousTheme = useRef('')
  const directoryMember = useRef('')
  const directoryPick = useRef<'question' | 'matches' | undefined>(undefined)
  const pendingKey = useRef<string | undefined>(undefined)
  const [region, setRegion] = useState(resume?.region ?? '')
  const [topic, setTopic] = useState<keyof typeof TOPICS | ''>(resume?.topic ?? '')
  const [scope, setScope] = useState(resume?.scope ?? '')
  const [choosingCity, setChoosingCity] = useState(false)
  const [expandedDirectory, setExpandedDirectory] = useState(!!resume?.expandedDirectory)
  const [questions, setQuestions] = useState(false)
  const [draft, setDraft] = useState<{ theme: string; ids: string[] }>()
  const plannerTop = useRef(0)
  const plannerButton = useRef<HTMLButtonElement>(null)
  const [panelHidden, setPanelHidden] = useState(false)
  const [reading, setReading] = useState(resume?.reading ?? false)
  const [filtersOpen, setFiltersOpen] = useState(resume?.filtersOpen ?? false)
  const filterCount = [topic, scope, region].filter(Boolean).length
  const [focusVersion, setFocusVersion] = useState(1)
  const favorites = useFavorites()
  const [storageError, setStorageError] = useState(false)
  const shell = useRef<HTMLDivElement>(null)
  useVisibleViewport(shell)
  const panel = useRef<HTMLDivElement>(null)
  const directoryScroll = useRef(resume?.directoryTop ?? 0)
  const current = atlas?.themes.find(theme => theme.id === route.themeId)
  const searching = !route.themeId && hasQuery
  const { intent, category, showExamples, searchKey, skipNational, exactOnly, hits, results, showingPlaces, currentPreview, inThemes, destination, setPreview, text } =
    useAtlasSearch(atlas, query, region, scope, topic, active && searching)
  const pendingPreview = searching && !!intent.term && !intent.here && !exactOnly && (!currentPreview || currentPreview.loading)
  // An exact place can push a note down or move it to the promoted slot.
  // Expose its links only once they have their final position.
  const pendingMatches = pendingPreview && !!hits[0]?.members.length
  const promoted = searching && (exactOnly || (!showingPlaces && !!hits[0]?.members.length)) ? hits[0] : undefined
  const intro = !searching && !filterCount && !expandedDirectory
  const showInterest = scope !== 'world' && !intent.term && !!(category || intent.grade || intent.outings || intent.activity)
  const interestName = intent.activity ? activities[intent.activity].label[language] : category ? t(language, category) : intent.grade ? intent.grade + (language === 'zh' ? ' 景区' : ' scenic areas') :
    intent.outings ? t(language, intent.outings === 'museum' ? 'museumIntent' : intent.outings) : ''
  const related = intro ? starterThemes.flatMap(id => hits.filter(hit => hit.theme.id === id)) : pendingMatches ? [] : promoted ? hits.slice(1) : hits
  const keyboardTargets = intent.here ? '[data-search-here]' : intent.around && (!currentPreview || currentPreview.loading) ? '[data-search-around]' :
    promoted || !intent.term || (currentPreview && !currentPreview.loading)
    ? resultTargets : '[data-search-city],[data-search-place]'
  // The first Enter can precede the directory, especially after pasting a
  // city name. Replay it only while the original search still owns focus.
  useEffect(() => {
    if (!pendingKey.current || !searching || !active || document.activeElement !== searchInput.current) return
    const link = panel.current?.querySelector<HTMLElement>(keyboardTargets)
    if (!link) return
    const action = pendingKey.current
    pendingKey.current = undefined
    if (action === 'Enter' && !link.dataset.disambiguate) link.click()
    else link.focus()
  }, [active, searching, keyboardTargets, currentPreview, hits])
  const discovery = useMemo(() => {
    const eligible = new Set(atlas?.discoveryMembers)
    const members = new Map<string, string>()
    for (const theme of results) for (const slug of theme.members) {
      if (eligible.has(slug) && (!region || placeRegion(atlas!.places[slug])?.id === region)) members.set(slug, theme.id)
    }
    return [...members]
  }, [atlas, results, region])
  const shown = current ?? (showingPlaces ? undefined : results[0])
  const themePlaces = useMemo(() => shown && atlas ? shown.members.map(id => atlas.places[id]) : emptyPlaces, [shown, atlas])
  const places = showingPlaces ? currentPreview?.areas ?? emptyPlaces : themePlaces
  const matchedPlaces = useMemo(() => {
    const first = hits[0]
    return searching && !showingPlaces && first?.members.length && atlas
      ? first.members.map(id => atlas.places[id]) : emptyPlaces
  }, [searching, showingPlaces, hits, atlas])
  const planning = !!current && draft?.theme === current.id
  const picked = useMemo(() => planning && draft ? places.filter(place => draft.ids.includes(place.slug)) : emptyPlaces,
    [planning, draft, places])
  const mapPlaces = useMemo(() => (picked.length ? picked : matchedPlaces.length ? matchedPlaces : places).filter(hasVerifiedPosition),
    [picked, matchedPlaces, places])
  const selected = current && !planning ? places.find(place => place.slug === route.member) : undefined
  useRememberPlace(active ? selected : undefined)
  const snapshot = useRef<AtlasVisit>({ query, region, scope, topic, reading, expandedDirectory, filtersOpen, top: 0, directoryTop: 0 })
  snapshot.current = { query, region, scope, topic, reading, expandedDirectory, filtersOpen, top: 0, directoryTop: 0 }
  function saveVisit() {
    if (siteView(new URL(location.href)) !== 'themes') return
    const visit = { ...snapshot.current, top: panel.current?.scrollTop ?? 0, directoryTop: directoryScroll.current,
      camera: camera.current, focusPlace: lastPlace.current }
    history.replaceState({ seekscape: { version: 2, view: 'themes', snapshot: visit } }, '')
  }
  useEffect(() => {
    if (!active) return
    saveVisit()
    window.addEventListener('seekscape:before-navigation', saveVisit)
    window.addEventListener('pagehide', saveVisit)
    return () => {
      window.removeEventListener('seekscape:before-navigation', saveVisit)
      window.removeEventListener('pagehide', saveVisit)
    }
  }, [active, query, region, scope, topic, reading, expandedDirectory, filtersOpen, route])
  useEffect(() => {
    if (!active || !returnPlace || !currentPreview) return
    const link = panel.current?.querySelector<HTMLElement>(`[data-search-place="${CSS.escape(returnPlace)}"],[data-search-around="${CSS.escape(returnPlace)}"]`)
    if (link) { link.focus(); setReturnPlace(undefined) }
  }, [active, returnPlace, currentPreview])

  useEffect(() => {
    const controller = new AbortController()
    setError(false)
    async function load() {
      const data = await loadDataset<ThemeAtlas>('theme-directory.json', controller.signal)
      if (!data.themes?.length || !data.places) throw Error('Invalid theme catalog')
      if (!controller.signal.aborted) setAtlas(data)
    }
    void load().catch(() => { if (!controller.signal.aborted) setError(true) })
    return () => controller.abort()
  }, [attempt])
  const [notes, setNotes] = useState<Record<string, Notes>>({})
  const [notesError, setNotesError] = useState('')
  const [notesAttempt, setNotesAttempt] = useState(0)
  const currentNotes = current && notes[current.id]
  useEffect(() => {
    if (!current || currentNotes) return
    const controller = new AbortController()
    setNotesError('')
    void loadDataset<Notes>('theme-notes/' + current.id + '.json', controller.signal).then(data => {
      if (!current.members.every(id => data[id]?.description_zh && data[id]?.description_en)) throw Error('Incomplete theme notes')
      if (!controller.signal.aborted) setNotes(previous => ({ ...previous, [current.id]: data }))
    }).catch(() => { if (!controller.signal.aborted) setNotesError(current.id) })
    return () => controller.abort()
  }, [current, currentNotes, notesAttempt])
  useEffect(() => {
    const pop = () => {
      const url = new URL(location.href)
      if (siteView(url) !== 'themes') return
      const visit = readAtlasVisit(history.state)
      setRestoreCamera(visit?.camera)
      if (visit) {
        setQuery(visit.query); setRegion(visit.region); setScope(visit.scope); setTopic(visit.topic)
        setExpandedDirectory(!!visit.expandedDirectory); setReading(visit.reading); setFiltersOpen(visit.filtersOpen); setReturnPlace(visit.focusPlace)
        directoryScroll.current = visit.directoryTop
      }
      const next = themeRoute(url)
      if (next.themeId !== route.themeId || next.member !== route.member) {
        setDraft(undefined)
        setPanelHidden(false)
        setRoute(next)
        setFocusVersion(n => n + 1)
      }
    }
    return subscribeNavigation(pop)
  }, [route])
  useEffect(() => {
    if (!active) return
    document.title = [current?.name[language], c.title, language === 'zh' ? '寻境 Seekscape' : 'Seekscape'].filter(Boolean).join(' · ')
    document.querySelector('meta[name="description"]')?.setAttribute('content', current?.description[language] ?? t(language, 'siteDescription'))
  }, [current, c.title, language, active])
  // Restore the directory only once its links exist. A keyboard visitor should
  // resume on the theme they opened, even after using the browser Back button.
  const directoryRestored = useRef(false)
  useLayoutEffect(() => {
    if (!atlas || !active || !panel.current) return
    if (route.themeId) {
      if (previousTheme.current !== route.themeId) panel.current.scrollTop = 0
      previousTheme.current = route.themeId
      return
    }
    if (previousTheme.current) {
      // An exact venue can move a matching theme below the place list. Wait
      // for its final position and never take focus back from a new search.
      if (pendingPreview) return
      const id = CSS.escape(previousTheme.current)
      const selector = '[data-theme="' + id + '"]'
      const link = (directoryPick.current && panel.current.querySelector<HTMLElement>(
        (directoryPick.current === 'question' ? '[data-question="' : '[data-theme-pick="') + id + '"]')) ||
        (directoryMember.current && panel.current.querySelector<HTMLElement>(
        selector + ' + .atlas-more-matches [data-theme-member="' + CSS.escape(directoryMember.current) + '"]')) ||
        panel.current.querySelector<HTMLElement>(selector)
      directoryMember.current = ''
      directoryPick.current = undefined
      previousTheme.current = ''
      if (panel.current.contains(document.activeElement)) return
      link?.focus({ preventScroll: true })
    } else if (directoryRestored.current) {
      return
    }
    directoryRestored.current = true
    panel.current.scrollTop = directoryScroll.current
  }, [atlas, active, route.themeId, pendingPreview])
  useEffect(() => {
    if (!active || current) return
    function focusSearch(event: KeyboardEvent) {
      if (event.key !== '/' || event.isComposing || event.metaKey || event.ctrlKey || event.altKey ||
        (event.target instanceof Element && event.target.closest('input,textarea,select,[contenteditable],dialog'))) return
      event.preventDefault()
      setPanelHidden(false)
      requestAnimationFrame(() => searchInput.current?.focus())
    }
    window.addEventListener('keydown', focusSearch)
    return () => window.removeEventListener('keydown', focusSearch)
  }, [active, current])
  useEffect(() => {
    if (resume && !restored.current && currentNotes && selected && panel.current) {
      restored.current = true
      panel.current.scrollTop = resume.top
      return
    }
    if (selected) panel.current?.querySelector(`[data-member="${CSS.escape(selected.slug)}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [selected, panelHidden, currentNotes])

  function changeQuery(value: string) {
    pendingKey.current = undefined
    lastPlace.current = undefined
    setQuery(value)
  }
  function leaveSamples(next: EventTarget | null) {
    if (!(next instanceof HTMLElement && (next === searchInput.current || next.hasAttribute('data-search-example') || next.closest('.recent-places')))) setSampling(false)
  }
  function navigate(themeId = '', member = '') {
    setPanelHidden(false)
    if (themeId === route.themeId && member === route.member) return
    setDraft(undefined)
    if (!route.themeId && themeId) {
      directoryScroll.current = panel.current?.scrollTop ?? 0
      directoryMember.current = member
    }
    const url = new URL(location.href)
    for (const [key, value] of [['theme', themeId], ['member', member]]) {
      if (value) url.searchParams.set(key, value)
      else url.searchParams.delete(key)
    }
    saveVisit()
    setRestoreCamera(undefined)
    lastPlace.current = undefined
    history.pushState(null, '', url)
    rememberView()
    setRoute({ themeId, member })
    if (themeId !== route.themeId) setFocusVersion(n => n + 1)
  }
  function openPlanner(theme: Theme, ids?: string[]) {
    const direct = current === theme
    plannerTop.current = direct ? panel.current?.scrollTop ?? 0 : 0
    if (!direct) {
      directoryPick.current = ids ? 'matches' : 'question'
      navigate(theme.id)
    }
    setDraft({ theme: theme.id, ids: ids ?? (direct && selected ? [selected.slug] : theme.members) })
    if (panel.current) panel.current.scrollTop = 0
    setFocusVersion(version => version + 1)
  }
  function closePlanner() {
    setDraft(undefined)
    requestAnimationFrame(() => {
      if (panel.current) panel.current.scrollTop = plannerTop.current
      plannerButton.current?.focus({ preventScroll: true })
    })
  }
  function savePlace(id: string) {
    const next = new Set(currentFavorites())
    if (next.has(id)) next.delete(id)
    else next.add(id)
    const saved = persistFavorites(next)
    setStorageError(!saved)
    if (saved) updateSavedPreview(id, next.has(id) ? atlas?.places[id] : undefined)
  }
  function scopeName(theme: Theme) {
    if (theme.scope === 'world') return c.world
    if (theme.scope === 'national') return c.national
    const first = atlas!.places[theme.members[0]]
    const label = theme.scope === 'city' && (language === 'zh' ? first.city_zh : first.city_en)
    return label || first[language === 'zh' ? 'province_zh' : 'province_en']
  }

  return <div ref={shell} className="app-shell atlas-shell" data-language={language}>
    <SiteHeader view="themes" language={language} toggleLanguage={toggleLanguage}/>
    <main className="atlas-layout" data-panel-hidden={panelHidden} data-reading={reading} data-searching={searching} data-sampling={!route.themeId && sampling && !hasQuery && !filterCount && !filtersOpen}>
      <aside id="theme-panel" className="atlas-panel" aria-label={c.title}>
        <SheetHandle controls="atlas-content" size={panelHidden ? 'peek' : reading ? 'full' : 'default'} language={language}
          onChange={size => { setPanelHidden(size === 'peek'); setReading(size === 'full') }} />
        <div id="atlas-content" className="atlas-scroll" ref={panel} onKeyDown={event => {
          if (!['ArrowDown', 'ArrowUp'].includes(event.key) || !(event.target instanceof HTMLElement) || !event.target.matches(resultTargets)) return
          const links = [...event.currentTarget.querySelectorAll<HTMLElement>(resultTargets)]
          const index = links.indexOf(event.target) + (event.key === 'ArrowDown' ? 1 : -1)
          event.preventDefault()
          if (index < 0) panel.current?.querySelector<HTMLInputElement>('input[type=search]')?.focus()
          else links[Math.min(index, links.length - 1)]?.focus()
        }}>
          {current && planning ? <Suspense fallback={<p role="status">{t(language, 'loadingInterface')}</p>}>
            <ThemePlanner theme={current} language={language} active={active} places={places} selected={picked}
              notes={currentNotes} failed={notesError === current.id} retry={() => setNotesAttempt(n => n + 1)}
              onChange={ids => setDraft({ theme: current.id, ids })} onClose={closePlanner}/>
          </Suspense> : current ? <>
            <button className="atlas-back" onClick={() => navigate()}><ArrowLeft size={16}/>{c.all}</button>
            <div className="atlas-meta">{scopeName(current)} · {current.kind === 'documented' ? c.documented : c.editorial}</div>
            <h1>{current.name[language]}</h1>
            <p className="atlas-description">{current.description[language]}</p>
            {current.source && <a className="atlas-link" href={current.source} target="_blank" rel="noreferrer"><BookOpen size={14}/>{c.reference}<ArrowUpRight size={13}/></a>}
            <div className="atlas-list-heading"><h2>{c.members}<span>{places.length}{c.places}</span></h2>
              <button ref={plannerButton} className="atlas-link planner-open" onClick={() => openPlanner(current)}>
                <ListPlus size={16}/>{language === 'zh' ? '挑选地点' : 'Pick places'}
              </button>
            </div>
            <div className="atlas-members">{places.map((place, index) => {
              const active = place.slug === selected?.slug
              const note = currentNotes?.[place.slug]
              const guide = active && note && chooseGuide({ ...place, ...note }, language)
              return <article className={active ? 'is-selected' : ''} key={place.slug} data-member={place.slug}>
                <button className="atlas-row" onClick={() => navigate(current.id, active ? '' : place.slug)} aria-expanded={active}>
                  <span className="atlas-index">{index + 1}</span><span><strong>{placeName(place, language)}</strong><small>{locationName(place, language)}</small></span><ChevronRight size={17}/>
                </button>
                {active && <div className="atlas-member-body">{note ? <p>{note[language === 'zh' ? 'description_zh' : 'description_en']}</p>
                  : notesError === current.id ? <div role="status">{t(language, 'dataErrorTitle')} <button onClick={() => setNotesAttempt(n => n + 1)}>{t(language, 'retry')}</button></div>
                  : <span role="status">{t(language, 'loadingInterface')}</span>}
                  <div className="atlas-member-actions">
                    <button onClick={() => savePlace(place.slug)} aria-pressed={favorites.has(place.slug)}><Bookmark size={14} fill={favorites.has(place.slug) ? 'currentColor' : 'none'}/>{t(language, favorites.has(place.slug) ? 'alreadySaved' : 'addSaved')}</button>
                    {guide && <a href={guide.url} hrefLang={guide.language} target="_blank" rel="noreferrer">{c.further}{guide.isFallback && ` · ${guide.language.toUpperCase()}`}<ArrowUpRight size={13}/></a>}
                    <a onClick={followSiteLink} href={`?place=${encodeURIComponent(place.slug)}&fromTheme=${current.id}&fromMember=${encodeURIComponent(place.slug)}&lang=${language}`}>{c.details}<ArrowRight size={13}/></a>
                  </div>{storageError && <small role="status">{t(language, 'storageToast')}</small>}
                </div>}
              </article>
            })}</div>
            <Suspense fallback={null}><RelatedReading themeId={current.id} language={language}/></Suspense>
          </> : <>
            <h1 className="sr-only">{c.title}</h1>
            <div className="atlas-filter"><div className="atlas-query-row"><div className="atlas-search">
              {scope === 'world' ? <Search size={17}/> : <button type="button" className="destination-trigger" aria-haspopup="dialog"
                aria-label={language === 'zh' ? '选城市或地区' : 'City or region'} onClick={() => setChoosingCity(true)}>
                {language === 'zh' ? '选城市' : 'City'}<ChevronDown size={14} aria-hidden="true"/></button>}
              <SearchInput inputRef={searchInput} aria-keyshortcuts="/" autoComplete="off" spellCheck={false} enterKeyHint="search"
              onFocus={() => { if (scope !== 'world') prepareHomeSearch(); setSampling(true) }} placeholder={language === 'en' ? 'City, place or theme' : '搜地点、城市、主题'} aria-label={c.search} value={query} onBlur={e => { pendingKey.current = undefined; leaveSamples(e.relatedTarget) }}
              onValueChange={changeQuery} onKeyDown={event => {
                pendingKey.current = undefined
                if (!hasQuery && event.key === 'Escape') setSampling(false)
                if (!hasQuery && event.key === 'ArrowDown' && sampling) {
                  const sample = panel.current?.querySelector<HTMLElement>('[data-recent-place],[data-search-example]')
                  if (sample) { event.preventDefault(); sample.focus() }
                }
                if (!hasQuery || !['ArrowDown', 'Enter'].includes(event.key)) return
                event.preventDefault()
                const next = panel.current?.querySelector<HTMLElement>(keyboardTargets)
                if (next) { if (event.key === 'Enter' && !next.dataset.disambiguate) next.click(); else next.focus() }
                else if (!atlas || !currentPreview || currentPreview.loading) pendingKey.current = event.key
              }}/></div>
              <button className="atlas-filter-toggle" aria-controls="atlas-filter-options" aria-expanded={filtersOpen} onClick={() => setFiltersOpen(!filtersOpen)}>
                <SlidersHorizontal size={15}/><span>{language === 'zh' ? '筛选' : 'Filters'}</span>{filterCount > 0 && <b>{filterCount}</b>}
              </button></div>
              <div id="atlas-filter-options" hidden={!filtersOpen} className="atlas-options"><select className="atlas-interest" aria-label={c.interest} value={topic} onChange={e => setTopic(e.target.value as keyof typeof TOPICS | '')}><option value="">{c.interest}</option>
                {Object.entries(TOPICS).map(([id, label]) => <option key={id} value={id}>{label[language]}</option>)}</select>
              <div><select aria-label={c.scope} value={scope} onChange={e => setScope(e.target.value)}><option value="">{c.scope}</option><option value="world">{c.world}</option><option value="national">{c.national}</option><option value="region">{c.regionScope}</option><option value="city">{c.city}</option></select>
              <select aria-label={c.region} value={region} onChange={e => setRegion(e.target.value)}><option value="">{c.region}</option>{REGIONS.map(r => <option key={r.id} value={r.id}>{regionName(r, language)}</option>)}</select></div></div>
            </div>
            {!hasQuery && !filterCount && !filtersOpen && (sampling ?
              <div onBlur={e => leaveSamples(e.relatedTarget)}>
                {active && <RecentPlaces language={language} focusSearch={() => searchInput.current?.focus()}/>}
                <div className="atlas-shortcuts query-examples" role="group" aria-label={language === 'zh' ? '搜索示例' : 'Example searches'}>
                <span>{language === 'zh' ? '试试' : 'Try'}</span>
                {queryExamples[language].map(value => <button type="button" key={value} data-search-example={value}
                  onMouseDown={e => e.preventDefault()} onClick={e => {
                    changeQuery(value)
                    if (e.detail === 0) searchInput.current?.focus({ preventScroll: true })
                    else searchInput.current?.blur()
                  }}>{value}</button>)}
                </div>
              </div> : <div className="atlas-shortcuts" role="group" aria-label={c.interest}>
              <button onClick={() => setScope('world')} aria-label={c.world}>
                <Globe2 size={14} aria-hidden="true"/>{language === 'en' ? 'World' : c.world}
              </button>
              {(['hiking', 'garden', 'museum'] as const).map(id => <button key={id} onClick={() => setTopic(id)} aria-label={TOPICS[id][language]}>
                {language === 'en' && id === 'hiking' ? 'Hiking' : TOPICS[id][language]}
              </button>)}
            </div>)}
            {filterCount > 0 && <div className="atlas-active"><span>{[topic && TOPICS[topic][language], region && regionName(REGIONS.find(r => r.id === region)!, language), scope && (scope === 'world' ? c.world : scope === 'national' ? c.national : scope === 'city' ? c.city : c.regionScope)].filter(Boolean).join(' · ')}</span><button onClick={() => { setRegion(''); setTopic(''); setScope('') }}>{c.reset}</button></div>}
            {region && !hasQuery && !showInterest && <a className="atlas-link" onClick={followSiteLink}
              href={'?' + new URLSearchParams({ view: 'explore', region, lang: language, ...(category ? { type: category } : {}) })}>
              {language === 'zh' ? '浏览当地旅行地点' : 'Explore local destinations'}<ArrowRight size={14}/></a>}
            {atlas && promoted && <div className="atlas-directory atlas-promoted">
              <ThemeResult hit={promoted} scope={scopeName(promoted.theme)} shown atlas={atlas} language={language} text={text} navigate={navigate} onPick={openPlanner}/>
            </div>}
            {inThemes && (destination || inThemes.areas.length > 0) && <section className="home-places" aria-label={c.members}>
              {destination && <a data-search-region={destination.id} className="search-city" onClick={followSiteLink}
                href={'?' + new URLSearchParams({ view: 'explore', region: destination.id, lang: language, ...(category ? { type: category } : {}) })}>
                {language === 'zh' ? '浏览' + destination.name_zh + (category ? '的' + t(language, category) : '地点') :
                  'Explore ' + (category ? t(language, category) : 'places') + ' in ' + destination.name_en} →
              </a>}
              {destination && inThemes.sameName && <a data-search-city={inThemes.sameName.city_zh} className="atlas-link" onClick={followSiteLink}
                href={'?' + new URLSearchParams({ view: 'explore', region: destination.id, city: inThemes.sameName.city_zh, lang: language,
                  ...(category ? { type: category } : {}) })}>
                {language === 'zh' ? '只看' + inThemes.sameName.city_zh : (inThemes.sameName.city_en || destination.name_en) + ' City only'} →
              </a>}
              {inThemes.areas.length > 0 && <h2 aria-live="polite">{scope === 'world' ? c.world : c.members}</h2>}
              {inThemes.areas.map(area => <PlaceSuggestion key={area.slug} area={area} language={language}
                onLeave={slug => { lastPlace.current = slug }}/>)}
            </section>}
            {active && searching && intent.here && <LocationSearch key={query} language={language} options={intent.here}
              onLocated={point => openNearbyView(point, language)} onChooseCity={() => setChoosingCity(true)}/>}
            {searching && !!intent.term && !intent.here && !inThemes && (atlas || error) && <Suspense fallback={promoted ? null : <small>{t(language, 'loadingPlaces')}</small>}>
              <HomePlaceSearch active={active} returnPlace={returnPlace} intent={intent} searchKey={searchKey} exactOnly={exactOnly} skipNational={skipNational}
                region={region} language={language} favorites={favorites} onPreview={setPreview} onLeave={slug => { lastPlace.current = slug }}/>
            </Suspense>}
            {showInterest && <div className="interest-actions">
              <button type="button" data-search-interest aria-haspopup="dialog" onClick={() => setChoosingCity(true)}>
                {language === 'zh' ? intent.outings ? '选城市' + interestName : '选城市' : 'Choose a city'} <ChevronDown size={14}/>
              </button>
              {!intent.outings && <a className="atlas-link interest-results" onClick={followSiteLink}
                href={destinationUrl({ region, city: '' }, language, intent)}>
                {language === 'zh' ? '浏览全部' : 'Browse all '}{interestName} <ArrowRight size={14}/>
              </a>}
            </div>}
            {showExamples && <Suspense fallback={<small>{t(language, 'loadingPlaces')}</small>}>
              <HomePlaceSearch active={active} intent={intent} searchKey={searchKey} exactOnly={false} skipNational={false}
                region={region} language={language} favorites={favorites} onPreview={setPreview} onLeave={slug => { lastPlace.current = slug }}/>
            </Suspense>}
            {atlas && route.themeId && !current && <p role="status">{c.unavailable}</p>}
            {pendingMatches && <small role="status">{t(language, 'searchingPlaces')}</small>}
            {atlas && related.length > 0 && <div className="atlas-list-heading">
              <h2>{intro ? (language === 'zh' ? '精选主题' : 'Featured') : searching ? (language === 'zh' ? '相关主题' : 'Related themes') : region ? regionName(REGIONS.find(r => r.id === region)!, language) : c.all}
                <span>{related.length}</span>
              </h2>
              {!searching && !filterCount && <button className="atlas-link question-toggle" aria-expanded={questions}
                aria-controls={questions ? 'theme-questions' : undefined} onClick={() => setQuestions(!questions)}>
                {language === 'zh' ? '按问题挑选' : 'Trip ideas'}
              </button>}
              {!searching && discovery.length > 0 && <button type="button" className="atlas-link" aria-label={t(language, 'randomPlace')} onClick={() => {
                const [slug, theme] = discovery[Math.floor(Math.random() * discovery.length)]
                navigate(theme, slug)
              }}><Shuffle size={15} aria-hidden="true"/>{language === 'zh' ? t(language, 'randomPlace') : 'Random'}</button>}
            </div>}
            {atlas && questions && !searching && !filterCount && <Suspense fallback={<p role="status">{t(language, 'loadingInterface')}</p>}>
              <ThemeQuestions themes={results} language={language} onPick={openPlanner}/>
            </Suspense>}
            {atlas && related.length > 0 && <div className="atlas-directory">{related.map((hit, i) => <Fragment key={hit.theme.id}>
              {region && !searching && (!i || (isWideTheme(hit.theme) && !isWideTheme(related[i - 1].theme))) && <h3 className="atlas-group-title">{isWideTheme(hit.theme) ? c.related : c.local}</h3>}
              <ThemeResult hit={hit} scope={scopeName(hit.theme)} shown={shown === hit.theme} atlas={atlas} language={language} text={text} navigate={navigate} onPick={openPlanner}/>
            </Fragment>)}</div>}
            {atlas && !searching && !filterCount && hits.length > starterThemes.length && <button type="button" className="atlas-directory-toggle"
              onClick={() => {
                setExpandedDirectory(!expandedDirectory)
                if (panel.current) panel.current.scrollTop = 0
                requestAnimationFrame(() => panel.current?.querySelector<HTMLElement>('[data-theme]')?.focus({ preventScroll: true }))
              }}>{expandedDirectory ? (language === 'zh' ? '收起，回到精选主题' : 'Back to featured themes') :
                language === 'zh' ? '查看全部 ' + hits.length + ' 个主题' : 'Browse all ' + hits.length + ' themes'} <ArrowRight size={15}/></button>}
            {atlas && !showInterest && !results.length && (!searching || !intent.term || (inThemes && !inThemes.areas.length)) && <div className="atlas-empty"><p>{searching ? (language === 'zh' ? '没有找到相符的地点或主题' : 'No matching places or themes') : c.empty}</p><button onClick={() => {
              if (searching) { setQuery(''); searchInput.current?.focus() }
              else { setRegion(''); setScope(''); setTopic('') }
            }}>{searching ? t(language, 'clearSearch') : c.reset}</button></div>}
          </>}
          {!atlas && <div className="atlas-empty" role="status">{t(language, error ? 'dataErrorTitle' : 'loadingPlaces')}{error && <button onClick={() => setAttempt(n => n + 1)}>{t(language, 'retry')}</button>}</div>}
        </div>
        <footer className="atlas-footer"><a href={`${import.meta.env.BASE_URL}data/SOURCES-themes.txt`} target="_blank" rel="noreferrer">{c.license}<ArrowUpRight size={12}/></a></footer>
      </aside>
      <div className="atlas-map">
        <PanelEdge hidden={panelHidden} controls="theme-panel" language={language} onToggle={() => setPanelHidden(hidden => !hidden)}/>
        {active && atlas && <MapPanel themeMap areas={mapPlaces} selected={selected} favorites={favorites} language={language} mode="names" showAllDetails={false}
          focusAreas={mapPlaces} focusVersion={focusVersion} focusRegion={null} onSelect={slug => {
            if (planning && current) {
              setPanelHidden(false)
              if (!picked.length) setDraft({ theme: current.id, ids: [slug] })
              requestAnimationFrame(() => {
                const input = panel.current?.querySelector<HTMLInputElement>('[data-choice="' + CSS.escape(slug) + '"] input')
                input?.focus({ preventScroll: true })
                input?.scrollIntoView({ block: 'center' })
              })
            } else if (showingPlaces) panel.current?.querySelector<HTMLElement>(`[data-search-place="${CSS.escape(slug)}"],[data-search-around="${CSS.escape(slug)}"]`)?.click()
            else if (shown?.members.includes(slug)) navigate(shown.id, slug)
          }}
          onCameraChange={value => { camera.current = value }} restoreCamera={restoreCamera} sheetExpanded={false} resultsScope={intent.here && searching ? t(language, 'findNearby') : picked.length ? (language === 'zh' ? '已选地点' : 'Selected places') : destination ? regionName(destination, language) : shown?.name[language] ?? currentPreview?.cityName ?? (language === 'zh' ? '地点搜索结果' : 'Place search results')}/>}
        {atlas && !mapPlaces.length && !intent.here && <div className="atlas-no-points" role="status">{places.length ? t(language, 'coordinatePending') : searching
          ? intent.destinations.length > 1 ? (intent.destinations[0].district
              ? language === 'zh' ? '选定区县后查看当地地点' : 'Choose a district to see its places'
              : language === 'zh' ? '选定城市后查看当地地点' : 'Choose a city to see its places') :
            !currentPreview && !intent.term && !showExamples ? (language === 'zh' ? '选择城市或地区查看地点' : 'Choose a city or region to see places') :
            !currentPreview || currentPreview.loading ? t(language, 'loadingPlaces') : (language === 'zh' ? '没有可在地图上显示的匹配地点' : 'No matching places to show on the map')
          : c.empty}</div>}
        {mapPlaces.length > 0 && <button className="atlas-fit" onClick={() => setFocusVersion(n => n + 1)}><LocateFixed size={15}/>{picked.length ? (language === 'zh' ? '查看已选' : 'Fit picks') : showingPlaces || matchedPlaces.length ? (language === 'zh' ? '查看结果' : 'Fit results') : c.fit}</button>}
      </div>
    </main>
    {active && choosingCity && <Suspense fallback={<span className="toast" role="status">{t(language, 'loadingInterface')}</span>}>
      <DestinationPicker language={language} category={category} grade={intent.grade} outings={intent.outings} activity={intent.activity}
        initialRegion={region} onClose={() => setChoosingCity(false)}/>
    </Suspense>}
  </div>
}
