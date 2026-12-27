import { hasVerifiedPosition } from './geo.ts'
import type { SearchCenter } from './map-layout.ts'
import type { ScenicArea } from './place-types.ts'

// A failed renderer must never turn a national catalog into thousands of DOM
// nodes. Keep the current place, saved results and then the catalog's order.
export function fallbackPlaces(
	areas: readonly ScenicArea[],
	selected: ScenicArea | undefined,
	favorites: ReadonlySet<string>,
) {
	const limit = 40
	const saved: ScenicArea[] = [],
		others: ScenicArea[] = []
	const seen = new Set<string>()
	if (selected) {
		seen.add(selected.slug)
		if (hasVerifiedPosition(selected)) saved.push(selected)
	}
	let truncated = false
	let savedCount = selected && favorites.has(selected.slug) ? 1 : 0
	for (const area of areas) {
		if (seen.has(area.slug) || !hasVerifiedPosition(area)) continue
		const favorite = favorites.has(area.slug)
		if (favorite) savedCount++
		const group = favorite ? saved : others
		if (group.length < limit) {
			seen.add(area.slug)
			group.push(area)
		} else truncated = true
		if (saved.length + others.length > limit) truncated = true
		if (truncated && (saved.length >= limit || savedCount === favorites.size)) break
	}
	return { places: [...saved, ...others].slice(0, limit), truncated }
}

interface Point {
	x: number
	y: number
}
interface Pin extends Point {
	places: ScenicArea[]
}

// Cut the longitude circle at its largest empty arc so a pair on either
// side of the date line stays together. This north-up sketch is not a scale map.
export function fallbackPlot(places: readonly ScenicArea[], width: number, height: number, origin?: SearchCenter) {
	const pins: Pin[] = []
	if (!places.length || width < 80 || height < 60) return { pins }
	const extent = origin ? [origin, ...places] : places
	const longitudes = extent.map((p) => p.longitude).sort((a, b) => a - b)
	let west = longitudes[0],
		gap = west + 360 - longitudes[longitudes.length - 1]
	for (let i = 1; i < longitudes.length; i++) {
		const space = longitudes[i] - longitudes[i - 1]
		if (space > gap) {
			west = longitudes[i]
			gap = space
		}
	}
	const north = Math.max(...extent.map((p) => p.latitude))
	const south = Math.min(...extent.map((p) => p.latitude))
	const cos = Math.cos(((north + south) * Math.PI) / 360)
	const dx = Math.max(0, 360 - gap),
		dy = north - south
	const scale = Math.min((width - 52) / Math.max(dx * cos, 1e-8), (height - 52) / Math.max(dy, 1e-8))
	function project(place: Pick<ScenicArea, 'longitude' | 'latitude'>) {
		const lng = place.longitude < west ? place.longitude + 360 : place.longitude
		const x = width / 2 + (lng - west - dx / 2) * cos * scale
		const y = height / 2 + (north - place.latitude - dy / 2) * scale
		return { x, y }
	}
	for (const place of places) {
		const { x, y } = project(place)
		// Keep each 44px target on a real point. A crowded target opens a
		// chooser for all its places instead of hiding one behind another.
		const pin = pins.find((item) => Math.abs(x - item.x) < 46 && Math.abs(y - item.y) < 46)
		if (pin) pin.places.push(place)
		else pins.push({ x, y, places: [place] })
	}
	return { pins, center: origin && project(origin) }
}

export function pinLabels(pins: Pin[], names: string[], width: number, height: number, center?: Point) {
	const points = center ? [center, ...pins] : pins
	const occupied = points.map(({ x, y }) => ({ left: x - 17, right: x + 17, top: y - 17, bottom: y + 17 }))
	return pins.map(({ x, y }, i) => {
		const w = Math.min(width - 8, 148, 16 + [...names[i]].reduce((n, c) => n + (c.charCodeAt(0) > 255 ? 13 : 8), 0))
		const centered = Math.max(4, Math.min(x - w / 2, width - w - 4))
		for (const [left, top] of [
			[x + 18, y - 12],
			[x - w - 18, y - 12],
			[centered, y + 18],
			[centered, y - 42],
		]) {
			const right = left + w,
				bottom = top + 24
			if (left < 0 || right > width || top < 0 || bottom > height) continue
			if (occupied.some((r) => left < r.right && right > r.left && top < r.bottom && bottom > r.top)) continue
			occupied.push({ left, right, top, bottom })
			return { left: left - x + 22, top: top - y + 22, width: w, hidden: false }
		}
		const top = y < height / 2 ? Math.min(40, height - y - 2) : Math.max(-20, 22 - y)
		return { left: centered - x + 22, top, width: w, hidden: true }
	})
}
