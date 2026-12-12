import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { Check, Download, FolderPlus, LoaderCircle, Pencil, RotateCcw, Trash2, Upload } from 'lucide-react'
import { t, type Language } from '../lib/i18n.ts'
import { MAX_BACKUP_BYTES, MAX_COLLECTIONS, MAX_NOTE_LENGTH, SAVED_PLANS_KEY, mergeSavedPlans, parseSavedBackup, removeCollection, savedPlace, serializeSavedBackup, type SavedPlans } from '../lib/saved-plans.ts'
import { FAVORITES_KEY } from '../lib/favorites.ts'
import { restoreCollection, snapshotCollection, type RemovedCollection } from '../lib/saved-collections.ts'
import { ShareListButton, SharedListPreview } from './SharedList.tsx'
import Footprints from './Footprints.tsx'
import CollectionFiles from './CollectionFiles.tsx'
import CollectionOrder from './CollectionOrder.tsx'
import type { DatasetMetadata, ScenicArea } from '../lib/scenic.ts'
import './SavedTools.css'

interface SharedProps { language: Language; plans: SavedPlans; onPlansChange: (plans: SavedPlans) => boolean }
interface SavedToolsProps extends SharedProps {
  protectedStorage: boolean
  footprintRegion?: string
  onFootprintRegion: (region?: string) => void
  collectionIds: string[]
  lineVisible: boolean
  onToggleLine: () => void
  byId: Map<string, ScenicArea>
  sources: DatasetMetadata['sources']
  ready: boolean
  favorites: Set<string>
  selectedCollection: string
  onSelectCollection: (id: string) => void
  onImportBackup: (slugs: string[], merged: SavedPlans) => boolean
}
type SavedStatus = 'savedImportStorageError' | 'savedStorageError' | 'savedImportError' | 'savedImportSuccess' | 'savedExportError' | 'collectionDuplicate' | 'savedCollectionLimit' | 'collectionRenamed' | 'collectionRestored'

export default function SavedTools({ protectedStorage, footprintRegion, onFootprintRegion, collectionIds, lineVisible, onToggleLine, byId, sources, ready, favorites, plans, language, selectedCollection, onSelectCollection, onPlansChange, onImportBackup }: SavedToolsProps) {
  const [name, setName] = useState('')
  const [status, setStatus] = useState<SavedStatus | ''>('')
  const [importing, setImporting] = useState(false)
  const [editingName, setEditingName] = useState<string | null>(null)
  const [removed, setRemoved] = useState<RemovedCollection | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const renameInput = useRef<HTMLInputElement>(null)
  const collectionSelect = useRef<HTMLSelectElement>(null)
  const renameButton = useRef<HTMLButtonElement>(null)
  const undoButton = useRef<HTMLButtonElement>(null)
  const pendingFocus = useRef<'collection' | 'rename' | 'undo' | null>(null)
  const mounted = useRef(true)
  const latest = useRef({ plans, favorites, onPlansChange, onImportBackup })
  const id = useId()
  useLayoutEffect(() => { latest.current = { plans, favorites, onPlansChange, onImportBackup } })
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  useEffect(() => { setEditingName(null) }, [selectedCollection])
  useEffect(() => { if (editingName !== null) renameInput.current?.focus() }, [editingName !== null])
  useLayoutEffect(() => {
    const target = pendingFocus.current === 'collection' ? collectionSelect.current : pendingFocus.current === 'rename' ? renameButton.current : pendingFocus.current === 'undo' ? undoButton.current : null
    if (target) { target.focus({ preventScroll: true }); pendingFocus.current = null }
  })
  const collectionCounts = useMemo(() => {
    const counts = new Map<string, number>()
    for (const slug of favorites) for (const collectionId of savedPlace(plans, slug)?.collectionIds ?? []) counts.set(collectionId, (counts.get(collectionId) ?? 0) + 1)
    return counts
  }, [favorites, plans.places])
  const currentCollection = plans.collections.find(collection => collection.id === selectedCollection)
  const hasDuplicateName = (value: string, exceptId?: string) => plans.collections.some(collection => collection.id !== exceptId && collection.name.normalize('NFKC').toLocaleLowerCase() === value.normalize('NFKC').toLocaleLowerCase())

  const createCollection = (event: FormEvent) => {
    event.preventDefault()
    const trimmed = name.trim()
    if (!trimmed) return
    if (plans.collections.length >= MAX_COLLECTIONS) { setStatus('savedCollectionLimit'); return }
    if (hasDuplicateName(trimmed)) { setStatus('collectionDuplicate'); return }
    const collection = { id: `list-${globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`}`, name: trimmed }
    const persisted = onPlansChange({ ...plans, collections: [...plans.collections, collection] })
    pendingFocus.current = 'collection'
    setName('')
    setStatus(persisted ? '' : 'savedStorageError')
    onSelectCollection(collection.id)
  }

  const renameCollection = (event: FormEvent) => {
    event.preventDefault()
    const trimmed = editingName?.trim()
    if (!trimmed || !currentCollection) return
    if (hasDuplicateName(trimmed, currentCollection.id)) { setStatus('collectionDuplicate'); renameInput.current?.focus(); return }
    const persisted = onPlansChange({ ...plans, collections: plans.collections.map(collection => collection.id === currentCollection.id ? { ...collection, name: trimmed } : collection) })
    setEditingName(null)
    pendingFocus.current = 'rename'
    setStatus(persisted ? 'collectionRenamed' : 'savedStorageError')
  }

  const deleteCollection = () => {
    const snapshot = snapshotCollection(plans, selectedCollection)
    if (!snapshot) return
    const persisted = onPlansChange(removeCollection(plans, selectedCollection))
    pendingFocus.current = 'undo'
    setRemoved(snapshot)
    onSelectCollection('')
    setStatus(persisted ? '' : 'savedStorageError')
  }

  const undoDelete = () => {
    if (!removed) return
    const restored = restoreCollection(latest.current.plans, removed)
    if (!restored) { setStatus('savedCollectionLimit'); return }
    const persisted = latest.current.onPlansChange(restored.plans)
    pendingFocus.current = 'collection'
    setRemoved(null)
    onSelectCollection(restored.collectionId)
    setStatus(persisted ? 'collectionRestored' : 'savedStorageError')
  }

  const exportBackup = (original = false) => {
    let url: string | undefined
    try {
      // Preserve malformed values as strings. This download is for manual
      // recovery, never an instruction to replace either of the storage keys.
      const contents = original
        ? JSON.stringify({ [FAVORITES_KEY]: localStorage.getItem(FAVORITES_KEY), [SAVED_PLANS_KEY]: localStorage.getItem(SAVED_PLANS_KEY) }, null, 2)
        : serializeSavedBackup(favorites, plans)
      url = URL.createObjectURL(new Blob([contents], { type: 'application/json' }))
      const link = document.createElement('a')
      link.href = url
      link.download = `seekscape-${original ? 'original' : 'backup'}-${new Date().toISOString().slice(0, 10)}.json`
      link.hidden = true
      document.body.append(link)
      try { link.click() } finally { link.remove() }
      setStatus('')
    } catch { setStatus('savedExportError') }
    finally { if (url) setTimeout(() => URL.revokeObjectURL(url!), 1000) }
  }

  const importBackup = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setStatus('')
    setImporting(true)
    try {
      if (file.size > MAX_BACKUP_BYTES) throw new Error('Backup too large')
      const contents = await file.text()
      if (!mounted.current) return
      const backup = parseSavedBackup(contents)
      // Reading a file is asynchronous: merge with the latest committed state,
      // including edits and cross-tab storage updates made while it was read.
      const current = latest.current
      const merged = mergeSavedPlans(current.plans, backup.plans, current.favorites)
      setStatus(current.onImportBackup(backup.favorites, merged) ? 'savedImportSuccess' : 'savedImportStorageError')
    } catch { if (mounted.current) setStatus('savedImportError') }
    finally { if (mounted.current) setImporting(false) }
  }

  const statusIsError = status && !['savedImportSuccess', 'collectionRenamed', 'collectionRestored'].includes(status)

  return <section className="saved-tools" aria-label={t(language, 'savedCollections')} aria-busy={importing}>
    <SharedListPreview plans={plans} favorites={favorites} protectedStorage={protectedStorage} language={language} onImport={onImportBackup} onSelect={onSelectCollection}/>
    {protectedStorage && <div className="saved-recovery">
      <p className="saved-tools-status is-error" role="alert">{t(language, 'savedProtected')}</p>
      <button type="button" className="text-button" onClick={() => exportBackup(true)}>{t(language, 'downloadOriginal')}</button>
    </div>}
    <label className="saved-collection-select" htmlFor={`${id}-collection`}><span>{t(language, 'savedCollections')}</span><select ref={collectionSelect} id={`${id}-collection`} value={selectedCollection} onChange={event => onSelectCollection(event.target.value)}>
      <option value="">{t(language, 'allSavedPlaces')} ({favorites.size})</option>
      {plans.collections.map(collection => <option key={collection.id} value={collection.id}>{collection.name} ({collectionCounts.get(collection.id) ?? 0})</option>)}
    </select></label>
    {removed && <div className="saved-undo"><p role="status">{t(language, 'collectionDeleted')}</p><button ref={undoButton} type="button" onClick={undoDelete}><RotateCcw size={14} aria-hidden="true" />{t(language, 'undoAction')}</button></div>}
    <Footprints visits={plans.visited ?? []} saved={favorites} byId={byId} language={language} region={footprintRegion} onRegion={onFootprintRegion}/>
    {currentCollection && collectionIds.length > 1 && <CollectionOrder key={currentCollection.id} ids={collectionIds} byId={byId} language={language}
      visible={lineVisible} onToggle={onToggleLine} onOrder={order => {
        if (!onPlansChange({ ...plans, collections: plans.collections.map(item => item.id === currentCollection.id ? { ...item, order } : item) })) setStatus('savedStorageError')
      }}/>}
    <details className="saved-tools-manage">
      <summary>{t(language, 'manageSaved')}</summary>
      {currentCollection && (editingName !== null ? <form className="saved-collection-form saved-rename-form" onSubmit={renameCollection}>
        <label htmlFor={`${id}-rename`}>{t(language, 'renameCollection')}</label>
        <input ref={renameInput} id={`${id}-rename`} value={editingName} onChange={event => setEditingName(event.target.value)} maxLength={80} onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); pendingFocus.current = 'rename'; setEditingName(null) } }} />
        <div><button type="submit" disabled={!editingName.trim()}><Check size={15} aria-hidden="true" />{t(language, 'saveCollectionName')}</button><button type="button" onClick={() => { pendingFocus.current = 'rename'; setEditingName(null) }}>{t(language, 'cancelAction')}</button></div>
      </form> : <div className="saved-current-actions"><button ref={renameButton} type="button" onClick={() => { setEditingName(currentCollection.name); setStatus('') }}><Pencil size={14} aria-hidden="true" />{t(language, 'renameCollection')}</button><button className="saved-delete-collection" type="button" onClick={deleteCollection}><Trash2 size={14} aria-hidden="true" />{t(language, 'deleteCollection')}</button></div>)}
      <form className="saved-collection-form" onSubmit={createCollection}>
        <input value={name} onChange={event => setName(event.target.value)} aria-label={t(language, 'collectionName')} placeholder={t(language, 'collectionPlaceholder')} maxLength={80} />
        <button type="submit" disabled={!name.trim()}><FolderPlus size={15} aria-hidden="true" />{t(language, 'createCollection')}</button>
      </form>
      <ShareListButton key={selectedCollection} ids={collectionIds} name={currentCollection?.name ?? t(language, 'allSavedPlaces')} plans={plans} language={language}/>
      <CollectionFiles ids={collectionIds} byId={byId} sources={sources}
        ready={ready} plans={plans} language={language} title={currentCollection?.name ?? t(language, 'allSavedPlaces')}/>
      <div className="saved-backup-actions"><button type="button" onClick={() => exportBackup()}><Download size={15} aria-hidden="true" />{t(language, 'savedBackupExport')}</button><button type="button" disabled={importing || protectedStorage} onClick={() => fileInput.current?.click()}>{importing ? <LoaderCircle size={15} className="saved-loading-icon" aria-hidden="true" /> : <Upload size={15} aria-hidden="true" />}{t(language, importing ? 'savedImporting' : 'savedBackupImport')}</button></div>
      <input ref={fileInput} type="file" accept="application/json,.json" hidden onChange={event => { void importBackup(event) }} />
      <p className="saved-tools-help">{t(language, 'savedBackupHelp')}</p>
    </details>
    {status && <p className={`saved-tools-status ${statusIsError ? 'is-error' : ''}`} role="status">{t(language, status)}</p>}
  </section>
}

export function SavedPlaceEditor({ slug, plans, language, onPlansChange }: SharedProps & { slug: string }) {
  const storedNote = savedPlace(plans, slug)?.note ?? ''
  const [note, setNote] = useState(storedNote)
  const [status, setStatus] = useState<'savedNoteSuccess' | 'savedStorageError' | 'savedNoteSaving' | 'savedCollectionsUpdated' | ''>('')
  const draft = useRef({ slug, note: storedNote, dirty: false })
  const latest = useRef({ plans, onPlansChange })
  const saveTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const mounted = useRef(true)
  const failedSave = useRef(false)
  const id = useId()

  // Read the current draft and plans at flush time; delayed saves must never
  // capture an old place ID, old memberships, or another place's old notes.
  const persist = useCallback((nextIds?: string[]) => {
    clearTimeout(saveTimer.current)
    const pending = draft.current
    if (!pending.dirty && nextIds === undefined && !failedSave.current) return
    const noteChanged = pending.dirty || nextIds === undefined
    const current = latest.current
    const next: SavedPlans = { ...current.plans, places: { ...current.plans.places, [pending.slug]: {
      note: pending.note,
      collectionIds: nextIds ?? savedPlace(current.plans, pending.slug)?.collectionIds ?? [],
    } } }
    pending.dirty = false
    latest.current = { ...current, plans: next }
    const persisted = current.onPlansChange(next)
    failedSave.current = !persisted
    if (mounted.current) setStatus(persisted ? noteChanged ? 'savedNoteSuccess' : 'savedCollectionsUpdated' : 'savedStorageError')
  }, [])

  useLayoutEffect(() => {
    latest.current = { plans, onPlansChange }
    if (draft.current.slug !== slug) {
      persist()
      const nextNote = savedPlace(latest.current.plans, slug)?.note ?? ''
      draft.current = { slug, note: nextNote, dirty: false }
      failedSave.current = false
      setNote(nextNote)
      setStatus('')
    } else if (!draft.current.dirty && draft.current.note !== storedNote) {
      // Accept external changes only when there is no local draft to lose.
      draft.current.note = storedNote
      setNote(storedNote)
    }
  })

  useLayoutEffect(() => {
    mounted.current = true
    const flush = () => persist()
    const flushWhenHidden = () => { if (document.visibilityState === 'hidden') persist() }
    window.addEventListener('pagehide', flush)
    document.addEventListener('visibilitychange', flushWhenHidden)
    return () => {
      mounted.current = false
      window.removeEventListener('pagehide', flush)
      document.removeEventListener('visibilitychange', flushWhenHidden)
      persist()
    }
  }, [persist])

  const collectionIds = savedPlace(plans, slug)?.collectionIds ?? []

  return <div className="saved-place-editor">
    <form onSubmit={event => { event.preventDefault(); persist() }}>
      <label htmlFor={`${id}-note`}>{t(language, 'savedNote')}</label>
      <p className="saved-tools-help" id={`${id}-autosave`}>{t(language, 'savedNoteAutosave')}</p>
      <textarea id={`${id}-note`} aria-describedby={`${id}-autosave ${id}-note-count`} value={note} onChange={event => {
        const value = event.target.value
        draft.current = { slug, note: value, dirty: true }
        setNote(value)
        setStatus('savedNoteSaving')
        clearTimeout(saveTimer.current)
        saveTimer.current = setTimeout(() => persist(), 450)
      }} onBlur={() => persist()} maxLength={MAX_NOTE_LENGTH} placeholder={t(language, 'savedNotePlaceholder')} rows={2} />
      <div className="saved-note-actions"><span id={`${id}-note-count`}>{note.length} / {MAX_NOTE_LENGTH}</span><button type="submit" disabled={note === storedNote && status !== 'savedStorageError'}>{t(language, 'savedNoteSave')}</button></div>
    </form>
    <fieldset><legend>{t(language, 'savedAssignCollection')}</legend>
      {plans.collections.length > 0 ? <><div className="saved-collection-options">{plans.collections.map(collection => <label key={collection.id}><input type="checkbox" checked={collectionIds.includes(collection.id)} onChange={event => persist(event.target.checked ? [...collectionIds, collection.id] : collectionIds.filter(value => value !== collection.id))} /><span>{collection.name}</span></label>)}</div><p className="saved-tools-help">{t(language, 'savedCollectionHelp')}</p></> : <p className="saved-tools-help">{t(language, 'savedCreateFirst')}</p>}
    </fieldset>
    {status && <p className={`saved-tools-status ${status === 'savedStorageError' ? 'is-error' : ''}`} role="status">{t(language, status)}</p>}
  </div>
}
