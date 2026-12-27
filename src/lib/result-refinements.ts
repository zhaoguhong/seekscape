import { getCategories } from './place-filters.ts'
import type { ScenicArea } from './place-types.ts'
import { getRegion, placeRegion, regionName } from './regions.ts'
import { t, type Language } from './i18n.ts'
import type { ExplorerSnapshot } from './navigation.ts'

export type Refinement = 'province' | 'city' | 'district' | 'category' | 'grade'
export type ResultScope = Pick<ExplorerSnapshot, Refinement>
type Option = { value: string; label: string; count: number }
export type RefinementList = { field: Refinement; name: string; options: Option[] }

const labels = {
	zh: { province: '按地区', city: '按城市', district: '按区县', category: '按类型', grade: '按评级' },
	en: { province: 'Region', city: 'City', district: 'District', category: 'Type', grade: 'A rating' },
}

// Use the full matching set before choosing highlights or paginating. A
// missing district stays unknown, even if a nearby site has a district.
export function resultRefinements(places: ScenicArea[], scope: ResultScope, language: Language): RefinementList[] {
	const locations = new Map<string, Option>(),
		categories = new Map<string, Option>(),
		grades = new Map<string, Option>()
	const municipality = getRegion(scope.province)?.name_zh.endsWith('市')
	const location = scope.district
		? undefined
		: scope.city || municipality
			? 'district'
			: scope.province
				? 'city'
				: 'province'
	const en = language === 'en'
	function add(options: Map<string, Option>, key: string, label: string) {
		const row = options.get(key)
		if (row) row.count++
		else options.set(key, { value: key, label, count: 1 })
	}
	for (const p of places) {
		if (location === 'province') {
			const region = placeRegion(p)
			if (region) add(locations, region.id, regionName(region, language))
		} else if (location === 'city' && p.city_zh) {
			add(locations, p.city_zh, (en && p.city_en) || p.city_zh)
		} else if (location === 'district' && p.district_zh && p.district_zh !== p.city_zh) {
			add(locations, p.district_zh, (en && p.district_en) || p.district_zh)
		}
		if (!scope.category) for (const category of getCategories(p)) add(categories, category, t(language, category))
		if (p.grade && !scope.grade) add(grades, p.grade, p.grade)
	}
	const facets: RefinementList[] = []
	function include(field: Refinement, rows: Map<string, Option>) {
		const options = [...rows.values()].filter((option) => option.count < places.length)
		if (!options.length) return
		options.sort((a, b) =>
			field === 'grade'
				? b.value.localeCompare(a.value)
				: b.count - a.count || a.label.localeCompare(b.label, language),
		)
		facets.push({ field, name: labels[language][field], options })
	}
	if (location) include(location, locations)
	include('category', categories)
	include('grade', grades)
	return facets
}
