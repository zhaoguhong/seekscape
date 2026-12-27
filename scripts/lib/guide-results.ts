import { normalizeSearch } from '../../src/lib/search-normalize.ts'
import { themeGuideGroups } from '../../src/lib/theme-choice-search.ts'
import { themeLocations, type ThemeAtlas } from '../../src/lib/themes.ts'
import { lookupShard, type ExactNames, type GuideResult } from '../../src/lib/local-catalog.ts'

// Index the same curated answers as the theme search. Location qualifiers
// belong to individual members, including in cross-province selections.
export function guideResults(atlas: ThemeAtlas, names: ExactNames[]) {
	const queries: Record<string, number | number[]> = Object.create(null)
	const results: GuideResult[] = []
	// The small starter catalog already includes every published theme member.
	// Keep complete venue names for literal searches, including names that also
	// appear in theme titles. Never choose between two themes with one alias.
	const reserved = new Set<string>()
	const hasName = (word: string) => Object.hasOwn(names[lookupShard(word)], word)
	function indexTerm(word: string, index: number) {
		const previous = queries[word]
		if (previous === undefined) queries[word] = hasName(word) ? [index] : index
		else if (Array.isArray(previous)) {
			if (!previous.includes(index)) previous.push(index)
		} else if (previous !== index) queries[word] = [previous, index]
	}
	for (const theme of atlas.themes) {
		const index = results.length
		results.push({ theme: theme.id, title: theme.name, ids: theme.members })
		for (const word of Object.values(theme.name).map(normalizeSearch)) {
			if (!word) continue
			indexTerm(word, index)
			reserved.add(word)
		}
	}
	atlas.themes.forEach((theme, index) => {
		for (const word of (theme.aliases ?? []).map(normalizeSearch)) {
			if (word && !reserved.has(word)) indexTerm(word, index)
		}
	})
	for (const { guide, ids, terms } of themeGuideGroups()) {
		const theme = atlas.themes.find((t) => t.id === guide.themeId)!
		const matches = new Map<string, string[]>()
		function add(word: string, id: string) {
			if (!word || reserved.has(word) || hasName(word)) return
			const group = matches.get(word)
			if (!group) matches.set(word, [id])
			else if (!group.includes(id)) group.push(id)
		}
		for (const id of theme.members.filter((id) => ids.includes(id))) {
			for (const word of guide.terms) add(word, id)
			for (const location of themeLocations(atlas.places[id])) {
				for (const word of terms) {
					add(location + word, id)
					add(word + location, id)
					if (/^[a-z]/.test(location)) add(word + 'in' + location, id)
				}
			}
		}
		const groups = new Map<string, number>()
		for (const [word, ids] of matches) {
			const key = ids.join('/')
			if (!groups.has(key)) {
				groups.set(key, results.length)
				results.push({ theme: theme.id, title: theme.name, label: guide.name, ids })
			}
			// A phrase shared by two guides cannot determine a single selection.
			indexTerm(word, groups.get(key)!)
		}
	}
	return { queries, results }
}
