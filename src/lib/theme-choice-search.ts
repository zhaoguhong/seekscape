import { normalizeSearch } from './search-normalize.ts'
import { themeChoices } from './theme-choices.ts'
import type { ThemeGuide, ThemeText } from './themes.ts'

// A landscape can be a more natural qualifier than its administrative city.
// City, province and country qualifiers are handled per place in searchThemes.
const landmarks: Record<string, string[]> = {
	'suzhou-gardens': ['苏州园林', 'Suzhou gardens'],
	'west-lake-ten': ['西湖', '西湖十景', 'West Lake'],
	'guilin-hills': ['漓江', 'Li River'],
	'shanxi-timber': ['山西古建', '山西古建筑'],
	'yellow-river': ['黄河', 'Yellow River'],
	'water-towns': ['江南', '江南水乡', 'Jiangnan'],
	'silk-corridor': ['丝路', '丝绸之路', 'Silk Road'],
}

// Only use a shorter label if it describes the entire selection.
const aliases: Record<string, string[]> = {
	看假山: ['假山', 'rockery'],
	看水景: ['水景'],
	五台县的两座唐殿: ['唐殿', '看唐殿', '唐代木构', 'Tang halls'],
	殿檐与木塔的斗拱: ['斗拱', '看斗拱', 'dougong'],
	城外的两座石桥: ['石桥', '看石桥', '石梁桥', 'stone bridges'],
	长安的两座唐塔: ['唐塔', '看唐塔', 'Tang pagodas'],
	蜿蜒的河湾: ['河湾', '看河湾'],
}

export function themeGuideGroups() {
	const groups: { guide: ThemeGuide; ids: string[]; terms: string[] }[] = []
	function add(themeId: string, ids: string[], name: ThemeGuide['name'], extra = aliases[name.zh] ?? []) {
		const terms = [name.zh, name.en, ...extra].map(normalizeSearch)
		const labels = new Set(terms)
		for (const place of landmarks[themeId] ?? []) {
			const key = normalizeSearch(place)
			for (const term of terms) {
				labels.add(key + term)
				labels.add(term + key)
				if (/^[a-z]/.test(key)) labels.add(term + 'at' + key)
			}
		}
		groups.push({ guide: { themeId, name, terms: [...labels] }, ids, terms })
	}
	for (const [themeId, { choices }] of Object.entries(themeChoices)) {
		for (const { name, ids } of choices) add(themeId, ids, name)
	}
	// “赏荷观鱼” groups two different scenes. A single activity must not select both.
	add('west-lake-ten', ['osm-w975710351'], { zh: '赏荷', en: 'Lotus blossoms' }, ['看荷花', '荷花', 'lotus'])
	add('west-lake-ten', ['osm-w975340430'], { zh: '观鱼', en: 'Carp' }, ['看鱼'])
	return groups
}

export function withThemeChoices(notes: ThemeText): ThemeText {
	const result = { ...notes }
	for (const { ids, guide } of themeGuideGroups()) {
		for (const id of ids) {
			const note = result[id]
			if (note) result[id] = [note[0], note[1], [...(note[2] ?? []), guide]]
		}
	}
	return result
}
