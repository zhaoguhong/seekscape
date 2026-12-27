import { isTravelPlace } from './discovery.ts'
import { lookupShard, previewFromCard, type ExactNames } from './local-catalog.ts'
import { normalizedPlaceNames, normalizeSearch, titleAfterLocation } from './search-normalize.ts'
import { getCategories, matchesGrade, sortSearchResults, type PlaceCategory, type ScenicArea } from './scenic.ts'

// Keep one shard across successive keystrokes. Two letters alone would put
// thousands of unrelated pinyin names starting with sh or xi in a single file.
export const suggestionShardCount = 192
export const suggestionFile = (shard: number) => 'local/v2/suggest-' + shard + '.json'
// A leading space cannot occur in a normalized name. It marks a literal
// substring, which must rank below a real prefix or recorded alias.
const fragment = ' '
function prefix(key: string) {
	if (/^[a-z]/.test(key)) return key.length >= 4 ? key.slice(0, 4) : ''
	const chars = [...key]
	return chars.length >= 2 ? chars[0] + chars[1] : ''
}

export function suggestionShard(key: string) {
	const start = prefix(key.trimStart())
	return start ? lookupShard(start, suggestionShardCount) : undefined
}

// Only the compact preview is limited to visitor destinations. All published
// names and IDs remain available in the exact index and full search.
export function suggestionNames(area: ScenicArea) {
	const names = new Set<string>()
	if (!isTravelPlace(area)) return names
	for (const key of normalizedPlaceNames(area).split('\0')) if (prefix(key)) names.add(key)
	// Preserve literal phrases inside a title (e.g. Broken Bridge in
	// Lingering Snow on Broken Bridge). Never turn a single generic noun like
	// Museum into another alias or split transliterations into syllables.
	if (area.name_en_source !== 'transliteration' && normalizeSearch(area.name_en) !== normalizeSearch(area.pinyin)) {
		for (const match of area.name_en.matchAll(/[ (](?=[A-Z][a-z]+ [A-Z])/g)) {
			const key = normalizeSearch(area.name_en.slice(match.index + 1))
			if (prefix(key)) names.add(fragment + key)
		}
	}
	const title = normalizeSearch(area.name_zh).match(/^[国省市县]立(.{3,})$/u)?.[1]
	if (title && prefix(title)) names.add(fragment + title)
	const local = titleAfterLocation(area)
	if (local && prefix(local) && !names.has(local)) names.add(fragment + local)
	return names
}

// One missing, extra or mistyped character in a complete name. Requiring the
// same prefix rules out both unrelated hash collisions and weak short guesses.
const correctable = /^(?:[\u3400-\u9fff]{3,}|[a-z]{6,})$/
function similarName(query: string, name: string) {
	if (Math.abs(query.length - name.length) > 1 || Math.max(query.length, name.length) < 4 || !correctable.test(name))
		return false
	let i = 0
	while (i < query.length && query[i] === name[i]) i++
	return query.slice(i + Number(query.length >= name.length)) === name.slice(i + Number(name.length >= query.length))
}

export function suggestPlaces(names: ExactNames, term: string, category?: PlaceCategory, grade = '') {
	const query = normalizeSearch(term)
	const start = prefix(query)
	const direct = new Map<string, ScenicArea>()
	const similar = new Map<string, ScenicArea>()
	const correction = correctable.test(query)
	if (start)
		for (const [name, cards] of Object.entries(names)) {
			const partial = name.startsWith(fragment)
			const key = partial ? name.slice(1) : name
			if (!key.startsWith(start)) continue
			const matched = key.startsWith(query)
			if (!matched && (partial || !correction || direct.size || !similarName(query, key))) continue
			const results = matched ? direct : similar
			for (const card of cards) {
				const area = results.get(card[0]) ?? previewFromCard(card)
				if ((category && !getCategories(area).includes(category)) || !matchesGrade(area, grade)) continue
				// Cards omit pinyin and aliases. Restore the matching key for the same
				// relevance calculation as full search, without promoting a substring.
				if (!partial) (area.aliases ??= []).push(key)
				results.set(area.slug, area)
			}
		}
	const approximate = !direct.size && !!similar.size
	const areas = sortSearchResults([...(approximate ? similar : direct).values()], term)
		.slice(0, 5)
		.map(({ aliases, ...area }) => area)
	return { areas, approximate }
}
