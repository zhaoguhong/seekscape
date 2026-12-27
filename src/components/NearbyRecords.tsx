import { ChevronDown } from 'lucide-react'
import type { ReactNode } from 'react'
import { coordinateSourceLabel, t, type Language } from '../lib/i18n.ts'
import { distanceKm, getCategories, placeName, subtypeName, type ScenicArea } from '../lib/scenic.ts'
import { separationLabel } from '../lib/place-selection.ts'
import './NearbyRecords.css'

export default function NearbyRecords({
	main,
	others,
	language,
	favorites,
	renderCard,
}: {
	main: ScenicArea
	others: ScenicArea[]
	language: Language
	favorites: Set<string>
	renderCard: (place: ScenicArea, record: string) => ReactNode
}) {
	const zh = language === 'zh'
	const saved = others.some((p) => favorites.has(p.slug))
	const distance = distanceKm(main, others[0])
	const apart =
		distance < 0.0005
			? zh
				? '标记重合'
				: 'Same map point'
			: zh
				? '标记相距约 ' + separationLabel(distance, language)
				: 'Pins about ' + separationLabel(distance, language) + ' apart'
	const count = others.length
	function card(place: ScenicArea) {
		const type = subtypeName(place, language) || t(language, getCategories(place)[0])
		return renderCard(place, type + ' · ' + coordinateSourceLabel(place.coordinate_source, language))
	}
	return (
		<div className="record-group">
			{card(main)}
			<details className="nearby-records">
				<summary
					onClick={(event) => {
						// Only scroll on deliberate disclosure. Back may reopen this group
						// while restoring an exact scroll position and keyboard focus.
						const details = event.currentTarget.closest('details')
						requestAnimationFrame(() => {
							if (details?.open) details.querySelector('.area-card')?.scrollIntoView({ block: 'nearest' })
						})
					}}
				>
					<span className="sr-only">{placeName(main, language)} · </span>
					{zh
						? '附近另有 ' + count + ' 条同名记录'
						: count === 1
							? '1 nearby record with this name'
							: count + ' nearby records with this name'}
					{count === 1 && ' · ' + apart}
					{saved && (zh ? ' · 已收藏' : ' · Saved')}
					<ChevronDown aria-hidden="true" size={14} />
				</summary>
				{others.map(card)}
			</details>
		</div>
	)
}
