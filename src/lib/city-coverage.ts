import type { Destination } from './destination-search.ts'
import { isTravelPlace } from './discovery.ts'
import type { LocalDirectory } from './local-catalog.ts'
import { activities, matchesActivity, type Activity } from './place-activity.ts'
import { getCategories } from './place-filters.ts'
import { SCENIC_GRADES, type PlaceCategory, type ScenicArea, type ScenicGrade } from './place-types.ts'
import { getRegion, REGIONS } from './regions.ts'

export type TravelCounts = Partial<Record<PlaceCategory | Activity | ScenicGrade, number>>
const activityKeys = Object.keys(activities) as Activity[]

// Count only published travel destinations. A saved detail may still show
// up in a personal result, but should not inflate the public city count.
export function countTravelPlaces(places: ScenicArea[]) {
	const counts: TravelCounts = {}
	function add(key: keyof TravelCounts) {
		counts[key] = (counts[key] ?? 0) + 1
	}
	for (const place of places) {
		if (!isTravelPlace(place)) continue
		for (const category of new Set(getCategories(place))) add(category)
		if (place.grade) add(place.grade)
		for (const key of activityKeys) if (matchesActivity(place, key)) add(key)
	}
	return counts
}

export function cityCoverage(
	directory: LocalDirectory | undefined,
	category?: PlaceCategory,
	activity?: Activity,
	grade?: string,
) {
	if (!directory || [category, activity, grade].filter(Boolean).length !== 1) return
	const key = activity || category || SCENIC_GRADES.find((g) => g === grade)
	if (!key) return
	const totals = new Map<string, number>()
	const cityTotals = new Map<string, number>()
	const matches: { place: Destination; count: number }[] = []
	for (const { id, name_zh } of REGIONS) {
		let total = 0
		for (const row of directory.regions[id] ?? []) {
			if (!row.travel) return // An older directory cannot provide a reliable count.
			const count = row.travel[key] ?? 0
			total += count
			if (row.city) cityTotals.set(id + '/' + row.city, count)
			if (count && row.city && row.city !== name_zh)
				matches.push({ place: { region: id, city: row.city, en: row.en }, count })
		}
		totals.set(id, total)
		if (total && name_zh.endsWith('市'))
			matches.push({ place: { region: id, city: '', en: getRegion(id)!.name_en }, count: total })
	}
	const featured: Destination[] = []
	const seen = new Set<string>()
	for (const { place } of matches.sort((a, b) => b.count - a.count)) {
		if (seen.has(place.region)) continue
		seen.add(place.region)
		featured.push(place)
		if (featured.length === 8) break
	}
	return {
		featured,
		count(place: Destination) {
			if (place.district || !place.region) return
			return place.city ? cityTotals.get(place.region + '/' + place.city) : totals.get(place.region)
		},
	}
}
