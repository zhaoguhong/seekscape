import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { Check, Download, FolderPlus, LoaderCircle, Pencil, RotateCcw, Trash2, Upload } from 'lucide-react'
import { t, type Language } from '../lib/i18n.ts'
import { BackupSizeError, MAX_BACKUP_BYTES, MAX_COLLECTIONS, MAX_NOTE_LENGTH, SAVED_PLANS_KEY, conflictingNotes, mergeSavedPlans, parseSavedBackup, removeCollection, savedPlace, serializeSavedBackup, type SavedBackup, type SavedCollection, type SavedPlans } from '../lib/saved-plans.ts'
import { FAVORITES_KEY } from '../lib/favorites.ts'
import { editCollectionMembers, hasCollectionName, newCollectionId, reorderCollection, restoreCollection, snapshotCollection, type RemovedCollection } from '../lib/saved-collections.ts'
import { SharedListPreview } from './SharedList.tsx'
import Footprints from './Footprints.tsx'
import CollectionOutput from './CollectionOutput.tsx'
import CollectionOrder from './CollectionOrder.tsx'
import CollectionMembers from './CollectionMembers.tsx'
import BackupConflicts from './BackupConflicts.tsx'
import type { DatasetMetadata, ScenicArea } from '../lib/scenic.ts'
import './SavedTools.css'

interface SharedProps { language: Language; plans: SavedPlans; onPlansChange: (plans: SavedPlans, draftOnly?: boolean) => boolean }

function NewCollectionForm({ plans, language, addPlace, onCreate }: {
  plans: SavedPlans; language: Language; addPlace?: boolean; onCreate: (item: SavedCollection) => void
}) {
  const [name, setName] = useState('')
  const [error, setError] = useState<'collectionDuplicate' | 'savedCollectionLimit'>()
  const input = useRef<HTMLInputElement>(null)
  const errorId = useId()
  const create = (event: FormEvent) => {
    event.preventDefault()
    const trimmed = name.trim()
    if (!trimmed) return
    if (plans.collections.length >= MAX_COLLECTIONS || hasCollectionName(plans, trimmed)) {
      setError(plans.collections.length >= MAX_COLLECTIONS ? 'savedCollectionLimit' : 'collectionDuplicate')
      input.current?.focus()
      return
    }
    const id = newCollectionId()
    onCreate({ id, name: trimmed })
    setError(undefined)
    setName('')
  }
  return <><form className="saved-collection-form" onSubmit={create}>
    <input ref={input} value={name} onChange={event => { setName(event.target.value); setError(undefined) }}
      aria-label={t(language, 'collectionName')} aria-invalid={!!error} aria-describedby={error ? errorId : undefined}
      placeholder={t(language, 'collectionPlaceholder')} maxLength={80}/>
    <button type="submit" disabled={!name.trim()}><FolderPlus size={15} aria-hidden="true"/>{t(language, addPlace ? 'createAndAdd' : 'createCollection')}</button>
  </form>
  {error && <p className="saved-tools-status is-error" role="alert" id={errorId}>{t(language, error)}</p>}</>
}

interface SavedToolsProps extends SharedProps {
  protectedStorage: boolean
  footprintRegion?: string
  onFootprintRegion: (region?: string) => void
  collectionIds: string[]
  outputResults?: ScenicArea[]
  lineVisible: boolean
  onToggleLine: () => void
  onShowPair?: (first: ScenicArea, second: ScenicArea) => void
  byId: Map<string, ScenicArea>
  sources: DatasetMetadata['sources']
  ready: boolean
  favorites: Set<string>
  selectedCollection: string
  onSelectCollection: (id: string) => void
  onImportBackup: (slugs: string[], merged: SavedPlans) => boolean
}
type SavedStatus = 'savedImportStorageError' | 'savedStorageError' | 'savedImportError' | 'savedImportSuccess' | 'savedExportError'
  | 'importTooLarge' | 'exportTooLarge' | 'collectionDuplicate' | 'savedCollectionLimit' | 'collectionRenamed' | 'collectionRestored' | 'savedCollectionsUpdated'

export default function SavedTools({ protectedStorage, footprintRegion, onFootprintRegion, collectionIds, outputResults, lineVisible, onToggleLine, onShowPair, byId, sources, ready, favorites, plans, language, selectedCollection, onSelectCollection, onPlansChange, onImportBackup }: SavedToolsProps) {
  const [status, setStatus] = useState<SavedStatus | ''>('')
  const [managing, setManaging] = useState(false)
  const [importing, setImporting] = useState(false)
  const [review, setReview] = useState<{
    backup: SavedBackup; base: SavedPlans; conflicts: ReturnType<typeof conflictingNotes>
  }>()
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
  const createCollection = (collection: SavedCollection) => {
    const persisted = onPlansChange({ ...plans, collections: [...plans.collections, collection] })
    pendingFocus.current = 'collection'
    setStatus(persisted ? '' : 'savedStorageError')
    onSelectCollection(collection.id)
  }

  const renameCollection = (event: FormEvent) => {
    event.preventDefault()
    const trimmed = editingName?.trim()
    if (!trimmed || !currentCollection) return
    if (hasCollectionName(plans, trimmed, currentCollection.id)) { setStatus('collectionDuplicate'); renameInput.current?.focus(); return }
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

  const exportBackup = (kind: 'backup' | 'original' | 'page' = 'backup') => {
    let url: string | undefined
    try {
      // Recovery files keep both values separate. The current page can
      // contain changes that never made it into localStorage.
      const contents = kind === 'backup' ? serializeSavedBackup(favorites, plans) : JSON.stringify({
        [FAVORITES_KEY]: kind === 'page' ? JSON.stringify([...favorites]) : localStorage.getItem(FAVORITES_KEY),
        [SAVED_PLANS_KEY]: kind === 'page' ? JSON.stringify(plans) : localStorage.getItem(SAVED_PLANS_KEY),
      }, null, 2)
      url = URL.createObjectURL(new Blob([contents], { type: 'application/json' }))
      const link = document.createElement('a')
      link.href = url
      link.download = `seekscape-${kind}-${new Date().toISOString().slice(0, 10)}.json`
      link.hidden = true
      document.body.append(link)
      try { link.click() } finally { link.remove() }
      setStatus('')
    } catch (error) { setStatus(error instanceof BackupSizeError ? 'exportTooLarge' : 'savedExportError') }
    finally { if (url) setTimeout(() => URL.revokeObjectURL(url!), 1000) }
  }

  function mergeBackup(backup: SavedBackup, append?: ReadonlySet<string>) {
    const current = latest.current
    if (!append || current.plans !== review?.base) {
      // A choice applies only to the two versions of the note that were shown.
      const conflicts = conflictingNotes(current.plans, backup.plans)
      if (conflicts.length || append) {
        setStatus('')
        setReview({ backup, conflicts, base: current.plans })
        return
      }
    }
    try {
      const merged = mergeSavedPlans(current.plans, backup.plans, current.favorites, append)
      if (!current.onImportBackup(backup.favorites, merged)) { setStatus('savedImportStorageError'); return }
      setReview(undefined)
      setStatus('savedImportSuccess')
    } catch { setStatus('savedImportError') }
  }

  const importBackup = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setStatus('')
    setImporting(true)
    try {
      if (file.size > MAX_BACKUP_BYTES) throw new BackupSizeError()
      const contents = await file.text()
      if (!mounted.current) return
      const backup = parseSavedBackup(contents)
      // Reading a file is asynchronous: merge with the latest committed state,
      // including edits and cross-tab storage updates made while it was read.
      mergeBackup(backup)
    } catch (error) { if (mounted.current) setStatus(error instanceof BackupSizeError ? 'importTooLarge' : 'savedImportError') }
    finally { if (mounted.current) setImporting(false) }
  }

  const statusIsError = status && !['savedImportSuccess', 'collectionRenamed', 'collectionRestored', 'savedCollectionsUpdated'].includes(status)

  return <section className="saved-tools" aria-label={t(language, 'savedCollections')} aria-busy={importing}>
    <SharedListPreview plans={plans} favorites={favorites} protectedStorage={protectedStorage} language={language} onImport={onImportBackup} onSelect={onSelectCollection}/>
    {review && <BackupConflicts conflicts={review.conflicts} changed={plans !== review.base}
      error={status === 'savedImportError' || status === 'savedImportStorageError' ? status : undefined}
      language={language} byId={byId} onApply={append => mergeBackup(review.backup, append)}
      onCancel={() => { setReview(undefined); setStatus('') }}/>}
    {protectedStorage && <div className="saved-recovery">
      <p className="saved-tools-status is-error" role="alert">{t(language, 'savedProtected')}</p>
      <button type="button" className="text-button" onClick={() => exportBackup('original')}>{t(language, 'downloadOriginal')}</button>
    </div>}
    <label className="saved-collection-select" htmlFor={`${id}-collection`}><span>{t(language, 'savedCollections')}</span><select ref={collectionSelect} id={`${id}-collection`} value={selectedCollection} onChange={event => onSelectCollection(event.target.value)}>
      <option value="">{t(language, 'allSavedPlaces')} ({favorites.size})</option>
      {plans.collections.map(collection => <option key={collection.id} value={collection.id}>{collection.name} ({collectionCounts.get(collection.id) ?? 0})</option>)}
    </select></label>
    {currentCollection && favorites.size > 0 && <CollectionMembers key={'members-' + currentCollection.id} title={currentCollection.name}
      members={collectionIds} favorites={favorites} byId={byId} language={language} onSave={edits => {
        const next = editCollectionMembers(plans, favorites, currentCollection.id, edits)
        setStatus(onPlansChange(next) ? 'savedCollectionsUpdated' : 'savedStorageError')
      }}/>}
    {status === 'savedStorageError' && <p className="saved-tools-status is-error" role="alert">{t(language, status)}
      {!protectedStorage && <button type="button" className="text-button"
        onClick={() => { if (onPlansChange(plans)) setStatus('savedCollectionsUpdated') }}>{t(language, 'retryListSave')}</button>}
    </p>}
    {removed && <div className="saved-undo"><p role="status">{t(language, 'collectionDeleted')}</p><button ref={undoButton} type="button" onClick={undoDelete}><RotateCcw size={14} aria-hidden="true" />{t(language, 'undoAction')}</button></div>}
    <Footprints visits={plans.visited ?? []} saved={favorites} byId={byId} language={language} region={footprintRegion} onRegion={onFootprintRegion}/>
    {currentCollection && collectionIds.length > 1 && <CollectionOrder key={'order-' + currentCollection.id} ids={collectionIds} byId={byId} language={language}
      visible={lineVisible} onToggle={onToggleLine} onShowPair={onShowPair} onOrder={order => {
        const saved = onPlansChange(reorderCollection(plans, currentCollection.id, order))
        setStatus(saved ? '' : 'savedStorageError')
      }}/>}
    <details className="saved-tools-manage" onToggle={event => {
      if (event.target === event.currentTarget) setManaging(event.currentTarget.open)
    }}>
      <summary>{t(language, 'manageSaved')}</summary>
      {currentCollection && (editingName !== null ? <form className="saved-collection-form saved-rename-form" onSubmit={renameCollection}>
        <label htmlFor={`${id}-rename`}>{t(language, 'renameCollection')}</label>
        <input ref={renameInput} id={`${id}-rename`} value={editingName} onChange={event => setEditingName(event.target.value)} maxLength={80} onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); pendingFocus.current = 'rename'; setEditingName(null) } }} />
        <div><button type="submit" disabled={!editingName.trim()}><Check size={15} aria-hidden="true" />{t(language, 'saveCollectionName')}</button><button type="button" onClick={() => { pendingFocus.current = 'rename'; setEditingName(null) }}>{t(language, 'cancelAction')}</button></div>
      </form> : <div className="saved-current-actions"><button ref={renameButton} type="button" onClick={() => { setEditingName(currentCollection.name); setStatus('') }}><Pencil size={14} aria-hidden="true" />{t(language, 'renameCollection')}</button><button className="saved-delete-collection" type="button" onClick={deleteCollection}><Trash2 size={14} aria-hidden="true" />{t(language, 'deleteCollection')}</button></div>)}
      <NewCollectionForm plans={plans} language={language} onCreate={createCollection}/>
      <CollectionOutput key={selectedCollection} open={managing} ids={collectionIds} results={outputResults}
        byId={byId} sources={sources} plans={plans} language={language} ready={ready}
        title={currentCollection?.name ?? t(language, 'allSavedPlaces')}/>
      <div className="saved-backup-actions"><button type="button" onClick={() => exportBackup()}><Download size={15} aria-hidden="true" />{t(language, 'savedBackupExport')}</button><button type="button" disabled={importing || protectedStorage} onClick={() => fileInput.current?.click()}>{importing ? <LoaderCircle size={15} className="saved-loading-icon" aria-hidden="true" /> : <Upload size={15} aria-hidden="true" />}{t(language, importing ? 'savedImporting' : 'savedBackupImport')}</button></div>
      <input ref={fileInput} type="file" accept="application/json,.json" hidden onChange={event => { void importBackup(event) }} />
      <p className="saved-tools-help">{t(language, 'savedBackupHelp')}</p>
    </details>
    {!review && status && status !== 'savedStorageError' && <>
      <p id={id + '-status'} className={`saved-tools-status ${statusIsError ? 'is-error' : ''}`} role="status">{t(language, status)}</p>
      {status === 'exportTooLarge' && <button type="button" className="text-button" aria-describedby={id + '-status'}
        onClick={() => exportBackup('page')}>{t(language, 'downloadPageRecords')}</button>}
    </>}
  </section>
}

export function SavedPlaceEditor({ slug, plans, language, onPlansChange }: SharedProps & { slug: string }) {
  const storedNote = savedPlace(plans, slug)?.note ?? ''
  const [note, setNote] = useState(storedNote)
  const [status, setStatus] = useState<'savedNoteSuccess' | 'savedStorageError' | 'savedNoteSaving' | 'savedCollectionsUpdated' | ''>('')
  const draft = useRef({ slug, note: storedNote, base: storedNote, dirty: false })
  const [conflict, setConflict] = useState(false)
  const latest = useRef({ plans, onPlansChange })
  const saveTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const mounted = useRef(true)
  const failedSave = useRef(false)
  const id = useId()

  // Read the current draft and plans at flush time; delayed saves must never
  // capture an old place ID, old memberships, or another place's old notes.
  const persist = useCallback((nextIds?: string[], created?: SavedCollection, leaving = false) => {
    clearTimeout(saveTimer.current)
    const pending = draft.current
    if (!pending.dirty && nextIds === undefined && !failedSave.current) return
    const noteChanged = pending.dirty || nextIds === undefined
    const current = latest.current
    const previous = savedPlace(current.plans, pending.slug)
    const stored = previous?.note ?? ''
    const diverged = pending.dirty && pending.base !== stored && pending.note !== stored
    if (diverged && !leaving) return
    const next: SavedPlans = { ...current.plans,
      collections: created ? [...current.plans.collections, created] : current.plans.collections,
      places: { ...current.plans.places, [pending.slug]: {
      note: pending.note,
      collectionIds: nextIds ?? previous?.collectionIds ?? [],
    } } }
    pending.dirty = false
    pending.base = pending.note
    latest.current = { ...current, plans: next }
    const persisted = current.onPlansChange(next, diverged)
    failedSave.current = !persisted
    if (mounted.current) setStatus(persisted ? noteChanged ? 'savedNoteSuccess' : 'savedCollectionsUpdated' : 'savedStorageError')
  }, [])

  useLayoutEffect(() => {
    latest.current = { plans, onPlansChange }
    if (draft.current.slug !== slug) {
      persist(undefined, undefined, true)
      const nextNote = savedPlace(latest.current.plans, slug)?.note ?? ''
      draft.current = { slug, note: nextNote, base: nextNote, dirty: false }
      failedSave.current = false
      setNote(nextNote)
      setConflict(false)
      setStatus('')
    } else if (draft.current.dirty) {
      const pending = draft.current
      if (pending.note === storedNote) {
        pending.base = storedNote
        if (!failedSave.current) {
          pending.dirty = false
          setStatus('')
        }
      }
      setConflict(pending.base !== storedNote)
    } else if (!draft.current.dirty && draft.current.note !== storedNote) {
      // Accept external changes only when there is no local draft to lose.
      draft.current = { slug, note: storedNote, base: storedNote, dirty: false }
      setNote(storedNote)
      setStatus('')
    }
  })

  // A blur can cancel the timer while another tab has a conflicting value.
  // Resume when the other edit is reverted, even without another keystroke.
  useEffect(() => {
    if (conflict || !draft.current.dirty) return
    const timer = setTimeout(() => persist(), 450)
    saveTimer.current = timer
    return () => clearTimeout(timer)
  }, [conflict, note, persist, slug])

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
      persist(undefined, undefined, true)
    }
  }, [persist])

  const collectionIds = savedPlace(plans, slug)?.collectionIds ?? []
  function resolveNote(value: string) {
    const dirty = value !== storedNote
    draft.current = { slug, note: value, base: storedNote, dirty }
    setNote(value)
    setConflict(false)
    setStatus('')
    persist()
  }

  return <div className="saved-place-editor">
    <form onSubmit={event => { event.preventDefault(); persist() }}>
      <label htmlFor={`${id}-note`}>{t(language, 'savedNote')}</label>
      <p className="saved-tools-help" id={`${id}-autosave`}>{t(language, 'savedNoteAutosave')}</p>
      <textarea id={`${id}-note`} aria-describedby={`${id}-autosave ${id}-note-count`} value={note} onChange={event => {
        const value = event.target.value
        draft.current = { ...draft.current, note: value, dirty: true }
        setNote(value)
        setStatus('savedNoteSaving')
        clearTimeout(saveTimer.current)
      }} onBlur={() => persist()} maxLength={MAX_NOTE_LENGTH} placeholder={t(language, 'savedNotePlaceholder')} rows={2} />
      <div className="saved-note-actions"><span id={`${id}-note-count`}>{note.length} / {MAX_NOTE_LENGTH}</span><button type="submit" disabled={conflict || (note === storedNote && status !== 'savedStorageError')}>{t(language, 'savedNoteSave')}</button></div>
    </form>
    {conflict && <div className="saved-note-conflict">
      <p className="saved-tools-status is-error" role="alert">{t(language, 'otherTabNote')}</p>
      <blockquote>{storedNote || t(language, 'emptyNote')}</blockquote>
      <div className="saved-note-actions">
        <button type="button" onClick={() => resolveNote(storedNote)}>{t(language, 'useOtherNote')}</button>
        {storedNote && note && note.length + storedNote.length + 2 <= MAX_NOTE_LENGTH &&
          <button type="button" onClick={() => resolveNote(storedNote + '\n\n' + note)}>{t(language, 'keepBothNotes')}</button>}
        <button type="button" onClick={() => resolveNote(note)}>{t(language, 'useDraftNote')}</button>
      </div>
    </div>}
    <fieldset disabled={conflict}><legend>{t(language, 'savedAssignCollection')}</legend>
      {plans.collections.length > 0 ? <><div className="saved-collection-options">{plans.collections.map(collection => <label key={collection.id}><input type="checkbox" checked={collectionIds.includes(collection.id)} onChange={event => persist(event.target.checked ? [...collectionIds, collection.id] : collectionIds.filter(value => value !== collection.id))} /><span>{collection.name}</span></label>)}</div><p className="saved-tools-help">{t(language, 'savedCollectionHelp')}</p></> : <p className="saved-tools-help">{t(language, 'savedCreateFirst')}</p>}
      <NewCollectionForm key={slug} plans={plans} language={language} addPlace
        onCreate={collection => persist([...collectionIds, collection.id], collection)}/>
    </fieldset>
    {!conflict && status && <p className={`saved-tools-status ${status === 'savedStorageError' ? 'is-error' : ''}`} role="status">{t(language, status)}</p>}
  </div>
}
