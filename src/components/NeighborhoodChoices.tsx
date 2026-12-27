import { neighborhoodLabel, type NeighborhoodOptions } from '../lib/destination-search.ts'
import { locationWithDistrict, placeName, type ScenicArea } from '../lib/scenic.ts'
import type { Language } from '../lib/i18n.ts'

export default function NeighborhoodChoices({
	centers,
	options,
	language,
	onChoose,
	regional,
	term,
}: {
	regional?: boolean
	term: string
	centers: ScenicArea[]
	options: NeighborhoodOptions
	language: Language
	onChoose: (place: ScenicArea) => void
}) {
	if (!centers.length) return null
	const name = placeName(centers[0], language)
	if (!regional && centers.length === 1)
		return (
			<button
				type="button"
				className="search-around"
				data-search-around={centers[0].slug}
				onClick={() => onChoose(centers[0])}
			>
				{neighborhoodLabel(name, language, options)} →
			</button>
		)
	return (
		<div className="neighborhood-choices">
			<strong>
				{regional
					? language === 'zh'
						? '选一个地标，看它附近的去处'
						: 'Choose a landmark to explore nearby'
					: language === 'zh'
						? '想看哪个“' + term + '”附近？'
						: 'Which ' + term + ' do you mean?'}
				{options.radius && ' · ' + options.radius + ' km'}
			</strong>
			{centers.map((place) => (
				<button
					key={place.slug}
					type="button"
					data-disambiguate
					data-search-around={place.slug}
					onClick={() => onChoose(place)}
				>
					{regional ? placeName(place, language) : locationWithDistrict(place, language)}{' '}
					<span aria-hidden="true">→</span>
				</button>
			))}
		</div>
	)
}
