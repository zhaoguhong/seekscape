import { hasVerifiedPosition } from './geo.ts'
import type { ScenicArea } from './place-types.ts'

export const pointLayers = ['selected-point', 'named-points', 'clusters', 'scenic-points']
interface Hit {
	layer: { id: string }
	properties: { slug?: unknown; count?: unknown } | null
}

function isGroup(hit: Hit) {
	return hit.layer.id === 'clusters' || Number(hit.properties?.count) > 1
}

// A marker can appear in the selected layer, its original source and more
// than one tile. Group representatives must zoom, never open as single places.
export function resolveMapHit<T extends Hit>(direct: T[], nearby: () => { feature: T; distance: number }[]) {
	let hits = direct.filter((feature) => pointLayers.includes(feature.layer.id))
	if (!hits.length && direct.length) hits = [direct[0]] // A name alone is unambiguous.
	if (!hits.length) {
		const sorted = nearby().sort((a, b) => a.distance - b.distance)
		// Keep the nearest marker for a near miss, including ties within two pixels.
		hits = sorted.filter((hit) => hit.distance <= sorted[0].distance + 2).map((hit) => hit.feature)
	}
	if (!hits.length) return
	if (isGroup(hits[0])) return { kind: 'group' as const, feature: hits[0] }
	const slugs = new Set<string>()
	for (const hit of hits) {
		const slug = hit.properties?.slug
		if (typeof slug === 'string' && !isGroup(hit)) slugs.add(slug)
	}
	if (slugs.size) return { kind: 'places' as const, slugs: [...slugs] }
}

// Resolve the small set of overlapping markers only on demand. The selected
// layer may contain a place outside the list currently displayed on the map.
export function overlapPlaces(slugs: string[], areas: ScenicArea[], selected?: ScenicArea) {
	const wanted = new Set(slugs)
	const matches = new Map<string, ScenicArea>()
	if (selected && wanted.has(selected.slug) && hasVerifiedPosition(selected)) matches.set(selected.slug, selected)
	for (const area of areas) {
		if (matches.size === wanted.size) break
		if (wanted.has(area.slug) && !matches.has(area.slug) && hasVerifiedPosition(area)) matches.set(area.slug, area)
	}
	return slugs.map((slug) => matches.get(slug)).filter((area) => area !== undefined)
}
