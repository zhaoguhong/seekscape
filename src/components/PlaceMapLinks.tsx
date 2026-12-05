import { useState } from 'react'
import { t, type Language } from '../lib/i18n.ts'
import { placeMapLinks } from '../lib/place-maps.ts'
import type { ScenicArea } from '../lib/scenic.ts'

export default function PlaceMapLinks({ area, language }: { area: ScenicArea; language: Language }) {
  const [status, setStatus] = useState<'coordsCopied' | 'copyManually'>()
  const links = placeMapLinks(area, language)
  if (!links.length) return null
  const coordinates = area.latitude + ', ' + area.longitude
  return <details className="place-map-links">
    <summary>{t(language, 'openMap')}</summary>
    <p>{t(language, 'representativePoint')} · WGS 84</p>
    <p><code>{coordinates}</code> <button type="button" className="text-button" onClick={async () => {
      try { await navigator.clipboard.writeText(coordinates); setStatus('coordsCopied') }
      catch { setStatus('copyManually') }
    }}>{t(language, 'copyCoordinates')}</button></p>
    {status && <p role="status">{t(language, status)}</p>}
    <div>{links.map(link => <a key={link.name} href={link.url} target="_blank" rel="noreferrer">{link.name} ↗</a>)}</div>
  </details>
}
