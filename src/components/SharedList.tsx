import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useCityDirectory, usePlaceCatalog } from '../hooks/useLocalCatalog.ts'
import { t, type Language } from '../lib/i18n.ts'
import { placeName } from '../lib/scenic.ts'
import ListLocation from './ListLocation.tsx'
import ShareLinkField from './ShareLinkField.tsx'
import { decodeSharedList, encodeSharedList, maxSharedPlaces, type SharedList } from '../lib/shared-list.ts'
import { availableCollectionName } from '../lib/saved-collections.ts'
import { collectionNameKey, conflictingNotes, MAX_COLLECTIONS, mergeSavedPlans, savedPlace, type SavedPlans } from '../lib/saved-plans.ts'
import { followSiteLink, subscribeNavigation } from '../lib/site-navigation.ts'

export function ShareListButton({ ids, name, plans, language, subset }: {
  ids: string[]; name: string; plans: SavedPlans; language: Language; subset: boolean
}) {
  const [includeNotes, setIncludeNotes] = useState(false)
  const [link, setLink] = useState('')
  const [status, setStatus] = useState<'listLinkCopied' | 'copyLink' | 'shareTooLarge'>()
  const generation = useRef(0)
  const reset = (include = false) => {
    generation.current++
    setIncludeNotes(include)
    setLink('')
    setStatus(undefined)
  }
  useLayoutEffect(() => {
    reset()
    return () => { generation.current++ }
  }, [ids, name, plans, language])
  if (!ids.length) return null
  const share = async () => {
    const request = ++generation.current
    setLink('')
    setStatus(undefined)
    try {
      const notes = includeNotes ? Object.fromEntries(ids.map(id => [id, savedPlace(plans, id)?.note ?? ''])) : undefined
      const token = await encodeSharedList({ name, ids, notes })
      if (request !== generation.current) return
      const url = new URL(location.pathname, location.origin)
      url.searchParams.set('view', 'saved')
      url.searchParams.set('lang', language)
      url.hash = 'list=' + token
      setLink(url.href)
      try {
        await navigator.clipboard.writeText(url.href)
        if (request === generation.current) setStatus('listLinkCopied')
      } catch { if (request === generation.current) setStatus('copyLink') }
    } catch { if (request === generation.current) setStatus('shareTooLarge') }
  }
  return <details className="share-list" onToggle={event => { if (!event.currentTarget.open) reset() }}><summary>{t(language, 'shareList')}</summary>
    <p>{t(language, subset ? 'shareSelectedScope' : 'shareScope', { count: ids.length })}</p>
    <label><input type="checkbox" checked={includeNotes} onChange={e => reset(e.target.checked)}/> {t(language, 'includeNotes')}</label>
    <button type="button" className="text-button" disabled={ids.length > maxSharedPlaces} onClick={share}>{t(language, 'createShareLink')}</button>
    {(status || ids.length > maxSharedPlaces) && <p role="status">{t(language, status ?? 'shareTooLarge')}</p>}
    {link && <ShareLinkField url={link} label={t(language, 'shareList')} selectOnOpen={status === 'copyLink'}/>}
  </details>
}

function sharedNote(list: SharedList, id: string) {
  return list.notes && Object.hasOwn(list.notes, id) ? list.notes[id] : ''
}

interface PreviewProps {
  favorites: Set<string>
  protectedStorage: boolean
  plans: SavedPlans
  language: Language
  onImport: (ids: string[], merged: SavedPlans) => boolean
  onSelect: (id: string) => void
}

function SharedPlaces({ list, plans, favorites, language, protectedStorage, onImport, onSelect, close }:
  PreviewProps & { list: SharedList; close: () => void }) {
  const { directory, failed, retry } = useCityDirectory(true)
  const { lookup, loadState, retryCatalog } = usePlaceCatalog('', '', directory, {
    ids: list.ids, active: true, urgent: true, directoryFailed: failed, retryDirectory: retry,
  })
  const [separate, setSeparate] = useState(false)
  const [append, setAppend] = useState(() => new Set<string>())
  const [error, setError] = useState<'savedImportStorageError' | 'savedCollectionLimit'>()
  const copyName = useMemo(() => availableCollectionName(plans, list.name), [plans, list.name])
  const sameName = list.name !== copyName
  const full = plans.collections.length >= MAX_COLLECTIONS
  const name = separate ? copyName : list.name
  const incoming = useMemo<SavedPlans>(() => {
    const id = 'list-' + (globalThis.crypto?.randomUUID?.() ?? Date.now().toString(36))
    return { version: 1, collections: [{ name, id, order: list.ids }],
      places: Object.fromEntries(list.ids.map(slug => [slug, { note: sharedNote(list, slug), collectionIds: [id] }])) }
  }, [list, name])
  const conflicts = useMemo(() => new Map(conflictingNotes(plans, incoming).map(item => [item.slug, item.fits])), [plans, incoming])
  const heading = useRef<HTMLHeadingElement>(null)
  useLayoutEffect(() => { heading.current?.focus({ preventScroll: true }) }, [])
  // Do not expose the recipient's local text or reuse a decision after an edit
  // in another tab. Notes belong to the place, even when saving a separate list.
  useLayoutEffect(() => { setAppend(new Set()); setError(undefined) }, [plans])
  const save = () => {
    try {
      const merged = mergeSavedPlans(plans, incoming, favorites, append)
      if (!onImport(list.ids, merged)) { setError('savedImportStorageError'); return }
      const saved = merged.collections.find(c => collectionNameKey(c.name) === collectionNameKey(name))
      if (saved) onSelect(saved.id)
      close()
    } catch { setError('savedCollectionLimit') }
  }
  return <>
    <h2 ref={heading} tabIndex={-1}>{list.name}</h2>
    <p>{t(language, 'sharedListPreview')} · {t(language, 'pointCount', { count: list.ids.length })}</p>
    {sameName && <fieldset>
      <legend>{t(language, 'sharedNameExists')}</legend>
      <label><input type="radio" name="list-save-mode" checked={!separate} onChange={() => setSeparate(false)}/>
        {t(language, 'mergeSharedList')}</label>
      <label><input type="radio" name="list-save-mode" checked={separate} disabled={full} onChange={() => setSeparate(true)}/>
        {t(language, 'separateSharedList', { name: copyName })}</label>
    </fieldset>}
    {protectedStorage && <p role="alert">{t(language, 'savedProtected')}</p>}
    {(full || error) && <p role="status">{t(language, error ?? 'savedCollectionLimit')}</p>}
    {conflicts.size > 0 && <p className="shared-note-help">{t(language, 'sharedNoteHelp')}</p>}
    <ol>{list.ids.map(id => {
      const place = lookup.byId.get(id)
      const label = place ? placeName(place, language) : id
      const note = sharedNote(list, id)
      return <li key={id}>
        <a onClick={followSiteLink} href={'?' + new URLSearchParams({ place: id, lang: language })}>{label}</a>
        {place && <ListLocation place={place} language={language}/>}
        {note && <p>{note}</p>}
        {conflicts.has(id) && (conflicts.get(id)
          ? <label><input type="checkbox" checked={append.has(id)} aria-label={t(language, 'appendSharedNote') + ' · ' + label}
            onChange={event => {
              const next = new Set(append)
              if (event.target.checked) next.add(id)
              else next.delete(id)
              setAppend(next)
            }}/>{t(language, 'appendSharedNote')}</label>
          : <small>{t(language, 'sharedNoteLimit')}</small>)}
      </li>
    })}</ol>
    {loadState.includes('error') && <button onClick={retryCatalog}>{t(language, 'retry')}</button>}
    <div className="shared-actions">
      <button onClick={close}>{t(language, 'cancelAction')}</button>
      <button disabled={protectedStorage || (full && (!sameName || separate))} onClick={save}>{t(language, 'saveSharedList')}</button>
    </div>
  </>
}

function SharedDialog({ token, close, ...props }: PreviewProps & { token: string; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [list, setList] = useState<SharedList | null>()
  useEffect(() => {
    let active = true
    const element = dialog.current!
    element.showModal()
    decodeSharedList(token).then(next => { if (active) setList(next) }, () => { if (active) setList(null) })
    return () => { active = false; element.close() }
  }, [token])
  return <dialog className="shared-list-preview" ref={dialog} aria-label={t(props.language, 'sharedListPreview')}
    onCancel={event => { event.preventDefault(); close() }}>
    {list ? <SharedPlaces list={list} {...props} close={close}/> : <>
      <p role="status">{t(props.language, list === null ? 'invalidList' : 'loadingInterface')}</p>
      <button onClick={close}>{t(props.language, 'dismissNotice')}</button>
    </>}
  </dialog>
}

export function SharedListPreview(props: PreviewProps) {
  const readToken = () => location.hash.startsWith('#list=') ? location.hash.slice(6) : undefined
  const [token, setToken] = useState(readToken)
  useEffect(() => {
    const update = () => setToken(readToken())
    const unsubscribe = subscribeNavigation(update)
    window.addEventListener('hashchange', update)
    return () => { unsubscribe(); window.removeEventListener('hashchange', update) }
  }, [])
  const close = () => {
    const url = new URL(location.href)
    url.hash = ''
    history.replaceState(history.state, '', url)
    setToken(undefined)
  }
  return token === undefined ? null : <SharedDialog key={token} token={token} close={close} {...props}/>
}
