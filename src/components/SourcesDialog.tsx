import { useEffect, useId, useRef } from 'react'
import { ArrowUpRight, ChevronDown, Database, Download, X } from 'lucide-react'
import type { DatasetMetadata } from '../lib/scenic.ts'
import { t, type Language } from '../lib/i18n.ts'
import './SourcesDialog.css'

interface Props { metadata: DatasetMetadata | null; language: Language; onClose: () => void }
const downloads = [
  ['downloadBase', 'scenic-areas.json'],
  ['downloadExtra', 'open-places.json'],
  ['worldLandmarks', 'world-places.json'],
  ['downloadOsm', 'osm-places.json.gz'],
  ['downloadAdditional', 'additional-places.json.gz'],
  ['downloadRatedOsm', 'rated-osm-places.json.gz'],
  ['downloadVoyage', 'wikivoyage-places.json.gz'],
  ['downloadRatings', 'ratings-catalog.json'],
  ['downloadCoast', 'coast-search-audit.json'],
] as const
const licenses = [['CC BY 4.0', 'LICENSE-CC-BY-4.0.txt'], ['CC BY-SA 4.0', 'LICENSE-CC-BY-SA-4.0.txt'], ['CDLA Permissive 2.0', 'LICENSE-CDLA-Permissive-2.0.txt'], ['Apache 2.0', 'LICENSE-Apache-2.0.txt']] as const

export default function SourcesDialog({ metadata, language, onClose }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const titleRef = useRef<HTMLHeadingElement>(null)
  const id = useId()
  useEffect(() => {
    const dialog = dialogRef.current
    const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null
    dialog?.showModal()
    titleRef.current?.focus({ preventScroll: true })
    return () => {
      dialog?.close()
      if (trigger?.isConnected) trigger.focus({ preventScroll: true })
    }
  }, [])
  const retrievedDate = metadata?.retrievedAt ? new Date(metadata.retrievedAt) : null
  const retrieved = retrievedDate && Number.isFinite(retrievedDate.getTime()) ? new Intl.DateTimeFormat(language === 'en' ? 'en-GB' : 'zh-CN', { timeZone: 'Asia/Shanghai' }).format(retrievedDate) : t(language, 'notProvided')
  const count = metadata?.totalCount ?? (metadata?.count ?? 0) + (metadata?.additionalCount ?? 0)

  return (
    <dialog ref={dialogRef} className="sources-dialog" onCancel={event => { event.preventDefault(); onClose() }} onClick={event => {
      if (event.target === event.currentTarget) {
        const bounds = event.currentTarget.getBoundingClientRect()
        if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) onClose()
      }
    }} aria-labelledby={`${id}-title`} aria-describedby={`${id}-intro`}>
      <div className="dialog-heading">
        <span className="dialog-symbol"><Database size={22} aria-hidden="true" /></span>
        <div className="sources-heading-copy"><span className="eyebrow">{t(language, 'sourcesEyebrow')}</span><h2 ref={titleRef} id={`${id}-title`} tabIndex={-1}>{t(language, 'sourcesTitle')}</h2></div>
        <button className="icon-button" onClick={onClose} aria-label={t(language, 'closeSources')}><X size={20} aria-hidden="true" /></button>
      </div>
      <p id={`${id}-intro`}>{t(language, 'sourcesIntro', { count: count ? count.toLocaleString(language === 'zh' ? 'zh-CN' : 'en-GB') : '—' })}</p>
      <dl className="source-facts">
        <div><dt>{t(language, 'baseSnapshot')}</dt><dd>{metadata?.snapshot ?? t(language, 'notProvided')}</dd></div>
        <div><dt>{t(language, 'osmSnapshot')}</dt><dd>{metadata?.osmSnapshot?.slice(0, 10) ?? t(language, 'notProvided')}</dd></div>
        <div><dt>{t(language, 'fetchedAt')}</dt><dd>{retrieved}</dd></div>
      </dl>
      <p>{t(language, 'sourcesLimit')}</p>
      {!!metadata?.ratingCatalogCount && <p>{t(language, 'ratingCoverage', { matched: metadata.ratingMatchCount ?? 0, total: metadata.ratingCatalogCount })}</p>}
      <section className="sources-section" aria-labelledby={`${id}-providers`}>
        <h3 id={`${id}-providers`}>{t(language, 'sourceProviders')}</h3>
        <div className="source-links">
          {metadata?.sources?.map(source => <a key={source.id} href={source.url} target="_blank" rel="noreferrer">
            <span>{source.id === 'openstreetmap' ? t(language, 'osmDataset') : language === 'en' ? source.name_en || source.name : source.name}
              <small className="source-count">{source.role === 'ratings' ? t(language, 'ratingRecordCount', { count: source.count.toLocaleString() }) : source.count.toLocaleString()}{source.role === 'ratings' && source.matchedCount !== undefined && ` · ${t(language, 'ratingMatchedCount', { count: source.matchedCount.toLocaleString() })}`}{source.snapshot && ` · ${source.snapshot}`} · {source.license}</small>
            </span><ArrowUpRight size={16} aria-hidden="true" />
          </a>)}
          <a href="https://openfreemap.org/" target="_blank" rel="noreferrer"><span>{t(language, 'basemapService')}</span><ArrowUpRight size={16} aria-hidden="true" /></a>
        </div>
      </section>
      <details className="sources-section sources-foldout">
        <summary>{t(language, 'sourceDownloads')}<ChevronDown size={17} aria-hidden="true" /></summary>
        <div className="source-links">{downloads.map(([key, file]) => <a key={file} href={`${import.meta.env.BASE_URL}data/${file}`} download><span>{t(language, key)}</span><Download size={16} aria-hidden="true" /></a>)}</div>
      </details>
      <details className="sources-section sources-foldout">
        <summary>{t(language, 'sourceLicenses')}<ChevronDown size={17} aria-hidden="true" /></summary>
        <p className="license-copy">China 5A Scenic Areas dataset by Lore Routes, <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noreferrer">CC BY-SA 4.0</a>. Coordinates derived from Chinese Wikipedia (CC BY-SA 4.0), Wikidata (CC0) and <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors (ODbL 1.0)</a>.</p>
        <p className="license-copy">{t(language, 'licenseNote')} {metadata?.sources?.filter(source => source.id !== 'lore-routes').map(source => `${language === 'en' ? source.name_en || source.name : source.name} · ${source.license}`).join(' / ')}</p>
        <a className="sources-attribution-link" href={`${import.meta.env.BASE_URL}data/SOURCES-additional.txt`} download>{t(language, 'downloadAttribution')}<Download size={15} aria-hidden="true" /></a>
        <div className="sources-license-links">{licenses.map(([name, file]) => <a key={file} href={`${import.meta.env.BASE_URL}data/${file}`} target="_blank" rel="noreferrer">{name}<ArrowUpRight size={13} aria-hidden="true" /></a>)}</div>
      </details>
    </dialog>
  )
}
