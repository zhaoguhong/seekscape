import { useEffect, useState } from 'react'
import { useNameSuggestions } from '../hooks/useNameSuggestions.ts'
import type { Language } from '../lib/i18n.ts'
import type { ExplorerSnapshot } from '../lib/navigation.ts'
import { groupNearbyNames } from '../lib/home-search.ts'
import { matchingCities, type LocalDirectory } from '../lib/local-catalog.ts'
import { getRegion, placeRegion, regionName } from '../lib/regions.ts'
import { getScope, locationWithDistrict, matchesExactSearchName, placeName } from '../lib/scenic.ts'

interface Props extends Pick<ExplorerSnapshot, 'province' | 'city' | 'district' | 'category' | 'grade' | 'scope'> {
	term: string
	language: Language
	onSearch: (name: string) => void
	onOpen: (slug: string) => void
	directory?: LocalDirectory
	onCity: (place: { region: string; city: string }) => void
}

// Give literal matches time to arrive. Replacing the query requires a click,
// and all existing controls still apply to the suggested spelling.
export default function ExplorerSuggestions({
	term,
	language,
	onSearch,
	onOpen,
	directory,
	onCity,
	province,
	city,
	district,
	category,
	grade,
	scope,
}: Props) {
	const [confirmed, setConfirmed] = useState('')
	useEffect(() => {
		const timer = setTimeout(() => setConfirmed(term), 220)
		return () => clearTimeout(timer)
	}, [term])
	const { areas, approximate } = useNameSuggestions(term, confirmed === term, category || undefined, grade)
	const scoped = scope ? areas.filter((area) => getScope(area) === scope) : areas
	const local = scoped.filter(
		(area) =>
			(!province || placeRegion(area)?.id === province) &&
			(!city || area.city_zh === city) &&
			(!district || area.district_zh === district),
	)
	// Keep spelling suggestions within the visitor's filters. An exact name
	// elsewhere is a separate, explicit link, never an automatic scope change.
	const elsewhere = !local.length && !approximate && !!(province || city || district)
	const candidates = elsewhere ? scoped.filter((area) => matchesExactSearchName(area, term)) : local
	const seen = new Set<string>()
	const options = groupNearbyNames(candidates)
		.primary.filter((area) => {
			const name = placeName(area, language)
			const key = elsewhere ? name + '/' + locationWithDistrict(area, language) : name
			if (seen.has(key) || (!elsewhere && name === term)) return false
			seen.add(key)
			return true
		})
		.slice(0, 3)
	if (!options.length) {
		if (!elsewhere || !directory || confirmed !== term) return null
		const cities = matchingCities(directory, term)
			.filter((row) => (province && row.region !== province) || (city && row.city !== city))
			.slice(0, 3)
		if (!cities.length) return null
		return (
			<div className="search-destinations search-other-city">
				{cities.map((row) => {
					const name = language === 'zh' ? row.city : row.en || row.city
					const label = cities.length > 1 ? name + ' · ' + regionName(getRegion(row.region)!, language) : name
					return (
						<button type="button" key={row.file} onClick={() => onCity(row)}>
							{language === 'zh' ? '在' + label + '搜索' : 'Search in ' + label} <span aria-hidden="true">→</span>
						</button>
					)
				})}
			</div>
		)
	}
	return (
		<div className={`search-destinations ${elsewhere ? 'search-elsewhere' : 'search-corrections'}`}>
			<strong>
				{elsewhere
					? language === 'zh'
						? '其他地区有同名地点'
						: 'Matching names in other areas'
					: approximate
						? language === 'zh'
							? '你是不是想找'
							: 'Did you mean…'
						: language === 'zh'
							? '试试完整名称'
							: 'Try the full name'}
			</strong>
			{options.map((area) => (
				<button
					type="button"
					key={area.slug}
					onClick={() => (elsewhere ? onOpen(area.slug) : onSearch(placeName(area, language)))}
				>
					<span>
						{placeName(area, language)} <small>{locationWithDistrict(area, language)}</small>
					</span>
					<span aria-hidden="true">→</span>
				</button>
			))}
		</div>
	)
}
