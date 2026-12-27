import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { loadMemberships, visitedThemes } from './theme-memberships.ts'
import type { ThemeAtlas } from './themes.ts'

const { themes }: ThemeAtlas = JSON.parse(
	readFileSync(new URL('../../public/data/theme-atlas.json', import.meta.url), 'utf8'),
)

test('visits match exact theme IDs only, once per theme, including shared members', () => {
	assert.deepEqual(visitedThemes(themes, []), [])
	assert.deepEqual(visitedThemes(themes, ['osm-r2308774', 'missing-id']), [])
	const matches = visitedThemes(themes, ['wd-q243', 'wd-q243', 'west-lake'])
	assert.deepEqual(matches.map((row) => row.theme.id).sort(), ['jiangnan-lakes', 'world-icons', 'world-towers'])
	assert.ok(matches.every((row) => row.count === 1))
})

test('the reading link follows theme order, with no next member for a complete theme', () => {
	const theme = themes.find((row) => row.id === 'five-peaks')!
	const [partial] = visitedThemes([theme], [theme.members[3], theme.members[0], theme.members[2]])
	assert.equal(partial.count, 3)
	assert.equal(partial.next, 1)
	const [complete] = visitedThemes([theme], [...theme.members].reverse())
	assert.equal(complete.count, theme.members.length)
	assert.equal(complete.next, -1)
})

test('membership requests are shared, malformed data is rejected and a later retry succeeds', async (t) => {
	let damaged = true
	const fetch = t.mock.method(globalThis, 'fetch', async () =>
		Response.json(damaged ? [{ ...themes[0], members: ['same', 'same'] }] : [themes[0]]),
	)
	const first = loadMemberships()
	assert.equal(first, loadMemberships())
	await assert.rejects(first, /Invalid theme memberships/)
	damaged = false
	const retry = loadMemberships()
	assert.deepEqual(await retry, [themes[0]])
	const attempts = fetch.mock.callCount()
	assert.equal(loadMemberships(), retry)
	assert.equal(fetch.mock.callCount(), attempts)
})
