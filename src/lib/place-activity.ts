import type { Language } from './i18n.ts'
import type { ScenicArea } from './place-types.ts'
import { coastalCandidate, recordedBeach } from './beaches.ts'
import { hasVerifiedPosition } from './geo.ts'
import coast from '../../data-snapshot/static/coast-search-audit.json' with { type: 'json' }

const coastalPositions: Record<string, number[]> = coast.positions

// These narrower searches have no one-to-one equivalent in the published
// categories. Match recorded feature types and names, never access or routes.
export const activities = {
	coast: { zh: '看海', en: 'Coastal beaches', label: { zh: '沿海沙滩与浴场', en: 'Coastal beaches' } },
	beach: { zh: '沙滩', en: 'Beaches', label: { zh: '沙滩与浴场', en: 'Beaches and bathing areas' } },
	garden: { zh: '逛园林', en: 'Gardens', label: { zh: '园林与庭院', en: 'Gardens' } },
	town: { zh: '逛古镇', en: 'Historic towns', label: { zh: '古城与古镇', en: 'Historic towns' } },
}
export type Activity = keyof typeof activities
export function activityFor(topic: string): Activity | undefined {
	return topic === 'coast' || topic === 'garden' || topic === 'town' ? topic : undefined
}
export function activityQuery(activity: Activity, language: Language) {
	return activities[activity][language]
}
export function matchesActivity(area: ScenicArea, activity: Activity) {
	const name = area.name_zh
	switch (activity) {
		case 'coast': {
			const point = coastalPositions[area.slug]
			return (
				!!point &&
				point[0] === area.longitude &&
				point[1] === area.latitude &&
				!area.duplicate_of &&
				hasVerifiedPosition(area) &&
				coastalCandidate(area)
			)
		}
		case 'beach':
			return recordedBeach(area)
		case 'garden':
			return area.subtype === 'garden' || /[园園]林|花[园園]|庭[园園院]|植物[园園]/.test(name)
		case 'town':
			return /(?:古[镇鎮城乡鄉村]|老[镇鎮城街]|[历歷]史街[区區])(?:(?:旅游|旅遊|风景|風景)?(?:景区|景區|区|區))?$/.test(
				name,
			)
	}
}
