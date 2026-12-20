import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ListChecks } from 'lucide-react'
import { t, type Language } from '../lib/i18n.ts'
import type { SavedPlans } from '../lib/saved-plans.ts'
import type { DatasetMetadata, ScenicArea } from '../lib/scenic.ts'
import { maxSharedPlaces } from '../lib/shared-list.ts'
import { ShareListButton } from './SharedList.tsx'
import CollectionFiles from './CollectionFiles.tsx'
import PlaceChoices from './PlaceChoices.tsx'

interface Props {
  open: boolean
  ids: string[]
  results?: ScenicArea[]
  byId: Map<string, ScenicArea>
  sources: DatasetMetadata['sources']
  ready: boolean
  plans: SavedPlans
  language: Language
  title: string
}

type Selection = ReadonlySet<string>

export default function CollectionOutput({ open, ids, results, byId, sources, ready, plans, language, title }: Props) {
  const [selection, setSelection] = useState<Selection>()
  const [editing, setEditing] = useState(false)
  // Keep an explicit choice independent of later searches, new members and
  // pagination. Removing the last chosen place must never select the full list.
  const chosen = useMemo(() => selection ? ids.filter(id => selection.has(id)) : ids, [selection, ids])
  const [publicTitle, setPublicTitle] = useState('')
  const fallback = t(language, 'outputDefaultTitle')
  const name = selection ? publicTitle.trim() || fallback : title
  useLayoutEffect(() => {
    if (!open || !ids.length) setEditing(false)
  }, [open, ids.length])
  if (!open || !ids.length) return null
  return <div className="collection-output">
    <div className="output-range">
      <button type="button" aria-haspopup="dialog" onClick={() => setEditing(true)}>
        <ListChecks size={17} aria-hidden="true"/>{t(language, selection ? 'changeOutput' : 'chooseOutput')}
      </button>
      {selection && <button type="button" onClick={() => { setSelection(undefined); setPublicTitle('') }}>{t(language, 'wholeOutput')}</button>}
    </div>
    {selection && <>
      <p role="status" className="output-selection">{t(language, 'chosenOutput', { count: chosen.length, total: ids.length })}</p>
      <label className="output-title">{t(language, 'outputTitle')}
        <input maxLength={80} autoComplete="off" value={publicTitle} placeholder={fallback}
          onChange={event => setPublicTitle(event.target.value)}/>
      </label>
    </>}
    {editing && <OutputDialog ids={ids} results={results} byId={byId} language={language} selection={selection}
      onCancel={() => setEditing(false)} onApply={value => { setSelection(value); setEditing(false) }}/>}
    <ShareListButton ids={chosen} name={name} plans={plans} language={language} subset={!!selection}/>
    <CollectionFiles ids={chosen} byId={byId} sources={sources} ready={ready} plans={plans}
      language={language} title={name} subset={!!selection}/>
  </div>
}

function OutputDialog({ ids, results, byId, language, selection, onCancel, onApply }:
  Pick<Props, 'ids' | 'results' | 'byId' | 'language'> & {
    selection?: Selection
    onCancel: () => void
    onApply: (value: Selection) => void
  }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const id = useId()
  const [checked, setChecked] = useState(() => selection ?? new Set(results?.map(place => place.slug)))
  const [onlyChosen, setOnlyChosen] = useState(false)
  const chosen = useMemo(() => ids.filter(slug => checked.has(slug)), [ids, checked])
  useLayoutEffect(() => {
    const element = dialog.current!
    element.showModal()
    return () => element.close()
  }, [])
  return <dialog ref={dialog} className="member-dialog output-dialog" aria-labelledby={id} aria-describedby={id + '-help'}
    onCancel={event => { event.preventDefault(); onCancel() }}>
    <h2 tabIndex={-1} id={id}>{t(language, 'outputHeading')}</h2>
    <p className="output-help" id={id + '-help'}>{t(language, 'outputHelp')}</p>
    <div className="output-range">
      {results && <button type="button" onClick={() => setChecked(new Set(results.map(place => place.slug)))}>
        {t(language, 'outputResults', { count: results.length })}
      </button>}
      <button type="button" onClick={() => setChecked(new Set(ids))}>{t(language, 'outputAll')}</button>
      <button type="button" onClick={() => { setChecked(new Set()); setOnlyChosen(false) }}>{t(language, 'outputClear')}</button>
      <button type="button" aria-pressed={onlyChosen} onClick={() => setOnlyChosen(!onlyChosen)}>{t(language, 'outputSelected')}</button>
    </div>
    <PlaceChoices key={String(onlyChosen)} choices={onlyChosen ? chosen : ids} byId={byId} language={language}
      searchLabel={t(language, 'outputSearch')} checked={slug => checked.has(slug)}
      onChange={(slug, included) => {
        const next = new Set(checked)
        if (included) next.add(slug)
        else next.delete(slug)
        setChecked(next)
        if (!next.size) setOnlyChosen(false)
      }}/>
    <p role="status">{t(language, 'outputCount', { count: chosen.length, total: ids.length })}
      {chosen.length > maxSharedPlaces && ' · ' + t(language, 'outputLimit', { limit: maxSharedPlaces })}</p>
    <div className="member-actions">
      <button type="button" className="secondary-button" onClick={onCancel}>{t(language, 'cancelAction')}</button>
      <button type="button" className="primary-button" disabled={!chosen.length}
        onClick={() => onApply(new Set(chosen))}>{t(language, 'applyOutput')}</button>
    </div>
  </dialog>
}
