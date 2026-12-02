import { updateSavedPreview } from './lib/saved-preview.ts'
import { chooseVisitLanguage, restoreVisitLanguage } from './lib/site-navigation.ts'
import { Fragment, lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, ArrowUpRight, Bookmark, BookOpen, ChevronRight, LocateFixed, SlidersHorizontal, Search } from 'lucide-react'
import { followSiteLink, siteView, rememberView } from './lib/site-navigation.ts'
import PanelEdge from './components/PanelEdge.tsx'
import SiteHeader from './components/SiteHeader.tsx'
import { loadDataset } from './lib/datasets.ts'
import { LANGUAGE_KEY, readLanguage, t, type Language } from './lib/i18n.ts'
import { REGIONS, placeRegion, regionName } from './lib/regions.ts'
import { chooseGuide, FAVORITES_KEY, hasVerifiedPosition, locationName, matchesSearch, searchResultRank, placeName, readFavorites, type ScenicArea } from './lib/scenic.ts'
import { findThemes, isWideTheme, TOPICS, themeRoute, type Theme, type ThemeAtlas } from './lib/themes.ts'
import SheetHandle from './components/SheetHandle.tsx'
import { useVisibleViewport } from './hooks/useVisibleViewport.ts'
import type { SearchPreview } from './components/HomePlaceSearch.tsx'
import type { MapCamera } from './lib/map-layout.ts'
import './themes.css'

const TravelMap = lazy(() => import('./components/TravelMap.tsx'))
const loadHomeSearch = () => import('./components/HomePlaceSearch.tsx')
const HomePlaceSearch = lazy(loadHomeSearch)
function prepareHomeSearch() {
  // Keyboard focus and touch often precede the first committed IME character.
  void loadHomeSearch().then(module => module.loadCityDirectory()).catch(() => { /* Typing retries the same request. */ })
}
const emptyPlaces: ScenicArea[] = []
const noop = () => {}
type Notes = Record<string, Pick<ScenicArea, 'description_zh' | 'description_en' | 'guide_links'>>
type AtlasVisit = {
  query: string; region: string; scope: string; topic: keyof typeof TOPICS | ''; reading: boolean
  filtersOpen: boolean; top: number; directoryTop: number; camera?: MapCamera; focusPlace?: string
}
const copy = {
  zh: { title: '主题地图', all: '全部主题', browse: '自由探索', saved: '想去', region: '全部地区', local: '本地主题', related: '含本地景点的跨地区主题', interest: '全部兴趣', search: '搜主题、城市或景点', world: '世界名胜', national: '全国与跨省', city: '城市主题', regionScope: '省域主题', scope: '全部范围', places: '处', documented: '名录主题', editorial: '寻境选编', fit: '查看整组', reference: '主题参考', further: '地点资料', details: '地点详情', empty: '没有找到相符的主题', reset: '清除筛选', unavailable: '这个主题链接暂不可用', members: '主题地点', count: '个主题', license: '数据来源与许可', intro: '从全国的山岳，到一座城的十处风景。' },
  en: { title: 'Theme maps', all: 'All themes', browse: 'Explore', saved: 'Saved', region: 'All regions', local: 'Local themes', related: 'Across regions, with places here', interest: 'All interests', search: 'Search themes, cities or places', world: 'World landmarks', national: 'Across China', city: 'City themes', regionScope: 'Regional themes', scope: 'All scales', places: ' places', documented: 'Documented group', editorial: 'Seekscape selection', fit: 'Fit theme', reference: 'Theme reference', further: 'Place reference', details: 'Place details', empty: 'No matching themes', reset: 'Clear filters', unavailable: 'This theme link is unavailable', members: 'Places in this theme', count: ' themes', license: 'Sources and licenses', intro: 'Explore a mountain tradition or the named scenes of a single lake.' },
}

export default function ThemeAtlasApp({ active }: { active: boolean }) {
  const [language, setLanguage] = useState<Language>(() => {
    const lang = new URL(location.href).searchParams.get('lang')
    try { return readLanguage(localStorage, lang) } catch { return lang === 'en' ? 'en' : 'zh' }
  })
  const c = copy[language]
  const [atlas, setAtlas] = useState<ThemeAtlas>()
  const [error, setError] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [route, setRoute] = useState(() => themeRoute(new URL(location.href)))
  const [resume] = useState(() => history.state?.atlasReturn as AtlasVisit | undefined)
  const [returnPlace, setReturnPlace] = useState(resume?.focusPlace)
  const [preview, setPreview] = useState<SearchPreview>()
  const lastPlace = useRef<string | undefined>(undefined)
  const restored = useRef(false)
  const camera = useRef<MapCamera | undefined>(resume?.camera)
  const [query, setQuery] = useState(resume?.query ?? '')
  const [region, setRegion] = useState(resume?.region ?? '')
  const [topic, setTopic] = useState<keyof typeof TOPICS | ''>(resume?.topic ?? '')
  const [scope, setScope] = useState(resume?.scope ?? '')
  const [panelHidden, setPanelHidden] = useState(false)
  const [reading, setReading] = useState(resume?.reading ?? false)
  const [filtersOpen, setFiltersOpen] = useState(resume?.filtersOpen ?? false)
  const filterCount = [topic, scope, region].filter(Boolean).length
  const [focusVersion, setFocusVersion] = useState(1)
  const [favorites, setFavorites] = useState(() => { try { return readFavorites(localStorage) } catch { return new Set<string>() } })
  const [storageError, setStorageError] = useState(false)
  const shell = useRef<HTMLDivElement>(null)
  useVisibleViewport(shell)
  const panel = useRef<HTMLDivElement>(null)
  const directoryScroll = useRef(resume?.directoryTop ?? 0)
  const current = atlas?.themes.find(theme => theme.id === route.themeId)
  const results = useMemo(() => atlas ? findThemes(atlas, query, region, scope, topic) : [], [atlas, query, region, scope, topic])
  const searching = !route.themeId && !!query.trim()
  const worldSearch = useMemo(() => {
    if (!atlas || !searching || scope !== 'world') return
    const members = new Set(findThemes(atlas, '', region, 'world', topic).flatMap(theme => theme.members))
    const areas = [...members].map(id => atlas.places[id]).filter(p => (!region || placeRegion(p)?.id === region) && matchesSearch(p, query))
      .sort((a, b) => searchResultRank(a, query) - searchResultRank(b, query))
    return { term: query.trim(), region, areas, loading: false }
  }, [atlas, searching, query, scope, region, topic])
  const currentPreview = worldSearch ?? (preview?.term === query.trim() && preview.region === region ? preview : undefined)
  const showingPlaces = searching && (!!currentPreview?.areas.length || !results.length || !currentPreview || currentPreview.loading)
  const shown = current ?? (showingPlaces ? undefined : results[0])
  const themePlaces = useMemo(() => shown && atlas ? shown.members.map(id => atlas.places[id]) : emptyPlaces, [shown, atlas])
  const places = showingPlaces ? currentPreview?.areas ?? emptyPlaces : themePlaces
  const mapPlaces = useMemo(() => places.filter(hasVerifiedPosition), [places])
  const selected = current ? places.find(place => place.slug === route.member) : undefined
  const snapshot = useRef<AtlasVisit>({ query, region, scope, topic, reading, filtersOpen, top: 0, directoryTop: 0 })
  snapshot.current = { query, region, scope, topic, reading, filtersOpen, top: 0, directoryTop: 0 }
  function saveVisit() {
    if (siteView(new URL(location.href)) !== 'themes') return
    const visit = { ...snapshot.current, top: panel.current?.scrollTop ?? 0, directoryTop: directoryScroll.current,
      camera: camera.current, focusPlace: lastPlace.current }
    history.replaceState({ ...history.state, atlasReturn: visit }, '')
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
  }, [active, query, region, scope, topic, reading, filtersOpen, route])
  useEffect(() => {
    if (!active || !returnPlace || !currentPreview) return
    const link = panel.current?.querySelector<HTMLAnchorElement>(`[data-search-place="${CSS.escape(returnPlace)}"]`)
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
      const lang = restoreVisitLanguage(url)
      if (lang === 'zh' || lang === 'en') setLanguage(lang)
      const visit = history.state?.atlasReturn as AtlasVisit | undefined
      if (visit) {
        setQuery(visit.query); setRegion(visit.region); setScope(visit.scope); setTopic(visit.topic)
        setReading(visit.reading); setFiltersOpen(visit.filtersOpen); setReturnPlace(visit.focusPlace)
        directoryScroll.current = visit.directoryTop
      }
      const next = themeRoute(url)
      if (next.themeId !== route.themeId || next.member !== route.member) {
        setPanelHidden(false)
        setRoute(next)
        setFocusVersion(n => n + 1)
      }
    }
    const storage = (event: StorageEvent) => {
      if (event.key === FAVORITES_KEY || event.key === null) setFavorites(readFavorites(localStorage))
      if (event.key === LANGUAGE_KEY) setLanguage(event.newValue === 'en' ? 'en' : 'zh')
    }
    window.addEventListener('popstate', pop)
    window.addEventListener('storage', storage)
    return () => { window.removeEventListener('popstate', pop); window.removeEventListener('storage', storage) }
  }, [route])
  useEffect(() => {
    if (active) {
      try { setFavorites(readFavorites(localStorage)) } catch { /* Keep in-memory favorites. */ }
    }
  }, [active])
  useEffect(() => {
    if (!active) return
    document.documentElement.lang = language === 'zh' ? 'zh-CN' : 'en'
    document.title = [current?.name[language], c.title, 'Seekscape'].filter(Boolean).join(' · ')
  }, [current, c.title, language, active])
  useEffect(() => { panel.current?.scrollTo({ top: route.themeId ? 0 : directoryScroll.current }) }, [route.themeId])
  useEffect(() => {
    if (resume && !restored.current && currentNotes && selected && panel.current) {
      restored.current = true
      panel.current.scrollTop = resume.top
      return
    }
    if (selected) panel.current?.querySelector(`[data-member="${CSS.escape(selected.slug)}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [selected, panelHidden, currentNotes])

  function navigate(themeId = '', member = '') {
    setPanelHidden(false)
    if (themeId === route.themeId && member === route.member) return
    if (!route.themeId && themeId) directoryScroll.current = panel.current?.scrollTop ?? 0
    const url = new URL(location.href)
    for (const [key, value] of [['theme', themeId], ['member', member]]) {
      if (value) url.searchParams.set(key, value)
      else url.searchParams.delete(key)
    }
    saveVisit()
    lastPlace.current = undefined
    history.pushState(null, '', url)
    rememberView()
    setRoute({ themeId, member })
    if (themeId !== route.themeId) setFocusVersion(n => n + 1)
  }
  function switchLanguage() {
    const next = language === 'zh' ? 'en' : 'zh'
    chooseVisitLanguage(next)
    setLanguage(next)
    const url = new URL(location.href)
    url.searchParams.set('lang', next)
    history.replaceState(history.state, '', url)
    try { localStorage.setItem(LANGUAGE_KEY, next) } catch { /* Use the URL preference for this visit. */ }
  }
  function savePlace(id: string) {
    const next = new Set(favorites)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setFavorites(next)
    try { localStorage.setItem(FAVORITES_KEY, JSON.stringify([...next])); setStorageError(false); updateSavedPreview(id, next.has(id) ? atlas?.places[id] : undefined) } catch { setStorageError(true) }
  }
  function scopeName(theme: Theme) {
    if (theme.scope === 'world') return c.world
    if (theme.scope === 'national') return c.national
    const first = atlas!.places[theme.members[0]]
    const label = theme.scope === 'city' && (language === 'zh' ? first.city_zh : first.city_en)
    return label || first[language === 'zh' ? 'province_zh' : 'province_en']
  }

  return <div ref={shell} className="app-shell atlas-shell" data-language={language}>
    <SiteHeader view="themes" language={language} toggleLanguage={switchLanguage}/>
    <main className="atlas-layout" data-panel-hidden={panelHidden} data-reading={reading}>
      <aside id="theme-panel" className="atlas-panel" aria-label={c.title}>
        <SheetHandle controls="atlas-content" size={panelHidden ? 'peek' : reading ? 'full' : 'default'} language={language}
          onChange={size => { setPanelHidden(size === 'peek'); setReading(size === 'full') }} />
        <div id="atlas-content" className="atlas-scroll" ref={panel} onKeyDown={event => {
          if (!['ArrowDown', 'ArrowUp'].includes(event.key) || !(event.target instanceof HTMLAnchorElement) || !event.target.hasAttribute('data-search-place')) return
          const links = [...event.currentTarget.querySelectorAll<HTMLAnchorElement>('[data-search-place]')]
          const index = links.indexOf(event.target) + (event.key === 'ArrowDown' ? 1 : -1)
          event.preventDefault()
          if (index < 0) panel.current?.querySelector<HTMLInputElement>('input[type=search]')?.focus()
          else links[Math.min(index, links.length - 1)]?.focus()
        }}>
          {current ? <>
            <button className="atlas-back" onClick={() => navigate()}><ArrowLeft size={16}/>{c.all}</button>
            <div className="atlas-meta">{scopeName(current)} · {current.kind === 'documented' ? c.documented : c.editorial}</div>
            <h1>{current.name[language]}</h1>
            <p className="atlas-description">{current.description[language]}</p>
            {current.source && <a className="atlas-link" href={current.source} target="_blank" rel="noreferrer"><BookOpen size={14}/>{c.reference}<ArrowUpRight size={13}/></a>}
            <div className="atlas-list-heading"><h2>{c.members}</h2><span>{places.length}{c.places}</span></div>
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
          </> : <>
            <h1 className="sr-only">{c.title}</h1>
            <div className="atlas-filter"><div className="atlas-query-row"><label className="atlas-search"><Search size={17}/><input type="search" onFocus={scope === 'world' ? undefined : prepareHomeSearch} placeholder={c.search} aria-label={c.search} value={query} onChange={e => { lastPlace.current = undefined; setQuery(e.target.value) }} onKeyDown={event => {
                if (!query.trim() || event.nativeEvent.isComposing || !['ArrowDown', 'Enter'].includes(event.key)) return
                event.preventDefault()
                const next = panel.current?.querySelector<HTMLElement>('[data-search-place]') ??
                  (!currentPreview?.loading && currentPreview && panel.current?.querySelector<HTMLElement>('[data-theme]'))
                if (next) { if (event.key === 'Enter') next.click(); else next.focus() }
              }}/></label>
              <button className="atlas-filter-toggle" aria-controls="atlas-filter-options" aria-expanded={filtersOpen} onClick={() => setFiltersOpen(!filtersOpen)}>
                <SlidersHorizontal size={15}/>{language === 'zh' ? '筛选' : 'Filters'}{filterCount > 0 && <b>{filterCount}</b>}
              </button></div>
              <div id="atlas-filter-options" hidden={!filtersOpen} className="atlas-options"><select className="atlas-interest" aria-label={c.interest} value={topic} onChange={e => setTopic(e.target.value as keyof typeof TOPICS | '')}><option value="">{c.interest}</option>
                {Object.entries(TOPICS).map(([id, label]) => <option key={id} value={id}>{label[language]}</option>)}</select>
              <div><select aria-label={c.scope} value={scope} onChange={e => setScope(e.target.value)}><option value="">{c.scope}</option><option value="world">{c.world}</option><option value="national">{c.national}</option><option value="region">{c.regionScope}</option><option value="city">{c.city}</option></select>
              <select aria-label={c.region} value={region} onChange={e => setRegion(e.target.value)}><option value="">{c.region}</option>{REGIONS.map(r => <option key={r.id} value={r.id}>{regionName(r, language)}</option>)}</select></div></div>
            </div>
            {!query && !filterCount && !filtersOpen && <div className="atlas-shortcuts" aria-label={c.interest}>
              <button onClick={() => setScope('world')}>{c.world}</button>
              {(['hiking', 'garden', 'museum'] as const).map(id => <button key={id} onClick={() => setTopic(id)}>{TOPICS[id][language]}</button>)}
            </div>}
            {filterCount > 0 && <div className="atlas-active"><span>{[topic && TOPICS[topic][language], region && regionName(REGIONS.find(r => r.id === region)!, language), scope && (scope === 'world' ? c.world : scope === 'national' ? c.national : scope === 'city' ? c.city : c.regionScope)].filter(Boolean).join(' · ')}</span><button onClick={() => { setRegion(''); setTopic(''); setScope('') }}>{c.reset}</button></div>}
            {worldSearch && worldSearch.areas.length > 0 && <section className="home-places" aria-label={c.world}>
              <h2>{c.world}</h2>{worldSearch.areas.map(area => <a key={area.slug} data-search-place={area.slug}
                href={'?' + new URLSearchParams({ place: area.slug, lang: language })}
                onClick={event => { lastPlace.current = area.slug; followSiteLink(event) }}>
                <strong>{placeName(area, language)}</strong><small>{locationName(area, language)}</small>
              </a>)}
            </section>}
            {query.trim() && scope !== 'world' && <Suspense fallback={<small>{t(language, 'loadingPlaces')}</small>}>
              <HomePlaceSearch active={active} query={query} region={region} language={language} favorites={favorites} onPreview={setPreview} onLeave={slug => { lastPlace.current = slug }}/>
            </Suspense>}
            {atlas && route.themeId && !current && <p role="status">{c.unavailable}</p>}
            {atlas && <div className="atlas-list-heading"><h2>{searching ? (language === 'zh' ? '相关主题' : 'Related themes') : region ? regionName(REGIONS.find(r => r.id === region)!, language) : c.all}</h2><span>{results.length}{c.count}</span></div>}
            <div className="atlas-directory">{results.map((theme, i) => <Fragment key={theme.id}>
              {region && (!i || (isWideTheme(theme) && !isWideTheme(results[i - 1]))) && <h3 className="atlas-group-title">{isWideTheme(theme) ? c.related : c.local}</h3>}
              <button data-theme={theme.id} aria-current={shown?.id === theme.id ? 'true' : undefined} onClick={() => navigate(theme.id)}>
              <span className="atlas-card-body"><strong>{theme.name[language]}</strong>
                <span>{scopeName(theme)} · {theme.members.slice(0, 2).map(id => placeName(atlas!.places[id], language)).join(' · ')}</span></span>
              <span className="atlas-card-count">{theme.members.length}{c.places}<ChevronRight size={15}/></span>
            </button></Fragment>)}</div>
            {atlas && results.length === 0 && <div className="atlas-empty"><p>{c.empty}</p><button onClick={() => { setRegion(''); setScope(''); setTopic(''); setQuery('') }}>{c.reset}</button></div>}
          </>}
          {!atlas && <div className="atlas-empty" role="status">{t(language, error ? 'dataErrorTitle' : 'loadingPlaces')}{error && <button onClick={() => setAttempt(n => n + 1)}>{t(language, 'retry')}</button>}</div>}
        </div>
        <footer className="atlas-footer"><a href={`${import.meta.env.BASE_URL}data/SOURCES-themes.txt`} target="_blank" rel="noreferrer">{c.license}<ArrowUpRight size={12}/></a></footer>
      </aside>
      <div className="atlas-map">
        <PanelEdge hidden={panelHidden} controls="theme-panel" language={language} onToggle={() => setPanelHidden(hidden => !hidden)}/>
        <Suspense fallback={<div role="status" className="atlas-loading">{t(language, 'mapLoading')}</div>}>
          {atlas && <TravelMap themeMap areas={mapPlaces} selected={selected} favorites={favorites} language={language} mode="names" onModeChange={noop} showAllDetails={false}
            focusAreas={mapPlaces} focusVersion={focusVersion} focusRegion={null} onSelect={slug => {
              if (showingPlaces) panel.current?.querySelector<HTMLAnchorElement>(`[data-search-place="${CSS.escape(slug)}"]`)?.click()
              else if (shown?.members.includes(slug)) navigate(shown.id, slug)
            }}
            onCameraChange={value => { camera.current = value }} restoreCamera={resume?.camera} autoLocate={false} onLocated={noop} onNationwide={noop} onReady={noop} onBoundsChange={noop} onInteraction={noop} sheetExpanded={false} resultsScope={shown?.name[language] ?? (language === 'zh' ? '地点搜索结果' : 'Place search results')}/>}
        </Suspense>
        {atlas && !mapPlaces.length && <div className="atlas-no-points" role="status">{places.length ? t(language, 'coordinatePending') : searching
          ? !currentPreview || currentPreview.loading ? t(language, 'loadingPlaces') : (language === 'zh' ? '没有可在地图上显示的匹配地点' : 'No matching places to show on the map')
          : c.empty}</div>}
        {mapPlaces.length > 0 && <button className="atlas-fit" onClick={() => setFocusVersion(n => n + 1)}><LocateFixed size={15}/>{showingPlaces ? (language === 'zh' ? '查看结果' : 'Fit results') : c.fit}</button>}
      </div>
    </main>
  </div>
}
