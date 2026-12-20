import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { t, type Language } from '../lib/i18n.ts'
import { widestGap } from '../lib/collection-lines.ts'
import ListLocation from './ListLocation.tsx'
import { distanceKm, locationWithDistrict, placeName, type ScenicArea } from '../lib/scenic.ts'

const batch = 30
const sameOrder = (a: string[], b: string[]) => a === b || (a.length === b.length && a.every((id, i) => id === b[i]))

function PositionForm({ ids, byId, language, move, close }: {
  ids: string[]; byId: Map<string, ScenicArea>; language: Language
  move: (from: number, to: number) => void; close: () => void
}) {
  const [positions, setPositions] = useState(['1', ''])
  const hint = useId()
  const first = useRef<HTMLInputElement>(null)
  useLayoutEffect(() => { first.current?.select() }, [])
  const [from, to] = positions.map(value => /^\d+$/.test(value) ? Number(value) - 1 : -1)
  const valid = from !== to && !!ids[from] && !!ids[to]
  const label = (index: number) => {
    const place = byId.get(ids[index])
    return place ? [placeName(place, language), locationWithDistrict(place, language)].filter(Boolean).join(' · ') : ids[index]
  }
  return <form className="order-form" onSubmit={event => {
    event.preventDefault()
    if (valid) move(from, to)
  }} onKeyDown={event => {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close() }
  }}>
    <div className="order-fields">
      {(['moveFrom', 'moveTo'] as const).map((key, index) =>
        <label key={key}>{t(language, key)}
          <input ref={index === 0 ? first : undefined} inputMode="numeric" autoComplete="off"
            aria-describedby={hint} value={positions[index]} onChange={event => {
              const next = [...positions]
              next[index] = event.target.value.normalize('NFKC')
              setPositions(next)
            }}/>
        </label>)}
      <button type="submit" disabled={!valid}>{t(language, 'moveStop')}</button>
    </div>
    <p id={hint} aria-live="polite">{valid
      ? t(language, from < to ? 'moveAfter' : 'moveBefore', { name: label(from), other: label(to) })
      : t(language, 'moveHint', { count: ids.length })}</p>
  </form>
}

export default function CollectionOrder({ ids, byId, language, visible, onOrder, onToggle }: {
  ids: string[]; byId: Map<string, ScenicArea>; language: Language; visible: boolean
  onOrder: (ids: string[]) => void; onToggle: () => void
}) {
  const dragging = useRef<string | null>(null)
  const [open, setOpen] = useState(false)
  const [range, setRange] = useState([0, batch])
  const start = range[0] < ids.length ? range[0] : 0
  const end = Math.min(ids.length, start === range[0] ? range[1] : batch)
  const [editing, setEditing] = useState<string[]>()
  const [last, setLast] = useState<{ before: string[]; after: string[]; from: number; to: number }>()
  const edit = useRef<HTMLButtonElement>(null)
  const undo = useRef<HTMLButtonElement>(null)
  const movedRow = useRef<HTMLLIElement>(null)
  const pendingFocus = useRef<'edit' | 'undo' | 'up' | 'down' | 'row' | null>(null)
  const current = last && sameOrder(ids, last.after) ? last : undefined
  const formOpen = !!editing && sameOrder(ids, editing)
  useLayoutEffect(() => {
    if (editing && !formOpen) setEditing(undefined)
    if (last && !current) setLast(undefined)
    const focus = pendingFocus.current
    if (focus === 'edit') edit.current?.focus()
    if (focus === 'undo') undo.current?.focus()
    if ((focus === 'up' || focus === 'down' || focus === 'row') && movedRow.current) {
      if (focus !== 'row') {
        const buttons = movedRow.current.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')
        buttons[focus === 'up' ? 0 : buttons.length - 1]?.focus({ preventScroll: true })
      }
      movedRow.current.scrollIntoView({ block: 'nearest' })
    }
    pendingFocus.current = null
  }, [current, editing, formOpen, last])
  useLayoutEffect(() => {
    const row = movedRow.current
    if (!row?.parentElement || !row.contains(document.activeElement)) return
    // Late city data replaces IDs with names and distances above the moved
    // row. Keep the focused control in view until the next user gesture.
    const observer = new ResizeObserver(() => {
      if (row.contains(document.activeElement)) row.scrollIntoView({ block: 'nearest' })
    })
    observer.observe(row.parentElement)
    const events = ['pointerdown', 'wheel', 'touchmove', 'keydown']
    const stop = () => {
      observer.disconnect()
      for (const event of events) document.removeEventListener(event, stop, true)
    }
    for (const event of events) document.addEventListener(event, stop, { capture: true, passive: true })
    return stop
  }, [current, open])
  const keyPrefix = useId()
  const gap = useMemo(() => open ? widestGap(ids, byId) : undefined, [open, ids, byId])
  const format = (km: number) => km < 0.1 ? '<0.1' : km.toLocaleString(language, { maximumFractionDigits: 1 })
  const stopName = (index: number) => {
    const place = byId.get(ids[index])
    return place ? placeName(place, language) : ids[index]
  }
  const reveal = (index: number, jump: boolean) => {
    // A jump across hundreds of stops should not render every intervening row.
    if (jump && (index < start || index >= end)) {
      const first = Math.max(0, index - 1)
      setRange([first, first + batch])
    } else if (index < start || index >= end) setRange([Math.min(start, index), Math.max(end, index + 1)])
  }
  const closeForm = () => {
    pendingFocus.current = 'edit'
    setEditing(undefined)
  }
  const move = (from: number, to: number, mode: 'row' | 'up' | 'down' | 'jump' = 'row') => {
    if (!ids[from] || !ids[to] || from === to) return
    const order = [...ids]
    order.splice(to, 0, ...order.splice(from, 1))
    pendingFocus.current = mode === 'jump' ? 'undo' : mode
    setEditing(undefined)
    setLast({ before: ids, after: order, from, to })
    reveal(to, mode === 'jump')
    onOrder(order)
  }
  return <details className="collection-order" onToggle={e => setOpen(e.currentTarget.open)}>
    <summary>{t(language, 'collectionOrder')}</summary>
    {open && <><p>{t(language, 'directDistance')}</p>
      {gap && <p className="collection-gap" aria-live="polite">{t(language, 'widestGap', {
        from: gap.index, to: gap.index + 1, distance: format(gap.km),
        first: stopName(gap.index - 1), second: stopName(gap.index),
      })}</p>}
      <div className="order-tools">
        <button type="button" ref={edit} aria-expanded={formOpen}
          onClick={() => formOpen ? closeForm() : setEditing(ids)}>{t(language, 'moveNumber')}</button>
        <small>{t(language, 'orderRange', { start: start + 1, end, count: ids.length })}</small>
      </div>
      {formOpen && <PositionForm ids={ids} byId={byId} language={language} move={(from, to) => move(from, to, 'jump')} close={closeForm}/>}
      {current && <div className="saved-undo">
        <p role="status">{t(language, 'movedStop', { name: stopName(current.to), from: current.from + 1, to: current.to + 1 })}</p>
        <button type="button" ref={undo} onClick={() => {
          closeForm()
          reveal(current.from, true)
          setLast(undefined)
          onOrder(current.before)
        }}>{t(language, 'undoAction')}</button>
      </div>}
      {start > 0 && <button className="order-more" type="button"
        onClick={() => setRange([Math.max(0, start - batch), end])}>{t(language, 'earlierStops')}</button>}
      <ol start={start + 1} style={{ paddingInlineStart: Math.max(2, String(end).length + 1) + 'ch' }}>{ids.slice(start, end).map((id, offset) => {
        const i = start + offset
        const place = byId.get(id), previous = byId.get(ids[i - 1])
        const km = place && previous ? distanceKm(previous, place) : Infinity
        const name = stopName(i)
        return <li key={id} ref={current?.to === i ? movedRow : undefined} className={current?.to === i ? 'just-moved' : undefined}
          draggable onDragStart={e => { dragging.current = id; e.dataTransfer.setData('text/plain', id) }}
          onDragEnd={() => { dragging.current = null }} onDragOver={e => e.preventDefault()}
          onDrop={e => { e.preventDefault(); if (dragging.current) move(ids.indexOf(dragging.current), i); dragging.current = null }}>
          <span id={keyPrefix + i}>{name}
            {place && <ListLocation place={place} language={language}/>}
            {Number.isFinite(km) && <small>{t(language, 'straightDistance', { distance: format(km) })}</small>}
          </span>
          {(['moveUp', 'moveDown'] as const).map((key, j) => <button key={key} type="button" aria-describedby={keyPrefix + i} aria-label={t(language, key) + ' · ' + name}
            disabled={j ? i === ids.length - 1 : i === 0} onClick={() => move(i, i + (j ? 1 : -1), j ? 'down' : 'up')}>{j ? '↓' : '↑'}</button>)}
        </li>
      })}</ol>
      <div className="order-tools">
        {end < ids.length && <button type="button" onClick={() => setRange([start, end + batch])}>{t(language, 'laterStops')}</button>}
        <button type="button" aria-pressed={visible} onClick={onToggle}>{t(language, visible ? 'hideLines' : 'showLines')}</button>
      </div>
    </>}
  </details>
}
