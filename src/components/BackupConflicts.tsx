import { useId, useLayoutEffect, useRef, useState } from 'react'
import { t, type Language } from '../lib/i18n.ts'
import { MAX_NOTE_LENGTH, type conflictingNotes } from '../lib/saved-plans.ts'
import { placeName, type ScenicArea } from '../lib/scenic.ts'
import ListLocation from './ListLocation.tsx'

export default function BackupConflicts({ conflicts, changed, error, language, byId, onApply, onCancel }: {
  conflicts: ReturnType<typeof conflictingNotes>
  changed: boolean
  error?: 'savedImportStorageError' | 'savedImportError'
  language: Language
  byId: Map<string, ScenicArea>
  onApply: (append: ReadonlySet<string>) => void
  onCancel: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const id = useId()
  const [append, setAppend] = useState(new Set<string>())
  const [limit, setLimit] = useState(20)
  useLayoutEffect(() => {
    const element = dialog.current!
    element.showModal()
    return () => element.close()
  }, [])
  useLayoutEffect(() => {
    setAppend(new Set())
    setLimit(20)
    for (const row of dialog.current!.querySelectorAll('details')) row.open = false
  }, [conflicts])
  return <dialog className="member-dialog backup-conflicts" ref={dialog} aria-labelledby={id}
    aria-describedby={id + '-help'} onCancel={event => { event.preventDefault(); onCancel() }}>
    <h2 id={id}>{t(language, 'compareNotes', { count: conflicts.length })}</h2>
    <p id={id + '-help'}>{t(language, conflicts.length ? 'compareNotesHelp' : 'noNoteConflicts')}</p>
    <div className="note-comparisons">
      {conflicts.slice(0, limit).map(({ slug, local, incoming, fits }) => {
        const place = byId.get(slug)
        const name = place ? placeName(place, language) : slug
        return <section key={slug}>
          <details>
            <summary>{name}{place && <ListLocation place={place} language={language}/>}</summary>
            <dl>
              <dt>{t(language, 'localNote')}</dt><dd>{local}</dd>
              <dt>{t(language, 'backupNote')}</dt><dd>{incoming}</dd>
            </dl>
          </details>
          {fits ? <label>
            <input type="checkbox" aria-label={t(language, 'keepBothNotes') + ' · ' + name} checked={append.has(slug)}
              onChange={event => {
                const next = new Set(append)
                if (event.target.checked) next.add(slug)
                else next.delete(slug)
                setAppend(next)
              }}/>
            {t(language, 'keepBothNotes')}
          </label> : <p>{t(language, 'notesTooLong', { count: MAX_NOTE_LENGTH })}</p>}
        </section>
      })}
      {limit < conflicts.length && <button type="button" className="text-button"
        onClick={() => setLimit(value => value + 20)}>{t(language, 'morePlaces')}</button>}
    </div>
    {(changed || error) && <p role="alert" className="saved-tools-status is-error">
      {t(language, changed ? 'backupReviewChanged' : error!)}
    </p>}
    <div className="member-actions">
      <button type="button" className="secondary-button" onClick={onCancel}>{t(language, 'cancelAction')}</button>
      <button type="button" className="primary-button" onClick={() => onApply(append)}>
        {t(language, changed ? 'reviewAgain' : 'mergeBackup')}
      </button>
    </div>
  </dialog>
}
