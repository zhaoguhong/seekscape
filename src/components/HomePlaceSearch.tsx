import { useDeferredValue, useEffect, useMemo, useState } from 'react'
import { followSiteLink } from '../lib/site-navigation.ts'
import { useCityDirectory, usePlaceCatalog } from '../hooks/useLocalCatalog.ts'
import { lookupShard, matchingCities, type ExactNames, type SearchCard } from '../lib/local-catalog.ts'
import { loadDataset } from '../lib/datasets.ts'
import { getRegion, regionName } from '../lib/regions.ts'
import { matchesSearch, normalizeSearch, sortSearchResults } from '../lib/scenic.ts'
import { t, type Language } from '../lib/i18n.ts'

export default function HomePlaceSearch({ query, region, language, active }: { query: string; region: string; language: Language; active: boolean }) {
  const term = useDeferredValue(query.trim())
  const key = normalizeSearch(term)
  const shard = lookupShard(key)
  const [batch, setBatch] = useState<{shard: number; names?: ExactNames}>()
  useEffect(() => {
    if (!active || !key) return
    const controller = new AbortController()
    const timer = setTimeout(() => {
      void loadDataset<ExactNames>('local/v1/names-' + shard + '.json', controller.signal).then(names => {
        if (!controller.signal.aborted) setBatch({shard, names})
      }).catch(() => { if (!controller.signal.aborted) setBatch({shard}) })
    }, 100)
    return () => { clearTimeout(timer); controller.abort() }
  }, [active, shard, !!key])
  const { directory, failed } = useCityDirectory(active)
  const matches = useMemo(() => directory ? matchingCities(directory, term, region) : [], [directory, term, region])
  const city = matches.length === 1 ? matches[0] : undefined
  const resolved = batch?.shard === shard
  const exact = useMemo(() => {
    if (!resolved || !batch?.names || !Object.hasOwn(batch.names,key)) return []
    const rows = batch.names[key].filter(row => !region || row[3] === region)
    const rank = (row: SearchCard) => Number(normalizeSearch(row[1]) !== key && normalizeSearch(row[2]) !== key) * 2 + Number(row[4] !== city?.city)
    return rows.sort((a,b) => rank(a)-rank(b))
  }, [batch, resolved, key, region, city])
  // A failed exact lookup falls back to the full catalog, even when a city prefix was inferred.
  const cityScope = resolved && !batch?.names ? undefined : city
  const localRegion = !failed ? cityScope?.region || region : ''
  const { areas, loadState, retryCatalog } = usePlaceCatalog(localRegion || '', cityScope?.city ?? '', directory,
    { active, urgent: true, enabled: (!!directory || failed) && (!!localRegion || (resolved && !exact.length)) })
  const results = useMemo(() => {
    const cards = new Map(exact.map(row => [row[0], row]))
    if (cards.size < 5) {
      const local = areas.filter(area => !area.duplicate_of && (!region || getRegion(area.province_zh)?.id === region)
        && (!cityScope || (area.city_zh === cityScope.city && getRegion(area.province_zh)?.id === cityScope.region)) && matchesSearch(area,term))
      for (const p of sortSearchResults(local, term)) {
        if (!cards.has(p.slug)) cards.set(p.slug, [p.slug,p.name_zh,p.name_en,getRegion(p.province_zh)!.id,p.city_zh,p.city_en || p.city_zh])
        if (cards.size >= 5) break
      }
    }
    return [...cards.values()].slice(0,5)
  }, [exact, areas, region, cityScope, term])
  const onlyCity = city && results.every(row => row[3] === city.region && row[4] === city.city)
  const params = new URLSearchParams({ view: 'explore', q: query, lang: language })
  if (region) params.set('region', region)
  const zh = language === 'zh'
  return <section className="home-places">
    <h2>{onlyCity ? (zh ? city.city + '地点' : 'Places in ' + city.en) : zh ? '地点' : 'Places'}</h2>
    {results.map(([slug,nameZh,nameEn,regionId,cityZh,cityEn]) => <a onClick={followSiteLink} key={slug} href={'?' + new URLSearchParams({place:slug,lang:language,region:regionId,...(cityZh ? {city:cityZh} : {})})}>
      <strong>{zh ? nameZh : nameEn || nameZh}</strong><small>{[regionName(getRegion(regionId)!,language),zh ? cityZh : cityEn].filter(Boolean).join(' · ')}</small>
    </a>)}
    {loadState.includes('error') && !results.length ? <button onClick={retryCatalog}>{t(language, 'moreDataError')} · {t(language, 'retry')}</button>
      : ((!resolved || loadState !== 'ready') && !results.length) ? <small role="status">{zh ? '正在检索地点目录…' : 'Searching the catalog…'}</small>
      : !results.length && <small>{zh ? '未找到匹配地点' : 'No matching places'}</small>}
    {matches.slice(0, 4).map(row => <a className="atlas-link" key={row.file} onClick={followSiteLink}
      href={'?' + new URLSearchParams({ view: 'explore', region: row.region, city: row.city, lang: language })}>
      {zh ? '浏览' + row.city + '地点' : 'Explore places in ' + row.en} →
    </a>)}
    <a onClick={followSiteLink} className="atlas-link" href={'?' + params}>{region ? (zh ? '查看本地区全部搜索结果' : 'See all regional results') : (zh ? '在全国搜索「' + query + '」' : 'Search nationwide for “' + query + '”')} →</a>
  </section>
}
