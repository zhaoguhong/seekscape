import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { t, type Language } from '../lib/i18n.ts'
import { orderDistances } from '../lib/collection-lines.ts'
import { changeOrder, movedOrder, sameOrder, type OrderAction, type OrderHistory } from '../lib/order-history.ts'
import ListLocation from './ListLocation.tsx'
import { distanceKm, locationWithDistrict, placeName, type ScenicArea } from '../lib/scenic.ts'
import './CollectionOrder.css'

const batch = 30
const copy = {
  zh: {
    showPair: '在地图上看这两处', redo: '重做', before: '移动前', after: '移动后',
    total: '相邻地点直线距离合计', partial: '已知分段的直线距离小计', unknown: '暂无距离',
    missing: '位置未确认的分段不计入，无法比较完整清单的总距离。',
    count: (n: number, all: number) => `已知 ${n}/${all} 段`,
  },
  en: {
    showPair: 'Show both on map', redo: 'Redo', before: 'Before', after: 'After',
    total: 'Total straight-line distance', partial: 'Straight-line distance for known segments', unknown: 'Unavailable',
    missing: 'Segments with missing or unverified positions are excluded. Full totals cannot be compared.',
    count: (n: number, all: number) => `${n}/${all} segments`,
  },
}

function formatKm(km: number, language: Language) {
  return km > 0 && km < 0.1 ? '<0.1' : km.toLocaleString(language, { maximumFractionDigits: 1 })
}

type Distances = ReturnType<typeof orderDistances>

function PositionForm({ ids, byId, language, move, close, before }: {
  ids: string[]; byId: Map<string, ScenicArea>; language: Language
  move: (from: number, to: number) => void; close: () => void; before: Distances
}) {
  const [positions, setPositions] = useState(['1', ''])
  const hint = useId()
  const first = useRef<HTMLInputElement>(null)
  useLayoutEffect(() => { first.current?.select() }, [])
  const [from, to] = positions.map(value => /^\d+$/.test(value) ? Number(value) - 1 : -1)
  const valid = from !== to && !!ids[from] && !!ids[to]
  const after = useMemo(() => valid ? orderDistances(movedOrder(ids, { from, to }), byId) : undefined,
    [valid, ids, byId, from, to])
  const c = copy[language]
  const segments = ids.length - 1
  const partial = before.pairs !== segments || after?.pairs !== segments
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
    <div id={hint} aria-live="polite" aria-atomic="true">
      <p>{valid
        ? t(language, from < to ? 'moveAfter' : 'moveBefore', { name: label(from), other: label(to) })
        : t(language, 'moveHint', { count: ids.length })}</p>
      {after && <div className="order-comparison">
        <strong>{partial ? c.partial : c.total}</strong>
        <dl>{[before, after].map(({ total, pairs }, i) =>
          <div key={i}>
            <dt>{i ? c.after : c.before}{partial && <small>{c.count(pairs, segments)}</small>}</dt>
            <dd>{pairs ? formatKm(total, language) + ' km' : c.unknown}</dd>
          </div>)}</dl>
        {partial && <small>{c.missing}</small>}
      </div>}
    </div>
  </form>
}

export default function CollectionOrder({ ids, byId, language, visible, onOrder, onToggle, onShowPair }: {
  ids: string[]; byId: Map<string, ScenicArea>; language: Language; visible: boolean
  onOrder: (ids: string[]) => void; onToggle: () => void
  onShowPair?: (first: ScenicArea, second: ScenicArea) => void
}) {
  const dragging = useRef<string | null>(null)
  const [open, setOpen] = useState(false)
  const [range, setRange] = useState([0, batch])
  const start = range[0] < ids.length ? range[0] : 0
  const end = Math.min(ids.length, start === range[0] ? range[1] : batch)
  const [editing, setEditing] = useState<string[]>()
  const [history, setHistory] = useState<OrderHistory>()
  const edit = useRef<HTMLButtonElement>(null)
  const undo = useRef<HTMLButtonElement>(null)
  const redo = useRef<HTMLButtonElement>(null)
  const movedRow = useRef<HTMLLIElement>(null)
  const pendingFocus = useRef<'edit' | 'undo' | 'redo' | 'up' | 'down' | 'row' | null>(null)
  const current = history && sameOrder(ids, history.ids) ? history : undefined
  const last = current?.last
  const formOpen = !!editing && sameOrder(ids, editing)
  useLayoutEffect(() => {
    if (editing && !formOpen) setEditing(undefined)
    if (history && !current) setHistory(undefined)
    const focus = pendingFocus.current
    if (focus === 'edit') edit.current?.focus()
    if (focus === 'undo') undo.current?.focus()
    if (focus === 'redo') redo.current?.focus()
    if ((focus === 'up' || focus === 'down' || focus === 'row') && movedRow.current) {
      if (focus !== 'row') {
        const buttons = movedRow.current.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')
        buttons[focus === 'up' ? 0 : buttons.length - 1]?.focus({ preventScroll: true })
      }
      movedRow.current.scrollIntoView({ block: 'nearest' })
    }
    pendingFocus.current = null
  }, [current, editing, formOpen, history])
  useLayoutEffect(() => {
    const row = movedRow.current
    if (!row?.parentElement || !row.contains(document.activeElement) || typeof ResizeObserver === 'undefined') return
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
  const distances = useMemo(() => open ? orderDistances(ids, byId) : undefined, [open, ids, byId])
  const gap = distances?.gap
  const first = gap && byId.get(ids[gap.index - 1]), second = gap && byId.get(ids[gap.index])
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
  const move = (action: OrderAction, mode: 'row' | 'up' | 'down' | 'jump' = 'row') => {
    const next = changeOrder(ids, current, action)
    if (!next) return
    if (action === 'undo') pendingFocus.current = next.cursor ? 'undo' : 'edit'
    else if (action === 'redo') pendingFocus.current = next.cursor < next.steps.length ? 'redo' : 'edit'
    else pendingFocus.current = mode === 'jump' ? 'undo' : mode
    setEditing(undefined)
    setHistory(next)
    reveal(next.last.to, mode === 'jump' || typeof action === 'string')
    onOrder(next.ids)
  }
  return <details className="collection-order" onToggle={e => setOpen(e.currentTarget.open)} onKeyDown={event => {
    if (!open || !current || event.defaultPrevented || event.nativeEvent.isComposing || event.altKey ||
        !(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'z' ||
        (event.target instanceof Element && event.target.closest('input,textarea,select,[contenteditable]'))) return
    const action = event.shiftKey ? 'redo' : 'undo'
    if (action === 'undo' ? !current.cursor : current.cursor === current.steps.length) return
    event.preventDefault()
    move(action)
  }}>
    <summary>{t(language, 'collectionOrder')}</summary>
    {open && <><p>{t(language, 'directDistance')}</p>
      {gap && first && second && <div className="collection-gap">
        <p id={keyPrefix + '-gap'} aria-live="polite">{t(language, 'widestGap', {
          from: gap.index, to: gap.index + 1, distance: formatKm(gap.km, language),
          first: placeName(first, language), second: placeName(second, language),
        })}</p>
        {onShowPair && <button className="text-button" type="button" aria-describedby={keyPrefix + '-gap'}
          onClick={() => onShowPair(first, second)}>{copy[language].showPair}</button>}
      </div>}
      <div className="order-tools">
        <button type="button" ref={edit} aria-expanded={formOpen}
          onClick={() => formOpen ? closeForm() : setEditing(ids)}>{t(language, 'moveNumber')}</button>
        <small>{t(language, 'orderRange', { start: start + 1, end, count: ids.length })}</small>
      </div>
      {formOpen && distances && <PositionForm ids={ids} byId={byId} language={language} before={distances}
        move={(from, to) => move({ from, to }, 'jump')} close={closeForm}/>}
      {current && last && <div className="saved-undo">
        <p role="status">{t(language, 'movedStop', { name: stopName(last.to), from: last.from + 1, to: last.to + 1 })}</p>
        <div className="order-history">
          <button type="button" ref={undo} disabled={!current.cursor} aria-keyshortcuts="Control+z Meta+z"
            onClick={() => move('undo')}>{t(language, 'undoAction')}</button>
          <button type="button" ref={redo} disabled={current.cursor === current.steps.length} aria-keyshortcuts="Control+Shift+z Meta+Shift+z"
            onClick={() => move('redo')}>{copy[language].redo}</button>
        </div>
      </div>}
      {start > 0 && <button className="order-more" type="button"
        onClick={() => setRange([Math.max(0, start - batch), end])}>{t(language, 'earlierStops')}</button>}
      <ol start={start + 1} style={{ paddingInlineStart: Math.max(2, String(end).length + 1) + 'ch' }}>{ids.slice(start, end).map((id, offset) => {
        const i = start + offset
        const place = byId.get(id), previous = byId.get(ids[i - 1])
        const km = place && previous ? distanceKm(previous, place) : Infinity
        const name = stopName(i)
        return <li key={id} ref={last?.to === i ? movedRow : undefined} className={last?.to === i ? 'just-moved' : undefined}
          draggable onDragStart={e => { dragging.current = id; e.dataTransfer.setData('text/plain', id) }}
          onDragEnd={() => { dragging.current = null }} onDragOver={e => e.preventDefault()}
          onDrop={e => { e.preventDefault(); if (dragging.current) move({ from: ids.indexOf(dragging.current), to: i }); dragging.current = null }}>
          <span id={keyPrefix + i}>{name}
            {place && <ListLocation place={place} language={language}/>}
            {Number.isFinite(km) && <small>{t(language, 'straightDistance', { distance: formatKm(km, language) })}</small>}
          </span>
          {(['moveUp', 'moveDown'] as const).map((key, j) => <button key={key} type="button" aria-describedby={keyPrefix + i} aria-label={t(language, key) + ' · ' + name}
            disabled={j ? i === ids.length - 1 : i === 0} onClick={() => move({ from: i, to: i + (j ? 1 : -1) }, j ? 'down' : 'up')}>{j ? '↓' : '↑'}</button>)}
        </li>
      })}</ol>
      <div className="order-tools">
        {end < ids.length && <button type="button" onClick={() => setRange([start, end + batch])}>{t(language, 'laterStops')}</button>}
        <button type="button" aria-pressed={visible} onClick={onToggle}>{t(language, visible ? 'hideLines' : 'showLines')}</button>
      </div>
    </>}
  </details>
}
