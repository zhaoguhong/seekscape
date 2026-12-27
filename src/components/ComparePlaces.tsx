import { useId, useLayoutEffect, useRef } from 'react'
import { ArrowRight, ArrowUpRight, ListPlus, MapPin, X } from 'lucide-react'
import { useThemeText } from '../hooks/useThemeText.ts'
import { distanceKm, hasVerifiedPosition } from '../lib/geo.ts'
import { t, type Language } from '../lib/i18n.ts'
import { nearbyLine, outingNote, prefersThemeText } from '../lib/nearby-discovery.ts'
import { separationLabel } from '../lib/place-selection.ts'
import { ratingSourceUrl, validPlaceGrade } from '../lib/rating-subject.ts'
import { chooseGuide, getCategories, locationWithDistrict, placeName, type ScenicArea } from '../lib/scenic.ts'
import { followsInPlace, followSiteLink } from '../lib/site-navigation.ts'
import PlaceDescription from './PlaceDescription.tsx'
import './ComparePlaces.css'

interface Props {
	places: ScenicArea[]
	language: Language
	onClose: () => void
	onSave: () => void
	onMap?: () => void
}

export default function ComparePlaces({ places, language, onClose, onSave, onMap }: Props) {
	const zh = language === 'zh'
	const title = useId()
	const ref = useRef<HTMLDialogElement>(null)
	const text = useThemeText(places.some((p) => prefersThemeText(p, language)))
	useLayoutEffect(() => {
		const dialog = ref.current!
		dialog.showModal()
		return () => dialog.close()
	}, [])
	const mapped = places.filter(hasVerifiedPosition)
	return (
		<dialog
			ref={ref}
			aria-labelledby={title}
			className="place-comparison"
			data-count={places.length}
			onCancel={(event) => {
				event.preventDefault()
				onClose()
			}}
		>
			<header>
				<h2 id={title}>{zh ? '地点对比' : 'Compare places'}</h2>
				<button aria-label={zh ? '关闭对比' : 'Close comparison'} onClick={onClose}>
					<X size={18} />
				</button>
			</header>
			<div className="comparison-body">
				<div className="comparison-grid">
					{places.map((area, index) => {
						const name = placeName(area, language)
						const guide = chooseGuide(area, language)
						const note = outingNote(area, language)
						const intro = prefersThemeText(area, language) ? text?.[area.slug]?.[zh ? 0 : 1] : undefined
						const rating = area.grade && validPlaceGrade(area)
						const official = rating && ratingSourceUrl(area)
						return (
							<article key={area.slug} data-compare-place={area.slug}>
								<h3>
									<small>{index + 1}</small>
									{name}
								</h3>
								<p>{locationWithDistrict(area, language)}</p>
								<p className="comparison-kind">
									{getCategories(area)
										.map((key) => t(language, key))
										.join(' · ')}
								</p>
								{rating && (
									<a
										className="comparison-grade"
										href={official || 'https://github.com/tuansuwu/china-5a-scenic-areas'}
										target="_blank"
										rel="noreferrer"
									>
										<strong>
											{area.grade} {zh ? '景区' : 'scenic area'}
										</strong>
										<small>
											{area.grade_official_name && area.grade_official_name !== area.name_zh && (
												<>{area.grade_official_name} · </>
											)}
											{t(language, official ? 'ratingSource' : 'ratingCompilation')}
											<ArrowUpRight size={12} />
										</small>
										<small>{area.grade_snapshot}</small>
									</a>
								)}
								{note ? (
									<p>
										{note.text}{' '}
										<a href={note.source} target="_blank" rel="noreferrer">
											{zh ? '资料' : 'Source'}
											<ArrowUpRight size={13} />
										</a>
									</p>
								) : intro ? (
									<p>{intro}</p>
								) : area[`description_${language}`] ? (
									<PlaceDescription area={area} language={language} />
								) : (
									<p>{nearbyLine(area, language)}</p>
								)}
								{!hasVerifiedPosition(area) && <p>{t(language, 'coordinatePending')}</p>}
								<div className="comparison-links">
									{guide && (
										<a href={guide.url} hrefLang={guide.language} target="_blank" rel="noreferrer">
											{guide.provider}
											{guide.isFallback && ' · ' + guide.language.toUpperCase()}
											<ArrowUpRight size={13} />
										</a>
									)}
									<a
										href={'?' + new URLSearchParams({ place: area.slug, lang: language })}
										onClick={(event) => {
											if (followsInPlace(event)) {
												onClose()
												followSiteLink(event)
											}
										}}
									>
										{t(language, 'viewDetails')}
										<ArrowRight size={14} />
									</a>
								</div>
							</article>
						)
					})}
				</div>
				{mapped.length > 1 && (
					<section className="comparison-distances">
						<h3>{zh ? '两地直线距离' : 'Straight-line distances'}</h3>
						{mapped.flatMap((first, i) =>
							mapped.slice(i + 1).map((second) => (
								<div key={first.slug + '/' + second.slug}>
									<span>
										{placeName(first, language)} · {placeName(second, language)}
									</span>
									<strong>{separationLabel(distanceKm(first, second), language)}</strong>
								</div>
							)),
						)}
						<p>
							{zh
								? '按已核实的地图标记估算，实际路程和入口位置可能不同。'
								: 'Estimates use verified map markers. Travel distances and entrances may differ.'}
						</p>
					</section>
				)}
			</div>
			<footer>
				{onMap && mapped.length > 1 && (
					<button className="text-button" onClick={onMap}>
						<MapPin size={16} />
						{t(language, 'mapResults')}
					</button>
				)}
				<button className="primary-button" onClick={onSave}>
					<ListPlus size={16} />
					{zh ? '加入清单' : 'Add to list'}
				</button>
			</footer>
		</dialog>
	)
}
