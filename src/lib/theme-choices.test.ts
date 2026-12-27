import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { themeChoices } from './theme-choices.ts'
import type { ThemeAtlas } from './themes.ts'

const atlas: ThemeAtlas = JSON.parse(
	readFileSync(new URL('../../public/data/theme-atlas.json', import.meta.url), 'utf8'),
)

test('each bilingual question offers distinct subsets in the published theme order', () => {
	for (const [id, { question, choices }] of Object.entries(themeChoices)) {
		const theme = atlas.themes.find((row) => row.id === id)
		assert.ok(theme, id)
		assert.ok(choices.length >= 2 && choices.length <= 4, id)
		assert.match(question.zh, /\p{Script=Han}.*？$/u, id)
		assert.match(question.en, /[A-Za-z].*\?$/, id)
		for (const language of ['zh', 'en'] as const) {
			const labels = choices.map((row) => row.name[language].trim())
			assert.ok(labels.every(Boolean), id)
			assert.equal(new Set(labels).size, choices.length, id)
		}
		assert.equal(new Set(choices.map((row) => row.ids.join(','))).size, choices.length, id)
		for (const { ids } of choices) {
			assert.ok(ids.length >= 2 && ids.length < theme.members.length, id)
			assert.deepEqual(
				ids,
				theme.members.filter((slug) => ids.includes(slug)),
				id,
			)
		}
		assert.deepEqual(new Set(choices.flatMap((row) => row.ids)), new Set(theme.members), id)
	}
})

test('Suzhou keeps Tongli in the water selection and out of the eight city gardens', () => {
	const names = themeChoices['suzhou-gardens'].choices.map((row) => row.ids.map((slug) => atlas.places[slug].name_zh))
	assert.deepEqual(names, [
		['拙政园', '狮子林', '耦园'],
		['环秀山庄', '狮子林', '耦园'],
		['拙政园', '网师园', '艺圃', '退思园'],
		['拙政园', '留园', '网师园', '环秀山庄', '沧浪亭', '狮子林', '艺圃', '耦园'],
	])
})
