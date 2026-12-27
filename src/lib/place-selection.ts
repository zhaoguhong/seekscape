import { distanceKm, hasVerifiedPosition } from './geo.ts'
import type { ScenicArea } from './place-types.ts'
import { editCollectionMembers, hasCollectionName, newCollectionId } from './saved-collections.ts'
import { MAX_COLLECTIONS, type SavedPlans } from './saved-plans.ts'

// This is the widest separation, independent of travel order. Do not
// understate it by silently dropping stops that still need coordinate review.
export function widestSeparation(places: readonly ScenicArea[]) {
	if (!places.every(hasVerifiedPosition)) return
	let widest: { from: ScenicArea; to: ScenicArea; km: number } | undefined
	for (let i = 0; i < places.length; i++) {
		for (let j = i + 1; j < places.length; j++) {
			const from = places[i],
				to = places[j]
			const km = distanceKm(from, to)
			if (!widest || km > widest.km) widest = { from, to, km }
		}
	}
	return widest
}

export function separationLabel(km: number, language: 'zh' | 'en') {
	const unit = km < 1 ? (language === 'zh' ? ' 米' : ' m') : language === 'zh' ? ' 公里' : ' km'
	return (
		(km < 1
			? Math.round(km * 1000)
			: km.toLocaleString(language === 'zh' ? 'zh-CN' : 'en', { maximumFractionDigits: 1 })) + unit
	)
}

// Never merge by display name. A list may have been renamed or removed in a
// second tab while the picker was open.
export function addSelection(plans: SavedPlans, favorites: Set<string>, ids: string[], target: string, name: string) {
	const selected = [...new Set(ids)]
	if (!selected.length) return
	const id = target || newCollectionId()
	if (target) {
		if (!plans.collections.some((item) => item.id === target)) return
	} else {
		name = name.trim()
		if (!name || name.length > 80 || plans.collections.length >= MAX_COLLECTIONS || hasCollectionName(plans, name))
			return
		plans = { ...plans, collections: [...plans.collections, { id, name }] }
	}
	const next = new Set([...favorites, ...selected])
	const changes = new Map(selected.map((slug) => [slug, true]))
	return { id, plans: editCollectionMembers(plans, next, id, changes) }
}
