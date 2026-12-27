import { Suspense, useCallback, useRef, useState } from 'react'
import { Columns2, X } from 'lucide-react'
import { t, type Language } from '../lib/i18n.ts'
import { placeName, type ScenicArea } from '../lib/scenic.ts'
import { ComparePlaces, SaveSelection } from './OptionalTools.tsx'
import './CompareControls.css'

export const compareLimit = 4

// Keep the few chosen rows as the visitor changes city packages. They are
// temporary until explicitly added to a list.
export function useComparison() {
	const [places, setPlaces] = useState<ScenicArea[]>()
	const toggle = useCallback((place: ScenicArea) => {
		setPlaces((current) =>
			!current
				? [place]
				: current.some((p) => p.slug === place.slug)
					? current.filter((p) => p.slug !== place.slug)
					: current.length < compareLimit
						? [...current, place]
						: current,
		)
	}, [])
	const cancel = useCallback(() => setPlaces(undefined), [])
	const start = useCallback(() => setPlaces([]), [])
	return { places, toggle, cancel, start }
}

type Selection = ReturnType<typeof useComparison>
export function CompareStart({
	language,
	onStart,
	compact,
}: {
	language: Language
	onStart: () => void
	compact?: boolean
}) {
	return (
		<button className={compact ? 'sheet-compare' : 'compare-start text-button'} onClick={onStart}>
			<Columns2 size={14} aria-hidden="true" />
			{language === 'zh' ? '对比' : 'Compare'}
		</button>
	)
}

export function CompareControls({
	selection,
	language,
	onMap,
}: {
	selection: Selection
	language: Language
	onMap?: (places: ScenicArea[]) => void
}) {
	const [dialog, setDialog] = useState<'compare' | 'save'>()
	const cancel = useRef<HTMLButtonElement>(null)
	const places = selection.places
	if (!places) return null
	const count = places.length
	const zh = language === 'zh'
	return (
		<div className="compare-controls">
			<div className="compare-actions">
				<button ref={cancel} className="text-button" onClick={selection.cancel}>
					{t(language, 'cancelAction')}
				</button>
				<span role="status">
					{count
						? (zh ? '已选 ' : 'Selected ') + count + '/' + compareLimit
						: zh
							? '点选 2–4 处地点'
							: 'Pick 2–4 places'}
				</span>
				<button className="primary-button" disabled={count < 2} onClick={() => setDialog('compare')}>
					<Columns2 size={15} />
					{zh ? '查看对比' : 'Compare'}
				</button>
			</div>
			{count > 0 && (
				<div className="compare-picked">
					{places.map((place, i) => {
						const name = placeName(place, language)
						return (
							<button
								key={place.slug}
								aria-label={i + 1 + '. ' + name + (zh ? '，从对比中移除' : ', remove from comparison')}
								onClick={(event) => {
									const button = event.currentTarget
									const neighbor = button.nextElementSibling ?? button.previousElementSibling
									if (neighbor instanceof HTMLButtonElement) neighbor.focus()
									else cancel.current?.focus()
									selection.toggle(place)
								}}
							>
								{i + 1}. <span>{name}</span>
								<X size={13} />
							</button>
						)
					})}
				</div>
			)}
			<Suspense fallback={<p role="status">{t(language, 'loadingInterface')}</p>}>
				{dialog === 'compare' && (
					<ComparePlaces
						places={places}
						language={language}
						onClose={() => setDialog(undefined)}
						onSave={() => setDialog('save')}
						onMap={
							onMap &&
							(() => {
								setDialog(undefined)
								onMap(places)
							})
						}
					/>
				)}
				{dialog === 'save' && (
					<SaveSelection
						places={places}
						publicName={zh ? '挑选的地点' : 'Selected places'}
						language={language}
						onClose={() => setDialog(undefined)}
						onSaved={selection.cancel}
					/>
				)}
			</Suspense>
		</div>
	)
}
