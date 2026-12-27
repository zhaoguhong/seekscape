import { distanceKm, hasVerifiedPosition } from './geo.ts'
import { getScope } from './place-filters.ts'
import type { ScenicArea } from './place-types.ts'
import { normalizeSearch } from './search-normalize.ts'

// Neighbouring labels can describe different entrances or branches. Group
// only for display, keeping every ID, grade, saved state and marker separate.
export function groupNearbyNames(places: ScenicArea[], context: 'suggestions' | 'results' = 'suggestions') {
	const primary: ScenicArea[] = [],
		more: ScenicArea[] = []
	const siblings = new Map<string, ScenicArea[]>()
	const byName = new Map<string, ScenicArea[]>()
	for (const place of places) {
		if (!place.city_zh || !hasVerifiedPosition(place) || getScope(place) === 'trail') {
			primary.push(place)
			continue
		}
		const key = [place.province_zh, place.city_zh, normalizeSearch(place.name_zh)].join('/')
		const possible = byName.get(key)
		const close = possible?.find((other) => {
			if (other.district_zh && place.district_zh && other.district_zh !== place.district_zh) return false
			if (place.grade && place.grade !== other.grade) return false
			const crossSource = other.coordinate_source !== place.coordinate_source
			const pointAndShape =
				(/^osm-n\d+$/.test(place.slug) && /^osm-[wr]\d+$/.test(other.slug)) ||
				(/^osm-n\d+$/.test(other.slug) && /^osm-[wr]\d+$/.test(place.slug))
			if (!crossSource && !pointAndShape) return false
			return distanceKm(other, place) <= (crossSource && context === 'suggestions' ? 0.75 : 0.1)
		})
		if (close) {
			more.push(place)
			const group = siblings.get(close.slug)
			if (group) group.push(place)
			else siblings.set(close.slug, [place])
		} else {
			primary.push(place)
			if (possible) possible.push(place)
			else byName.set(key, [place])
		}
	}
	return { primary, more, siblings }
}
