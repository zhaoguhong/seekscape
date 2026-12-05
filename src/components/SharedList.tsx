import { useEffect, useRef, useState } from 'react'
import { useCityDirectory, usePlaceCatalog } from '../hooks/useLocalCatalog.ts'
import { t, type Language } from '../lib/i18n.ts'
import { placeName } from '../lib/scenic.ts'
import { decodeSharedList, encodeSharedList, maxSharedPlaces, type SharedList } from '../lib/shared-list.ts'
import { mergeSavedPlans, type SavedPlans } from '../lib/saved-plans.ts'
import { subscribeNavigation } from '../lib/site-navigation.ts'

export function ShareListButton({ ids, name, plans, language }: {
  ids: string[]; name: string; plans: SavedPlans; language: Language
}) {
  const [includeNotes, setIncludeNotes] = useState(false)
  const [link, setLink] = useState('')
  const [status, setStatus] = useState<'sharedToast' | 'copyLink' | 'shareTooLarge'>()
  if (!ids.length) return null
  const share = async () => {
    setLink('')
    try {
      const notes = includeNotes ? Object.fromEntries(ids.map(id => [id, plans.places[id]?.note ?? ''])) : undefined
      const token = await encodeSharedList({ name, ids, notes })
      const url = new URL(location.pathname, location.origin)
      url.searchParams.set('view', 'saved')
      url.searchParams.set('lang', language)
      url.hash = 'list=' + token
      setLink(url.href)
      try { await navigator.clipboard.writeText(url.href); setStatus('sharedToast') } catch { setStatus('copyLink') }
    } catch { setStatus('shareTooLarge') }
  }
  return <details className="share-list"><summary>{t(language, 'shareList')}</summary>
    <label><input type="checkbox" checked={includeNotes} onChange={e => { setIncludeNotes(e.target.checked); setLink(''); setStatus(undefined) }}/> {t(language, 'includeNotes')}</label>
    <button type="button" className="text-button" disabled={ids.length > maxSharedPlaces} onClick={share}>{t(language, 'createShareLink')}</button>
    {(status || ids.length > maxSharedPlaces) && <p role="status">{t(language, status ?? 'shareTooLarge')}</p>}
    {link && <input readOnly aria-label={t(language, 'shareList')} value={link} onFocus={e => e.target.select()}/>}
  </details>
}

function SharedMembers({ list, language }: { list: SharedList; language: Language }) {
  const { directory, failed, retry } = useCityDirectory(true)
  const { lookup, loadState, retryCatalog } = usePlaceCatalog('', '', directory, {
    ids: list.ids, active: true, urgent: true, directoryFailed: failed, retryDirectory: retry,
  })
  return <><ol>{list.ids.map(id => {
    const place = lookup.byId.get(id)
    return <li key={id}><a href={'?' + new URLSearchParams({ place: id, lang: language })}>{place ? placeName(place, language) : id}</a>
      {list.notes?.[id] && <p>{list.notes[id]}</p>}</li>
  })}</ol>{loadState.includes('error') && <button onClick={retryCatalog}>{t(language, 'retry')}</button>}</>
}

export function SharedListPreview({ plans, language, onImport, onSelect }: {
  plans: SavedPlans; language: Language; onImport: (ids: string[], merged: SavedPlans) => boolean; onSelect: (id: string) => void
}) {
  const readToken = () => location.hash.startsWith('#list=') ? location.hash.slice(6) : undefined
  const [token, setToken] = useState(readToken)
  const [list, setList] = useState<SharedList>()
  const [error, setError] = useState<'invalidList' | 'savedImportStorageError' | 'savedCollectionLimit'>()
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const update = () => setToken(readToken())
    const unsubscribe = subscribeNavigation(update)
    window.addEventListener('hashchange', update)
    return () => { unsubscribe(); window.removeEventListener('hashchange', update) }
  }, [])
  useEffect(() => {
    setList(undefined); setError(undefined)
    if (token === undefined) return
    let active = true
    dialog.current?.showModal()
    decodeSharedList(token).then(next => { if (active) setList(next) }, () => { if (active) setError('invalidList') })
    return () => { active = false }
  }, [token])
  if (token === undefined) return null
  const close = () => {
    const url = new URL(location.href)
    url.hash = ''
    history.replaceState(history.state, '', url)
    setToken(undefined)
  }
  const save = () => {
    if (!list) return
    const id = 'list-' + (globalThis.crypto?.randomUUID?.() ?? Date.now().toString(36))
    const incoming: SavedPlans = { version: 1, collections: [{ name: list.name, id, order: list.ids }],
      places: Object.fromEntries(list.ids.map(slug => [slug, { note: list.notes?.[slug] ?? '', collectionIds: [id] }])) }
    try {
      const merged = mergeSavedPlans(plans, incoming)
      if (!onImport(list.ids, merged)) { setError('savedImportStorageError'); return }
      const saved = merged.collections.find(c => c.name.normalize('NFKC').toLocaleLowerCase() === list.name.normalize('NFKC').toLocaleLowerCase())
      if (saved) onSelect(saved.id)
      close()
    } catch { setError('savedCollectionLimit') }
  }
  return <dialog className="shared-list-preview" ref={dialog} aria-label={t(language, 'sharedListPreview')} onCancel={e => { e.preventDefault(); close() }}>
    <h2>{list?.name ?? t(language, 'sharedListPreview')}</h2>
    {list && <><p>{t(language, 'sharedListPreview')}</p><SharedMembers list={list} language={language}/></>}
    {error && <p role="status">{t(language, error)}</p>}
    <div><button onClick={close}>{t(language, 'dismissNotice')}</button>{list && <button onClick={save}>{t(language, 'saveSharedList')}</button>}</div>
  </dialog>
}
