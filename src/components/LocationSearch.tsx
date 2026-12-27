import { LocateFixed } from 'lucide-react'
import { useLocationRequest } from '../hooks/useLocationRequest.ts'
import { t, type Language } from '../lib/i18n.ts'
import type { NearbyView } from '../lib/nearby-discovery.ts'
import type { NeighborhoodOptions } from '../lib/destination-search.ts'
import './LocationSearch.css'

interface Props {
	options: NeighborhoodOptions
	language: Language
	onLocated: (point: NearbyView) => void
	onChooseCity: () => void
}

export default function LocationSearch({ language, options, onLocated, onChooseCity }: Props) {
	const { locate, cancel, status } = useLocationRequest((point) => onLocated({ ...options, ...point }))
	const zh = language === 'zh'
	const { interest, radius } = options
	const type =
		interest === 'park'
			? zh
				? '公园'
				: 'Parks'
			: interest && t(language, interest === 'museum' ? 'museumIntent' : interest)
	return (
		<div className="location-search">
			<button
				type="button"
				className="primary-button"
				data-search-here
				data-disambiguate
				onClick={locate}
				disabled={status === 'locating'}
				aria-busy={status === 'locating'}
			>
				<LocateFixed size={16} />
				{[t(language, 'findNearby'), type, radius && radius + ' km'].filter(Boolean).join(' · ')}
			</button>
			<p role="status">
				{status === 'idle'
					? zh
						? '点上方按钮获取一次位置。也可以搜「杭州西湖附近」，从地标开始找。'
						: 'Use your location once, or try “Near the Bund” to start from a landmark.'
					: t(language, status)}
			</p>
			<button
				type="button"
				className="text-button"
				onClick={() => {
					cancel()
					onChooseCity()
				}}
			>
				{zh ? '选城市或地区' : 'Choose a city or region'}
			</button>
		</div>
	)
}
