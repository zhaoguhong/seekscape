import { isTravelPlace } from '../../src/lib/discovery.ts'
import { hasVerifiedPosition } from '../../src/lib/geo.ts'
import { regionalOutings } from '../../src/lib/nearby-discovery.ts'
import { activities, matchesActivity, type Activity } from '../../src/lib/place-activity.ts'
import { getCategories } from '../../src/lib/place-filters.ts'
import type { PlaceCategory, ScenicArea } from '../../src/lib/place-types.ts'

const categories: PlaceCategory[] = ['museum', 'park', 'mountain', 'water', 'religious']
const keys = Object.keys(activities) as Activity[]

// Unqualified searches can show a few real, complete source rows before the
// visitor chooses a city. Use the same selection rule as a regional search.
export function interestExamples(places: ScenicArea[]) {
	const eligible = places.filter((p) => !p.country_codes?.length && isTravelPlace(p) && hasVerifiedPosition(p))
	const samples = new Map<PlaceCategory | Activity, ScenicArea[]>()
	for (const category of categories) {
		const rows = eligible.filter((p) => getCategories(p).includes(category))
		samples.set(category, regionalOutings(rows, 'zh', true, category).select(undefined, 24))
	}
	for (const activity of keys) {
		const rows = eligible.filter((p) => matchesActivity(p, activity))
		samples.set(activity, regionalOutings(rows, 'zh', true, '', true).select(undefined, 24))
	}
	// Trails are records, not recommended excursions. Keep their caution and
	// show a small set with a recorded trail name from distinct localities.
	const seen = new Set<string>()
	const trails = eligible.filter((p) => {
		if (
			!getCategories(p).includes('hiking') ||
			!p.city_zh ||
			seen.has(p.city_zh) ||
			p.trail_kind === 'segment' ||
			['no', 'private'].includes(p.access ?? '') ||
			!/古道|步道|[径徑]/.test(p.name_zh)
		)
			return false
		seen.add(p.city_zh)
		return true
	})
	samples.set('hiking', trails.slice(0, 8))
	return samples
}
