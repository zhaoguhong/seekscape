import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ListChecks } from 'lucide-react'
import { t, type Language } from '../lib/i18n.ts'
import type { ScenicArea } from '../lib/scenic.ts'
import PlaceChoices from './PlaceChoices.tsx'

interface Props {
  title: string
  members: string[]
  favorites: Set<string>
  byId: Map<string, ScenicArea>
  language: Language
  onSave: (edits: ReadonlyMap<string, boolean>) => void
}

export default function CollectionMembers(props: Props) {
  const [editing, setEditing] = useState(false)
  return <>
    <button className="edit-members" type="button" aria-haspopup="dialog" onClick={() => setEditing(true)}>
      <ListChecks size={17} aria-hidden="true"/>{t(props.language, 'editMembers')}
    </button>
    {editing && <MemberDialog {...props} onClose={() => setEditing(false)}/>}
  </>
}

function MemberDialog({ title, members, favorites, byId, language, onSave, onClose }: Props & { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const id = useId()
  const [edits, setEdits] = useState(new Map<string, boolean>())
  const selected = useMemo(() => new Set(members), [members])
  const choices = useMemo(() => [...members, ...[...favorites].filter(slug => !selected.has(slug))], [members, favorites, selected])
  // Tally against current data, including any other tab's recent changes.
  let added = 0, removed = 0
  for (const [slug, checked] of edits) {
    if (!favorites.has(slug) || checked === selected.has(slug)) continue
    if (checked) added++
    else removed++
  }
  useLayoutEffect(() => {
    const element = dialog.current!
    element.showModal()
    return () => element.close()
  }, [])
  return <dialog className="member-dialog" ref={dialog} aria-labelledby={id} aria-describedby={id + '-help'}
    onCancel={event => { event.preventDefault(); onClose() }}>
    <h2 id={id}>{title}</h2>
    <p id={id + '-help'}>{t(language, 'memberHelp')}</p>
    <PlaceChoices choices={choices} language={language} byId={byId} searchLabel={t(language, 'memberSearch')}
      checked={slug => edits.get(slug) ?? selected.has(slug)} onChange={(slug, included) => {
        const changes = new Map(edits)
        if (included === selected.has(slug)) changes.delete(slug)
        else changes.set(slug, included)
        setEdits(changes)
      }}/>
    <p role="status">{t(language, 'memberChanges', { count: members.length + added - removed, added, removed })}</p>
    <div className="member-actions">
      <button type="button" className="secondary-button" onClick={onClose}>{t(language, 'cancelAction')}</button>
      <button type="button" className="primary-button" disabled={!added && !removed}
        onClick={() => { onSave(edits); onClose() }}>{t(language, 'saveMembers')}</button>
    </div>
  </dialog>
}
