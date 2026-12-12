import { useMemo } from 'react'
import { BROWSE_REGIONS, placeRegion, regionName } from '../lib/regions.ts'
import { t, type Language } from '../lib/i18n.ts'
import { placeName, type ScenicArea } from '../lib/scenic.ts'
import { followSiteLink } from '../lib/site-navigation.ts'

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
