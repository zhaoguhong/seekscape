import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Link2, ListPlus, X } from 'lucide-react'
import { useSavedPlans } from '../hooks/useSavedPlans.ts'
import { t, type Language } from '../lib/i18n.ts'
import { addSelection } from '../lib/place-selection.ts'
import { availableCollectionName, hasCollectionName } from '../lib/saved-collections.ts'
import { MAX_COLLECTIONS } from '../lib/saved-plans.ts'
import { updateSavedPreview } from '../lib/saved-preview.ts'
import { sharedListUrl } from '../lib/shared-list.ts'
import { openSavedCollection } from '../lib/site-navigation.ts'
import { placeName, type ScenicArea } from '../lib/scenic.ts'
import { useFavorites } from '../lib/visit-preferences.ts'
import ShareLinkField from './ShareLinkField.tsx'
import './SaveSelection.css'

interface Props {
	places: ScenicArea[]
	publicName: string
	language: Language
	onClose: () => void
	onSaved?: () => void
}

export default function SaveSelection({ places, publicName, language, onClose, onSaved }: Props) {
	const dialog = useRef<HTMLDialogElement>(null)
	const title = useId()
	const zh = language === 'zh'
	const { plans, protectedStorage, importBackup } = useSavedPlans()
	const favorites = useFavorites()
	const full = plans.collections.length >= MAX_COLLECTIONS
	const [target, setTarget] = useState('')
	const [name, setName] = useState(() => availableCollectionName(plans, publicName))
	const [failed, setFailed] = useState(false)
	const [link, setLink] = useState('')
	const [copied, setCopied] = useState<boolean>()
	const [linkError, setLinkError] = useState(false)
	const ids = useMemo(() => places.map((place) => place.slug), [places])
	const duplicate = !target && hasCollectionName(plans, name)
	const removed = !!target && !plans.collections.some((list) => list.id === target)

	useLayoutEffect(() => {
		const element = dialog.current!
		element.showModal()
		return () => element.close()
	}, [])
	// Prepare the public payload before a click so clipboard access on mobile
	// still runs inside its original user gesture. Keep personal names private.
	useEffect(() => {
		let active = true
		setCopied(undefined)
		setLink('')
		setLinkError(false)
		void sharedListUrl({ name: publicName, ids }, language).then(
			(url) => {
				if (active) setLink(url)
			},
			() => {
				if (active) setLinkError(true)
			},
		)
		return () => {
			active = false
		}
	}, [ids, publicName, language])

	function save(event: FormEvent) {
		event.preventDefault()
		const result = addSelection(plans, favorites, ids, target, name)
		if (!result || !importBackup(ids, result.plans)) {
			setFailed(true)
			return
		}
		for (const place of places) if (!favorites.has(place.slug)) updateSavedPreview(place.slug, place)
		onClose()
		onSaved?.()
		openSavedCollection(language, result.id)
	}
	async function copy() {
		try {
			await navigator.clipboard.writeText(link)
			setCopied(true)
		} catch {
			setCopied(false)
		}
	}

	return (
		<dialog
			className="selection-dialog"
			ref={dialog}
			aria-labelledby={title}
			onCancel={(event) => {
				event.preventDefault()
				onClose()
			}}
		>
			<form onSubmit={save}>
				<header>
					<h2 id={title}>
						{zh
							? '已选 ' + ids.length + ' 处'
							: ids.length + (ids.length === 1 ? ' place selected' : ' places selected')}
					</h2>
					<button type="button" aria-label={t(language, 'cancelAction')} onClick={onClose}>
						<X size={18} />
					</button>
				</header>
				<p className="selection-summary">{places.map((p) => placeName(p, language)).join(' · ')}</p>
				{(!!plans.collections.length || removed) && (
					<label>
						{zh ? '保存到' : 'Save to'}
						<select
							value={target}
							onChange={(e) => {
								setTarget(e.target.value)
								setFailed(false)
							}}
						>
							<option value="">{zh ? '新建清单' : 'New list'}</option>
							{removed && (
								<option disabled value={target}>
									{zh ? '清单已被删除' : 'List no longer available'}
								</option>
							)}
							{plans.collections.map((item) => (
								<option value={item.id} key={item.id}>
									{item.name}
								</option>
							))}
						</select>
					</label>
				)}
				{!target && (
					<label>
						{t(language, 'collectionName')}
						<input
							value={name}
							required
							maxLength={80}
							aria-invalid={duplicate}
							onChange={(e) => {
								setName(e.target.value)
								setFailed(false)
							}}
						/>
					</label>
				)}
				<p>
					{target
						? zh
							? '新地点会追加到清单末尾，保留原有顺序和备注。'
							: 'New places go at the end. Existing order and notes are kept.'
						: zh
							? '保存后，这些地点也会加入本机收藏。'
							: 'These places will also be saved on this device.'}
				</p>
				{(protectedStorage || failed || removed || duplicate || (!target && full)) && (
					<p className="selection-warning" role="alert">
						{protectedStorage || failed
							? zh
								? '未能保存，请检查浏览器存储或其他标签页的更改。仍可复制分享链接。'
								: 'Unable to save. Check browser storage or changes in another tab. You can still copy a link.'
							: removed
								? zh
									? '请选择其他清单。'
									: 'Choose another list.'
								: t(language, duplicate ? 'collectionDuplicate' : 'savedCollectionLimit')}
					</p>
				)}
				<button
					className="primary-button"
					type="submit"
					disabled={protectedStorage || removed || duplicate || (!target && (full || !name.trim()))}
				>
					<ListPlus size={17} />
					{zh ? '保存并查看清单' : 'Save and open list'}
				</button>
				<div className="selection-share">
					<button type="button" className="text-button" disabled={!link} onClick={copy}>
						<Link2 size={16} />
						{t(language, 'createShareLink')}
					</button>
					<p>
						{zh
							? '链接只含「' + publicName + '」和所选地点，不含私人清单名、备注或足迹。'
							: 'Only “' +
								publicName +
								'” and the selected places are shared. Private list names, notes and visits stay on this device.'}
					</p>
					{linkError && <p role="status">{t(language, 'shareTooLarge')}</p>}
					{copied !== undefined && (
						<>
							<p role="status">{t(language, copied ? 'listLinkCopied' : 'copyLink')}</p>
							<ShareLinkField url={link} label={t(language, 'shareList')} selectOnOpen={!copied} />
						</>
					)}
				</div>
			</form>
		</dialog>
	)
}
