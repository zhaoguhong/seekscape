import { useRef, useState } from 'react'
import { t, type Language } from '../lib/i18n.ts'
import { distanceKm, placeName, type ScenicArea } from '../lib/scenic.ts'

export default function CollectionOrder({ ids, byId, language, visible, onOrder, onToggle }: {
  ids: string[]; byId: Map<string, ScenicArea>; language: Language; visible: boolean
  onOrder: (ids: string[]) => void; onToggle: () => void
}) {
  const dragging = useRef<string | null>(null)
  const [open, setOpen] = useState(false)
  const [limit, setLimit] = useState(30)
  const move = (from: number, to: number) => {
    if (from < 0 || to < 0 || to >= ids.length || from === to) return
    const order = [...ids]
    order.splice(to, 0, ...order.splice(from, 1))
    onOrder(order)
  }
  return <details className="collection-order" onToggle={e => setOpen(e.currentTarget.open)}>
    <summary>{t(language, 'collectionOrder')}</summary>
    {open && <><p>{t(language, 'directDistance')}</p>
      <ol>{ids.slice(0, limit).map((id, i) => {
        const place = byId.get(id), previous = byId.get(ids[i - 1])
        const km = place && previous ? distanceKm(previous, place) : Infinity
        const name = place ? placeName(place, language) : id
        return <li key={id} draggable onDragStart={e => { dragging.current = id; e.dataTransfer.setData('text/plain', id) }}
          onDragEnd={() => { dragging.current = null }} onDragOver={e => e.preventDefault()}
          onDrop={e => { e.preventDefault(); if (dragging.current) move(ids.indexOf(dragging.current), i); dragging.current = null }}>
          <span>{name}{Number.isFinite(km) && <small>{km.toLocaleString(language, { maximumFractionDigits: 1 })} km</small>}</span>
          {(['moveUp', 'moveDown'] as const).map((key, j) => <button key={key} type="button" aria-label={t(language, key) + ' · ' + name}
            disabled={j ? i === ids.length - 1 : i === 0} onClick={() => move(i, i + (j ? 1 : -1))}>{j ? '↓' : '↑'}</button>)}
        </li>
      })}</ol>
      {limit < ids.length && <button type="button" onClick={() => setLimit(n => n + 30)}>{t(language, 'morePlaces')}</button>}
      <button type="button" aria-pressed={visible} onClick={onToggle}>{t(language, visible ? 'hideLines' : 'showLines')}</button>
    </>}
  </details>
}
