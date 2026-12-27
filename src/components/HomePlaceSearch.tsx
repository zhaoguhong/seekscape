import { useEffect, useMemo, useState } from 'react'
import NeighborhoodChoices from './NeighborhoodChoices.tsx'
import PlaceSuggestion from './PlaceSuggestion.tsx'
import { useNameSuggestions } from '../hooks/useNameSuggestions.ts'
import { followSiteLink, openNeighborhood } from '../lib/site-navigation.ts'
import { useCityDirectory, useExactPlaceSearch, usePlaceCatalog } from '../hooks/useLocalCatalog.ts'
import { matchingCities } from '../lib/local-catalog.ts'
import { DISCOVERY_KEY, readDiscoveryMode, visibleInDiscovery } from '../lib/discovery.ts'
import { groupNearbyNames, rankPlaceSuggestions, regionPrefix } from '../lib/home-search.ts'
import { destinationName, destinationUrl, neighborhoodCenters, type Destination, type SearchRequest } from '../lib/destination-search.ts'
import { activities, matchesActivity } from '../lib/place-activity.ts'
import { categoryResults, regionalOutings } from '../lib/nearby-discovery.ts'
import { getRegion, placeRegion, regionName } from '../lib/regions.ts'
import { getCategories, hasLocationQualifier, matchesGrade, normalizeSearch, type ScenicArea } from '../lib/scenic.ts'
import { t, type Language } from '../lib/i18n.ts'

export { loadCityDirectory } from '../hooks/useLocalCatalog.ts'

export interface SearchPreview { key: string; areas: ScenicArea[]; loading: boolean; cityName?: string }
interface Props {
  intent: SearchRequest; region: string; language: Language; active: boolean
  searchKey: string; exactOnly: boolean; skipNational: boolean
  favorites: Set<string>
  returnPlace?: string
  onPreview: (preview: SearchPreview) => void
  onLeave: (slug: string) => void
}

export default function HomePlaceSearch({ intent, region, language, active, searchKey, exactOnly, skipNational,
  favorites, onPreview, onLeave, returnPlace }: Props) {
  const [expanded, setExpanded] = useState('')
  const { term, destinations, category, grade, outings, activity } = intent
  const specific = destinations.length === 1 ? destinations[0] : undefined
  const ambiguous = destinations.length > 1
  const { cards, resolved, failed: namesFailed } = useExactPlaceSearch(destinations.length ? '' : term, active)
  const { directory, failed: directoryFailed } = useCityDirectory(active && !exactOnly)
  const matches = useMemo<Destination[]>(() => destinations.length ? destinations :
    directory && !exactOnly ? matchingCities(directory, term, region) : [], [destinations, directory, term, region, exactOnly])
  const city = matches.length === 1 ? matches[0] : undefined
  const noExact = resolved && (namesFailed || !cards.some(row => !region || row[3] === region))
  // Wait for the much smaller name shard before requesting every city in a
  // province. A full venue name can be resolved with the preview alone.
  const fuzzyRegion = noExact && !matches.length && !skipNational ? regionPrefix(term) : undefined
  const localRegion = !directoryFailed && !exactOnly ? city?.region || region || fuzzyRegion || '' : ''
  const needsFuzzy = !exactOnly && !skipNational && !localRegion && !ambiguous && noExact && [...normalizeSearch(term)].length > 1
  // Preview prefixes in a single small file. Only an explicit "Search
  // all places" should start the complete nationwide search.
  const suggestions = useNameSuggestions(term, active && needsFuzzy && (!!directory || directoryFailed), category, grade)
  const examples = !term
  const ratedOnly = !!grade && !!directory?.rated
  const sampleKey = examples && !ratedOnly && !localRegion && (activity || category)
  const sample = sampleKey ? directory?.samples?.[sampleKey] : undefined
  const seedOnly = examples && !sample && !ratedOnly && !localRegion
  const { areas, loadState, retryCatalog } = usePlaceCatalog(ratedOnly ? '' : localRegion, ratedOnly ? '' : city?.city ?? '', directory,
    { active, urgent: true, ratedOnly, seedOnly, sample, enabled: (!!directory || directoryFailed) &&
      (!!localRegion || ratedOnly || (examples && !grade)) && !ambiguous })
  const discoveryMode = useMemo(() => {
    try { return readDiscoveryMode(localStorage.getItem(DISCOVERY_KEY)) } catch { return 'travel' }
  }, [active])
  const cityLoading = loadState === 'loading' || (!seedOnly && loadState === 'partial')
  const localPreview = useMemo(() => {
    if ((!specific && !examples) || ambiguous || cityLoading) return
    const matched = areas.filter(area =>
      (!(ratedOnly || examples) || (!area.country_codes?.length && (!localRegion || placeRegion(area)?.id === localRegion) && (!city?.city || area.city_zh === city.city))) &&
      (!specific?.district || area.district_zh === specific.district) &&
      (!activity || matchesActivity(area, activity)) && (!category || getCategories(area).includes(category)) &&
      matchesGrade(area, grade || ''))
    const visible = matched.filter(area => visibleInDiscovery(area, discoveryMode, '', favorites.has(area.slug)))
    // A request for a specific activity may match only mapped features.
    // Label the preview as records, never as a recommended outing.
    const hidden = specific && (category || activity || specific.district) && !outings && !visible.length && loadState === 'ready' ? matched.length : 0
    return { visible, hidden, sample: hidden ? matched.slice(0, 3) : [] }
  }, [specific, examples, ambiguous, cityLoading, areas, ratedOnly, localRegion, city, activity, category, grade, discoveryMode, favorites, outings, loadState])
  const hidden = localPreview?.hidden ?? 0
  const results = useMemo(() => {
    if (ambiguous || (!exactOnly && !directory && !directoryFailed)) return []
    if (suggestions.areas.length) return suggestions.areas
    if (specific || examples) {
      if (!localPreview) return []
      if (localPreview.hidden) return localPreview.sample
      const local = localPreview.visible
      // Leave room for the related themes directly below a general interest.
      const limit = examples && intent.topic ? 3 : 5
      if (discoveryMode === 'travel' && (outings || !(category || grade || activity || specific?.district) || local.length > 12)) {
        const picks = regionalOutings(local, language, !specific?.city, category, !!activity).select(outings)
        if (picks.length || outings) return picks.slice(0, limit)
      }
      const ranked = categoryResults(local, category)
      if (specific && discoveryMode === 'travel' && ranked.length <= 12)
        return groupNearbyNames(ranked, 'results').primary.slice(0, limit)
      return ranked.slice(0, limit)
    }
    const ranked = rankPlaceSuggestions(term, areas, cards, region, city, discoveryMode, favorites, cityLoading, category)
    return intent.around && ranked.length && hasLocationQualifier(ranked[0], term) ? ranked.filter(place => hasLocationQualifier(place, term)) : ranked
  }, [suggestions.areas, intent.topic, intent.around, examples, localPreview, cityLoading, specific, ambiguous, exactOnly, directory, directoryFailed, city, category, outings, activity, cards, term, areas, region, discoveryMode, favorites, language])
  const { primary, more } = useMemo(() => specific || examples || discoveryMode === 'all'
    ? { primary: results, more: [] } : groupNearbyNames(results), [results, specific, examples, discoveryMode])
  const showingMore = expanded === searchKey && more.length > 0
  const visible = useMemo(() => showingMore ? primary.concat(more) : primary, [showingMore, primary, more])
  useEffect(() => {
    if (returnPlace && more.some(row => row.slug === returnPlace)) setExpanded(searchKey)
  }, [returnPlace, more, searchKey])
  const loading = !ambiguous && (!resolved || suggestions.loading || (!exactOnly && !directory && !directoryFailed) ||
    ((!!localRegion || examples) && !!directory && (loadState === 'loading' || (!seedOnly && loadState === 'partial'))))
  const zh = language === 'zh'
  const cityName = specific && destinationName(specific, language)
  useEffect(() => {
    if (active) onPreview({ key: searchKey, areas: visible, loading, cityName })
  }, [active, onPreview, searchKey, visible, loading, cityName])

  const onlyCity = city && results.length > 0 && results.every(area => placeRegion(area)?.id === city.region && area.city_zh === city.city)
  const params = new URLSearchParams({ view: 'explore', q: term, lang: language })
  if (region) params.set('region', region)
  if (category) params.set('type', category)
  const description = activity ? activities[activity].label[language] : grade ? grade + (zh ? ' 景区' : ' scenic areas') :
    category ? t(language, category) : outings ? t(language, outings === 'museum' ? 'museumIntent' : outings) : ''
  const cities = matches.slice(0, 4).map(row => {
    const name = destinationName(row, language)
    const museum = !specific && /博物馆$|museum$/i.test(normalizeSearch(term))
    const kind = !specific && normalizeSearch(term).endsWith('公园') ? 'park' : museum ? 'museum' : undefined
    const label = description || (kind ? t(language, kind) : '')
    return <a className={destinations.length ? 'search-city' : 'atlas-link'} key={row.region + '/' + row.city + '/' + row.district} onClick={followSiteLink}
      data-search-city={destinations.length ? row.district || row.city || row.region : undefined} data-disambiguate={ambiguous || undefined}
      href={destinationUrl(row, language, kind && !category ? { category: kind } : { ...intent, expandedDetails: !!hidden })}>
      {hidden ? (zh ? '查看' + name + '的全部 ' + hidden.toLocaleString(language) + ' 条记录' : 'All ' + hidden.toLocaleString(language) + ' map records in ' + name) :
        zh ? outings ? name + ' · ' + label : '浏览' + name + (label ? '的' + label : '地点') :
        'Explore ' + (label || 'places') + ' in ' + name}
      {matches.length > 1 && ' · ' + regionName(getRegion(row.region)!, language)} →
    </a>
  })
  const centers = intent.around && !loading && !suggestions.approximate ? neighborhoodCenters(term, primary, !!specific) : []
  const cardsToShow = (centers.length > 1 || !!specific && intent.around) ? primary.filter(area => !centers.includes(area)) : primary
  return <section className="home-places" aria-label={zh ? '地点搜索结果' : 'Place search results'}>
    {intent.around && <NeighborhoodChoices term={term} regional={!!specific} centers={centers} language={language} options={intent.around}
      onChoose={center => { onLeave(center.slug); openNeighborhood(center, language, intent.around) }}/>}
    {ambiguous && <h2>{destinations[0].district ? zh ? '你想去哪个区县？' : 'Which district do you mean?' : zh ? '你想去哪个城市？' : 'Which city do you mean?'}</h2>}
    {!!destinations.length && cities}
    {!ambiguous && (centers.length < 2 || cardsToShow.length > 0) && (!examples || results.length > 0) && (!skipNational || results.length > 0) && <h2 aria-live="polite">{examples ? (zh ? '先看这几处' : 'A few ideas') : exactOnly ? (zh ? '同名地点' : 'Matching places') :
      description || (specific ? t(language, 'regionalPicks') :
      onlyCity ? (zh ? city.city + '地点' : 'Places in ' + city.en) : zh ? '地点' : 'Places')}</h2>}
    {hidden > 0 ? <small role="status">{t(language, category === 'hiking' ? 'trailMatches' : 'detailMatches', { count: hidden.toLocaleString(language) })}</small> :
      category === 'hiking' && results.length > 0 && <small>{t(language, 'trailCaution')}</small>}
    {suggestions.approximate && <small role="status">{zh ? '你是不是想找这些地点？' : 'Did you mean one of these?'}</small>}
    {cardsToShow.map(area => <PlaceSuggestion approximate={suggestions.approximate} key={area.slug} area={area} language={language}
      showSource={showingMore} onLeave={onLeave}/>)}
    {more.length > 0 && <button type="button" className="atlas-link nearby-names" data-search-more aria-expanded={showingMore}
      onClick={() => setExpanded(showingMore ? '' : searchKey)}>
      {showingMore ? zh ? '收起同名记录' : 'Hide nearby namesakes' :
        zh ? '附近还有 ' + more.length + ' 条同名记录' : 'More nearby records with the same name (' + more.length + ')'}
    </button>}
    {showingMore && more.map(area => <PlaceSuggestion approximate={suggestions.approximate} showSource key={area.slug}
      area={area} language={language} onLeave={onLeave}/>)}
    {!destinations.length && cities}
    {suggestions.failed ? <small role="status">{zh ? '暂时无法加载建议，可以搜索全部地点。' : 'Suggestions unavailable. Try searching all places.'}</small> :
      loadState.includes('error') && (!!localRegion || examples) ? <button onClick={retryCatalog}>{t(language, 'moreDataError')} · {t(language, 'retry')}</button>
      : !results.length && !ambiguous && !exactOnly && !skipNational && <small role="status">{loading ? (zh ? '正在检索地点目录…' : 'Searching the catalog…') :
        grade ? (zh ? '这里暂未收录符合该等级的景区。' : 'No sites with this rating are listed here.') :
        examples ? (zh ? '选个城市，看看当地有哪些地点。' : 'Choose a city to see local places.') :
        noExact && !localRegion ? (zh ? '暂无名称建议，试试补充城市或搜索全部地点。' : 'No suggestions yet. Add a city or search all places.') :
        (zh ? '未找到匹配地点' : 'No matching places')}</small>}
    {!destinations.length && !examples && <a onClick={followSiteLink} className="atlas-link" href={'?' + params}>{region ? (zh ? '查看本地区全部搜索结果' : 'See all regional results') : (zh ? '在全部地点中搜索' : 'Search all places')} →</a>}
  </section>
}
