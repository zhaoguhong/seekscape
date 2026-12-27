import { Suspense, useLayoutEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Columns2, ListPlus } from 'lucide-react'
import type { Theme } from '../lib/themes.ts'
import { themeChoices } from '../lib/theme-choices.ts'
import { t, type Language } from '../lib/i18n.ts'
import { separationLabel, widestSeparation } from '../lib/place-selection.ts'
import { locationName, placeName, type ScenicArea } from '../lib/scenic.ts'
import { ComparePlaces, SaveSelection } from './OptionalTools.tsx'
import './ThemePlanner.css'

export function ThemeQuestions({
	themes,
	language,
	onPick,
}: {
	themes: Theme[]
	language: Language
	onPick: (theme: Theme) => void
}) {
	const choices = Object.entries(themeChoices).flatMap(([id, entry]) => {
		const theme = themes.find((item) => item.id === id)
		return theme ? [{ theme, question: entry.question[language] }] : []
	})
	return (
		<div className="theme-questions" id="theme-questions">
			{choices.map(({ theme, question }) => (
				<button key={theme.id} data-question={theme.id} onClick={() => onPick(theme)}>
					<span>{question}</span>
					<ArrowRight size={16} aria-hidden="true" />
				</button>
			))}
		</div>
	)
}

type Props = {
	theme: Theme
	language: Language
	active: boolean
	places: ScenicArea[]
	selected: ScenicArea[]
	notes?: Record<string, Pick<ScenicArea, 'description_zh' | 'description_en'>>
	failed: boolean
	retry: () => void
	onChange: (ids: string[]) => void
	onClose: () => void
}

export default function ThemePlanner({
	theme,
	language,
	active,
	places,
	selected,
	notes,
	failed,
	retry,
	onChange,
	onClose,
}: Props) {
	const zh = language === 'zh'
	const choices = themeChoices[theme.id]
	const [saving, setSaving] = useState(false)
	const [comparing, setComparing] = useState(false)
	const back = useRef<HTMLButtonElement>(null)
	const count = selected.length
	const span = widestSeparation(selected)
	const ids = new Set(selected.map((p) => p.slug))
	function toggle(id: string) {
		onChange(theme.members.filter((member) => (member === id ? !ids.has(member) : ids.has(member))))
	}
	useLayoutEffect(() => {
		back.current?.focus({ preventScroll: true })
	}, [])
	return (
		<div
			className="theme-planner"
			onKeyDown={(event) => {
				if (event.key === 'Escape' && !saving && !comparing) {
					event.preventDefault()
					onClose()
				}
			}}
		>
			<button ref={back} className="atlas-back" onClick={onClose}>
				<ArrowLeft size={16} />
				{zh ? '返回主题' : 'Back to theme'}
			</button>
			<h1>{choices?.question[language] ?? theme.name[language]}</h1>
			{choices && (
				<div className="planner-choices" role="group" aria-label={zh ? '按看点挑选' : 'Choose by interest'}>
					{choices.choices.map((choice) => (
						<button
							key={choice.name.zh}
							onClick={() => onChange(choice.ids)}
							aria-pressed={count === choice.ids.length && choice.ids.every((id) => ids.has(id))}
						>
							{choice.name[language]}
							<span>{choice.ids.length}</span>
						</button>
					))}
				</div>
			)}
			<div className="planner-toolbar">
				<div className="planner-actions">
					<strong role="status">
						{zh ? '已选 ' : 'Selected '}
						{count}/{places.length}
					</strong>
					<button disabled={count === places.length} onClick={() => onChange(theme.members)}>
						{zh ? '全选' : 'All'}
					</button>
					<button disabled={!count} onClick={() => onChange([])}>
						{zh ? '清空' : 'Clear'}
					</button>
					<button className="primary-button" disabled={!count} onClick={() => setSaving(true)}>
						<ListPlus size={16} />
						{zh ? '加入清单' : 'Add to list'}
					</button>
				</div>
				<div className="planner-distance" aria-live="polite" aria-atomic="true">
					{span ? (
						<>
							<strong>
								{zh ? '最远两处相距约 ' : 'Farthest pair · '}
								{separationLabel(span.km, language)}
							</strong>
							<span>
								{placeName(span.from, language)} · {placeName(span.to, language)}
							</span>
						</>
					) : (
						<span>
							{count > 1
								? t(language, 'coordinatePending')
								: zh
									? '选两处或更多地点，看看相隔多远。'
									: 'Choose two or more places to compare distances.'}
						</span>
					)}
				</div>
			</div>
			{count >= 2 && count <= 4 && (
				<button className="text-button planner-compare" onClick={() => setComparing(true)}>
					<Columns2 size={15} />
					{zh ? '对比这 ' + count + ' 处' : 'Compare these ' + count + ' places'}
				</button>
			)}
			<p className="planner-note">
				{zh
					? '按地图标记估算直线距离，实际路程和入口位置可能不同。'
					: 'Straight-line distances between map markers. Travel distances and entrances may differ.'}
			</p>
			{!notes && (
				<p role="status">
					{failed ? (
						<>
							{t(language, 'dataErrorTitle')}{' '}
							<button className="text-button" onClick={retry}>
								{t(language, 'retry')}
							</button>
						</>
					) : (
						t(language, 'loadingPlaces')
					)}
				</p>
			)}
			<div className="planner-members">
				{places.map((place, index) => (
					<label key={place.slug} data-choice={place.slug}>
						<input
							type="checkbox"
							checked={ids.has(place.slug)}
							onChange={() => toggle(place.slug)}
							aria-label={placeName(place, language)}
						/>
						<span>
							<strong>
								<small>{index + 1}.</small> {placeName(place, language)}
							</strong>
							{theme.scope !== 'city' && <small>{locationName(place, language)}</small>}
							<span>{notes?.[place.slug]?.[zh ? 'description_zh' : 'description_en']}</span>
						</span>
					</label>
				))}
			</div>
			{active && comparing && (
				<Suspense fallback={<p role="status">{t(language, 'loadingInterface')}</p>}>
					<ComparePlaces
						places={selected.map((place) => ({ ...place, ...notes?.[place.slug] }))}
						language={language}
						onClose={() => setComparing(false)}
						onSave={() => {
							setComparing(false)
							setSaving(true)
						}}
					/>
				</Suspense>
			)}
			{active && saving && !!count && (
				<Suspense fallback={<p role="status">{t(language, 'loadingInterface')}</p>}>
					<SaveSelection
						publicName={theme.name[language]}
						places={selected}
						language={language}
						onClose={() => setSaving(false)}
					/>
				</Suspense>
			)}
		</div>
	)
}
