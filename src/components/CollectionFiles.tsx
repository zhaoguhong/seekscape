import { useEffect, useState } from 'react'
import { createPortal, flushSync } from 'react-dom'
import { t, type Language } from '../lib/i18n.ts'
import { exportEntry, serializeCollection, type ExportEntry, type ExportFormat } from '../lib/collection-export.ts'
import { savedPlace, type SavedPlans } from '../lib/saved-plans.ts'
import type { DatasetMetadata, ScenicArea } from '../lib/scenic.ts'

export default function CollectionFiles({ ids, byId, sources, plans, language, title, ready }: {
  ids: string[]; byId: Map<string, ScenicArea>; sources: DatasetMetadata['sources']; plans: SavedPlans
  language: Language; title: string; ready: boolean
}) {
  const [format, setFormat] = useState<ExportFormat>('geojson')
  const [printable, setPrintable] = useState<ExportEntry[]>()
  useEffect(() => {
    const clear = () => setPrintable(undefined)
    window.addEventListener('afterprint', clear)
    return () => window.removeEventListener('afterprint', clear)
  }, [])
  const [failed, setFailed] = useState(false)
  const entries = () => ids.map(id => exportEntry(id, byId.get(id), savedPlace(plans, id)?.note ?? '', sources ?? [], language))
  const exportFile = () => {
    try {
      const body = serializeCollection(format, entries(), title, language)
      const url = URL.createObjectURL(new Blob([body], { type: format === 'geojson' ? 'application/geo+json' : 'application/xml' }))
      const a = document.createElement('a')
      a.download = 'seekscape-' + title.replace(/[^\p{L}\p{N}_-]/gu, '_').slice(0, 80) + '.' + format
      a.href = url
      document.body.appendChild(a)
      try { a.click(); setFailed(false) } finally { a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000) }
    } catch { setFailed(true) }
  }
  if (!ids.length) return null
  return <div className="collection-files">
    <p className="saved-tools-help">{t(language, 'exportScope', { count: ids.length })}</p>
    <label>{t(language, 'mapFile')} <select value={format} onChange={event => setFormat(event.target.value as ExportFormat)}>
      <option value="geojson">GeoJSON</option><option value="gpx">GPX</option><option value="kml">KML</option>
    </select></label>
    <button type="button" disabled={!ready} onClick={exportFile}>{t(language, 'exportList')}</button>
    <button type="button" disabled={!ready} onClick={() => {
      flushSync(() => setPrintable(entries()))
      window.print()
    }}>{t(language, 'printList')}</button>
    {failed && <span role="status">{t(language, 'savedExportError')}</span>}
    {printable && createPortal(<article className="travel-print" lang={language}><h1>{title}</h1>
      <p>Seekscape · {t(language, 'representativePoint')} · WGS 84</p>
      {printable.map(e => <section key={e.id}><h2>{e.name}</h2><p>{e.region} · {e.coordinates ? [...e.coordinates].reverse().join(', ') : t(language, 'coordinatePending')}</p>
        {e.note && <p>{e.note}</p>}{e.source && <p>{e.source}</p>}<small>{e.attribution}</small></section>)}
    </article>, document.body)}
  </div>
}
