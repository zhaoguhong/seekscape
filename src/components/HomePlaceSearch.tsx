import { useEffect, useMemo, useState } from 'react'
import { followsInPlace, followSiteLink } from '../lib/site-navigation.ts'
import { useCityDirectory, useExactPlaceSearch, usePlaceCatalog } from '../hooks/useLocalCatalog.ts'
import { matchingCities } from '../lib/local-catalog.ts'
import { DISCOVERY_KEY, readDiscoveryMode } from '../lib/discovery.ts'
import { rankPlaceSuggestions } from '../lib/home-search.ts'
import { getRegion, regionName } from '../lib/regions.ts'
import { locationName, placeName, hasVerifiedPosition, type ScenicArea } from '../lib/scenic.ts'
import { t, type Language } from '../lib/i18n.ts'

export interface SearchPreview { term: string; region: string; areas: ScenicArea[]; loading: boolean }
interface Props {
  query: string; region: string; language: Language; active: boolean
  favorites: Set<string>
  onPreview: (preview: SearchPreview) => void
  onLeave: (slug: string) => void
}

export default function HomePlaceSearch({ query, region, language, active, favorites, onPreview, onLeave }: Props) {
  const term = query.trim()
  const { cards, resolved, failed: namesFailed } = useExactPlaceSearch(term, active)
  const { directory, failed: directoryFailed } = useCityDirectory(active)
  const matches = useMemo(() => directory ? matchingCities(directory, term, region) : [], [directory, term, region])
  const city = matches.length === 1 ? matches[0] : undefined
  const localRegion = !directoryFailed ? city?.region || region : ''
  const noExact = resolved && (namesFailed || !cards.some(row => !region || row[3] === region))
  const needsFuzzy = !localRegion && noExact && [...term].length > 1
  const [settled, setSettled] = useState('')
  useEffect(() => {
    if (!active || !needsFuzzy) return
    const timer = setTimeout(() => setSettled(term), 500)
    return () => clearTimeout(timer)
  }, [active, needsFuzzy, term])
  const national = needsFuzzy && settled === term
  const { areas, loadState, retryCatalog } = usePlaceCatalog(localRegion || '', city?.city ?? '', directory,
    { active, urgent: true, enabled: (!!directory || directoryFailed) && (!!localRegion || national) })
  const discoveryMode = useMemo(() => {
    try { return readDiscoveryMode(localStorage.getItem(DISCOVERY_KEY)) } catch { return 'travel' }
  }, [active])
  const results = useMemo(() => {
    // Wait for city resolution before offering an identically named place elsewhere.
    if (!directory && !directoryFailed) return []
    const waitingForCity = city && loadState !== 'ready'
    const exact = waitingForCity ? cards.filter(row => row[3] === city.region && row[4] === city.city) : cards
    return rankPlaceSuggestions(term, areas, exact, region, city, discoveryMode, favorites)
  }, [directory, directoryFailed, city, loadState, cards, term, areas, region, discoveryMode, favorites])
  const loading = !resolved || (needsFuzzy && !national) || (!directory && !directoryFailed) || ((!!localRegion || national) && !['ready', 'error', 'partial-error'].includes(loadState))
  useEffect(() => { if (active) onPreview({ term, region, areas: results, loading }) }, [active, onPreview, term, region, results, loading])
  const onlyCity = city && results.length > 0 && results.every(area => getRegion(area.province_zh)?.id === city.region && area.city_zh === city.city)
  const params = new URLSearchParams({ view: 'explore', q: term, lang: language })
  if (region) params.set('region', region)
  const zh = language === 'zh'
  return <section className="home-places" aria-label={zh ? '地点搜索结果' : 'Place search results'}>
    <h2>{onlyCity ? (zh ? city.city + '地点' : 'Places in ' + city.en) : zh ? '地点' : 'Places'}</h2>
    {results.map(area => <a data-search-place={area.slug} onClick={event => { if (followsInPlace(event)) onLeave(area.slug); followSiteLink(event) }} key={area.slug}
      href={'?' + new URLSearchParams({ place: area.slug, lang: language, region: getRegion(area.province_zh)!.id, ...(area.city_zh ? {city: area.city_zh} : {}) })}>
      <strong>{placeName(area, language)}</strong><small>{locationName(area, language)}{!hasVerifiedPosition(area) && ' · ' + t(language, 'coordinatePending')}</small>
    </a>)}
    {loadState.includes('error') && (!!localRegion || national) ? <button onClick={retryCatalog}>{t(language, 'moreDataError')} · {t(language, 'retry')}</button>
      : !results.length && <small role="status">{loading ? (zh ? '正在检索地点目录…' : 'Searching the catalog…') : noExact && !localRegion && !needsFuzzy ? (zh ? '可继续输入，或查看全国搜索结果' : 'Keep typing or search nationwide') : (zh ? '未找到匹配地点' : 'No matching places')}</small>}
    {matches.slice(0, 4).map(row => <a className="atlas-link" key={row.file} onClick={followSiteLink}
      href={'?' + new URLSearchParams({ view: 'explore', region: row.region, city: row.city, lang: language })}>
      {zh ? '浏览' + row.city + '地点' : 'Explore places in ' + row.en}{matches.length > 1 && ' · ' + regionName(getRegion(row.region)!, language)} →
    </a>)}
    <a onClick={followSiteLink} className="atlas-link" href={'?' + params}>{region ? (zh ? '查看本地区全部搜索结果' : 'See all regional results') : (zh ? '在全国搜索「' + term + '」' : 'Search nationwide for “' + term + '”')} →</a>
  </section>
}
