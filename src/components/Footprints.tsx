import { useEffect, useId, useMemo, useState } from 'react'
import { BROWSE_REGIONS, placeRegion, regionName } from '../lib/regions.ts'
import { t, type Language } from '../lib/i18n.ts'
import { placeName, type ScenicArea } from '../lib/scenic.ts'
import { followSiteLink } from '../lib/site-navigation.ts'
import { loadMemberships, visitedThemes } from '../lib/theme-memberships.ts'
import type { ThemeMembership } from '../lib/themes.ts'
import './Footprints.css'

function ThemeProgress({ visits, language }: { visits: readonly string[]; language: Language }) {
  const [themes, setThemes] = useState<ThemeMembership[] | null>()
  const [expanded, setExpanded] = useState(false)
  const id = useId()
  useEffect(() => {
    if (themes !== undefined) return
    let active = true
    void loadMemberships().then(data => { if (active) setThemes(data) }, () => { if (active) setThemes(null) })
    return () => { active = false }
  }, [themes])
  const rows = useMemo(() => themes ? visitedThemes(themes, visits) : [], [themes, visits])
  const zh = language === 'zh'
  if (themes === null) return <button type="button" className="footprint-retry" onClick={() => setThemes(undefined)}>
    {zh ? '重新加载主题足迹' : 'Retry theme progress'}
  </button>
  if (!rows.length) return null
  return <section className="footprint-themes">
    <div className="footprint-themes-heading">
      <h3>{zh ? '按主题回顾' : 'Visits by theme'}</h3>
      {rows.length > 2 && <button type="button" aria-expanded={expanded} aria-controls={id} onClick={() => setExpanded(!expanded)}>
        {expanded ? (zh ? '收起' : 'Show fewer') : (zh ? `查看全部 ${rows.length} 个主题` : `All ${rows.length} themes`)}
      </button>}
    </div>
    <div id={id}>{(expanded ? rows : rows.slice(0, 2)).map(({ theme, count, next }) => {
      const query = new URLSearchParams({ theme: theme.id, lang: language })
      if (next >= 0) query.set('member', theme.members[next])
      return <a key={theme.id} data-visited-theme={theme.id} href={'?' + query} onClick={followSiteLink}>
        <span><strong>{theme.name[language]}</strong>
          <small>{t(language, 'visited')} {count}/{theme.members.length}</small>
        </span>
        <span>{next < 0 ? (zh ? '回顾主题' : 'View theme') : (zh ? `看第 ${next + 1} 处` : `View no. ${next + 1}`)} →</span>
      </a>
    })}</div>
  </section>
}

export default function Footprints({ visits, saved, byId, language, region, onRegion }: {
  visits: readonly string[]; saved: Set<string>; byId: Map<string, ScenicArea>; language: Language
  region?: string; onRegion: (region?: string) => void
}) {
  const counts = useMemo(() => {
    const rows = new Map(BROWSE_REGIONS.map(r => [r.id, { visited: [] as ScenicArea[], saved: 0 }]))
    for (const id of visits) {
      const p = byId.get(id)
      if (p) rows.get(placeRegion(p)?.id ?? '')?.visited.push(p)
    }
    for (const id of saved) {
      const p = byId.get(id), row = p && rows.get(placeRegion(p)?.id ?? '')
      if (row) row.saved++
    }
    return rows
  }, [visits, saved, byId])
  return <details className="footprints" open={region !== undefined} onToggle={event => {
    if (event.currentTarget.open !== (region !== undefined)) onRegion(event.currentTarget.open ? '' : undefined)
  }}><summary>{t(language, 'footprints')} · {visits.length}</summary>
    {region !== undefined && visits.length > 0 && <ThemeProgress visits={visits} language={language}/>}
    <div className="footprint-grid">{BROWSE_REGIONS.map(r => {
      const row = counts.get(r.id)!
      return <button type="button" key={r.id} aria-pressed={r.id === region} onClick={() => onRegion(region === r.id ? '' : r.id)}>
        <strong>{regionName(r, language)}</strong><small>{t(language, 'visitsSaved', { visits: row.visited.length, saved: row.saved })}</small>
      </button>
    })}</div>
    {region && <ul>{counts.get(region)!.visited.map(p => <li key={p.slug}>
      <a onClick={followSiteLink} href={'?' + new URLSearchParams({ place: p.slug, lang: language })}>{placeName(p, language)}</a></li>)}</ul>}
  </details>
}
