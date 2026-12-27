import type { ScenicArea } from './place-types.ts'

// A beach can also border a lake or river. This predicate identifies the
// recorded feature only. Coastal searches additionally check a frozen review.
export function recordedBeach(area: ScenicArea) {
	if (area.source_id === 'overture' && !area.has_guide) return false
	return area.subtype === 'beach' || /海[滨濱]浴[场場]|海水浴[场場]$|[沙海][滩灘]$/.test(area.name_zh)
}

export function coastalCandidate(area: ScenicArea) {
	return recordedBeach(area) && !/人工|[湖河江溪池潭库庫]|水上[乐樂][园園]/.test(area.name_zh)
}
