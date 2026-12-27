import { loadDataset } from './datasets.ts'
import type { ThemeMembership } from './themes.ts'

function checkMemberships(rows: ThemeMembership[]) {
	if (
		!Array.isArray(rows) ||
		!rows.length ||
		!rows.every(
			(row) =>
				row &&
				typeof row.id === 'string' &&
				row.id &&
				typeof row.name?.zh === 'string' &&
				typeof row.name.en === 'string' &&
				Array.isArray(row.members) &&
				row.members.length &&
				row.members.every((id) => typeof id === 'string' && id) &&
				new Set(row.members).size === row.members.length,
		) ||
		new Set(rows.map((row) => row.id)).size !== rows.length
	) {
		throw Error('Invalid theme memberships')
	}
	return rows
}

let membershipRequest: Promise<ThemeMembership[]> | undefined
export function loadMemberships() {
	membershipRequest ??= loadDataset('theme-memberships.json', undefined, checkMemberships).catch((error) => {
		membershipRequest = undefined
		throw error
	})
	return membershipRequest
}

// Count only the IDs the visitor actually marked. The next link is a reading
// position in the published list, independent of the order of the visits.
export function visitedThemes(themes: readonly ThemeMembership[], visits: readonly string[]) {
	const marked = new Set(visits)
	return themes.flatMap((theme) => {
		const count = theme.members.filter((id) => marked.has(id)).length
		if (!count) return []
		const next = theme.members.findIndex((id) => !marked.has(id))
		return [{ theme, count, next }]
	})
}
