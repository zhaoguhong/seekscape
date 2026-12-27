import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { readings, relatedReading } from './related-reading.ts'
import type { ThemeAtlas } from './themes.ts'

const atlas: ThemeAtlas = JSON.parse(
	readFileSync(new URL('../../public/data/theme-atlas.json', import.meta.url), 'utf8'),
)

test('reading links use existing IDs and lead directly to an event or a topic section', () => {
	const targets = new Set<string>()
	for (const { site, path, title, themes, places } of readings) {
		const url = site.origin + path
		assert.ok(!targets.has(url), url)
		targets.add(url)
		if (site.zh === '山河纪') {
			assert.match(
				url,
				/^https:\/\/history\.zhaoguhong\.com\/(?:events\/[a-z0-9-]+\/|topics\/[a-z0-9-]+\/#topic-paragraph-\d+)$/,
			)
		} else {
			assert.match(url, /^https:\/\/terraatlas\.zhaoguhong\.com\/topics\/[a-z0-9-]+\/#[a-z0-9-]+$/)
		}
		assert.match(site.en, /in Chinese/)
		assert.match(title.zh, /\p{Script=Han}/u)
		assert.match(title.en, /[a-z]/i)
		assert.ok(themes.length || places.length, url)
		for (const id of themes)
			assert.ok(
				atlas.themes.some((theme) => theme.id === id),
				id,
			)
		for (const slug of places) assert.equal(atlas.places[slug]?.slug, slug)
		for (const ids of [themes, places]) assert.equal(new Set(ids).size, ids.length, url)
	}
	for (const id of new Set(readings.flatMap((r) => r.themes))) {
		assert.ok(relatedReading({ themeId: id }).length <= 2, id)
	}
	for (const slug of new Set(readings.flatMap((r) => r.places))) {
		assert.ok(relatedReading({ slug }).length <= 2, slug)
	}
})

test('a place only gets its own readings, even when opened from a related theme', () => {
	const themeId = 'qingcheng-dujiangyan'
	assert.deepEqual(
		relatedReading({ themeId }).map((link) => link.site.zh),
		['山河纪', '山河图'],
	)
	const dujiangyan = relatedReading({ slug: 'osm-w412705835', themeId })
	assert.deepEqual(
		dujiangyan.map((link) => link.path),
		['/events/dujiangyan/', '/topics/china-provinces/#province-sichuan'],
	)
	const qingcheng = 'osm-n868712336'
	assert.ok(atlas.themes.find((theme) => theme.id === themeId)?.members.includes(qingcheng))
	assert.deepEqual(relatedReading({ slug: qingcheng, themeId }), [])
	assert.deepEqual(relatedReading({ slug: 'osm-w412705835?extra' }), [])
	assert.deepEqual(relatedReading({ themeId: 'west-lake' }), [])
	assert.deepEqual(relatedReading({}), [])
})
