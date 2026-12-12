import { readFileSync, statSync, existsSync, readdirSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { cityParts, unpackPlaces } from '../../src/lib/local-catalog.ts'
import assert from 'node:assert/strict'
const { values, positionals } = parseArgs({ options: { 'subject-holds': { type: 'boolean' } }, allowPositionals: true })
const subjectHolds = values['subject-holds'] === true
assert((positionals[0] || subjectHolds) && positionals.length <= 2,
	'Usage: node compare.mjs BEFORE_DIST [AFTER_DIST] or node compare.mjs --subject-holds [BEFORE_DIST [AFTER_DIST]]')
const before = (positionals[0] || '.cache/dec12-review/dist-before') + '/',
	after = (positionals[1] || 'dist') + '/'
// Pin this release's single reviewed exception independently of the live roster.
const heldSlug = 'osm-n4171015213'
function assertSubjectHold(p, q) {
	assert.equal(p.name_zh, '大明山风景区')
	assert.equal(p.name_en, 'Daming Mountain Scenic Area Ticket Office')
	assert.equal(p.grade, '4A', heldSlug)
	assert.equal(p.coordinate_status, undefined, heldSlug)
	assert.equal(q.grade, null, heldSlug)
	assert.equal(q.coordinate_status, 'unverified', heldSlug)
	for (const field of ['grade_snapshot', 'grade_source_url', 'grade_official_name']) assert.equal(q[field], undefined, field)
}
const read = (root, file) => JSON.parse(readFileSync(root + 'data/' + file))
function stats(root) {
	const total = (names) => names.reduce((n, f) => n + statSync(root + f).size, 0)
	let files = readdirSync(root, { recursive: true }).filter((f) => statSync(root + f).isFile())
	return Object.fromEntries(
		[
			['files', () => true],
			['v1', (f) => f.startsWith('data/local/v1/')],
			['v2', (f) => f.startsWith('data/local/v2/')],
			['js', (f) => f.endsWith('.js')],
			['js.gz', (f) => f.endsWith('.js.gz')],
			['css.gz', (f) => f.endsWith('.css.gz')],
			['css', (f) => f.endsWith('.css')],
		].map(([k, p]) => [k, { count: files.filter(p).length, bytes: total(files.filter(p)) }]),
	)
}
console.log(JSON.stringify({ before: stats(before), after: stats(after) }))
for (const version of ['v1', 'v2']) {
	let missing = [],
		holds = 0,
		paths = 0,
		total = 0
	for (let [region, cities] of Object.entries(read(before, 'local/' + version + '/directory.json').regions)) {
		for (const part of cities.flatMap(cityParts)) {
			const f = part.file
			let old = unpackPlaces(read(before, f))
			const current = existsSync(after + 'data/' + f) ? unpackPlaces(read(after, f)) : []
			const keys = new Set(current.map((r) => r.slug))
			paths++
			total += old.length
			for (const p of old) {
				if (!keys.has(p.slug)) missing.push([f, p.slug])
				if (!subjectHolds || p.slug !== heldSlug) continue
				const matches = current.filter((r) => r.slug === heldSlug)
				assert.equal(matches.length, 1, f)
				assertSubjectHold(p, matches[0])
				holds++
			}
		}
	}
	console.log({ version, paths, total, missing: missing.length, first: missing.slice(0, 4) })
	assert.equal(missing.length, 0, version)
	if (subjectHolds) assert.equal(holds, 1, version + ' subject hold')
}
const places = (root) =>
	new Map(
		Object.values(read(root, 'local/v2/directory.json').regions)
			.flat()
			.flatMap(cityParts)
			.flatMap((p) => unpackPlaces(read(root, p.file)))
			.map((p) => [p.slug, p]),
	)
const left = places(before),
	right = places(after)
assert.equal(left.size, right.size)
const withheld = new Set(
	JSON.parse(readFileSync('scripts/data/city-gaps.json'))
		.conflicts.filter((row) => row.coordinate_status === 'unverified')
		.map((row) => row.slug),
)
const delta = {},
	members = []
let aliasesAdded = 0
for (let [key, p] of left) {
	const q = right.get(key)
	assert(q, key)
	for (const k of new Set([...Object.keys(p), ...Object.keys(q)]))
		if (JSON.stringify(p[k]) !== JSON.stringify(q[k])) delta[k] = (delta[k] || 0) + 1
	if (p.grade !== q.grade) members.push([p.name_zh, q.grade])
	for (const k of ['slug', 'name_zh', 'name_en', 'province_zh', 'longitude', 'latitude', 'duplicate_of'])
		assert.equal(p[k], q[k], key)
	const held = subjectHolds && key === heldSlug
	assert.equal(q.coordinate_status, held || withheld.has(key) ? 'unverified' : p.coordinate_status, key)
	if (p.city_zh) assert.equal(p.city_zh, q.city_zh, key)
	if (p.grade) assert.equal(q.grade, held ? null : p.grade, key)
	assert.deepEqual(q.guide_links ?? {}, p.guide_links ?? {}, key)
	const previous = new Set(p.aliases)
	const next = new Set(q.aliases)
	for (const alias of previous) assert(next.has(alias), key)
	aliasesAdded += next.size - previous.size
}
console.log(delta, members)
const t0 = read(before, 'theme-atlas.json'),
	t1 = read(after, 'theme-atlas.json')
assert.deepEqual(t1.themes, t0.themes)
let links = { zh: 0, en: 0 },
	rows = 0
for (const [id, p] of Object.entries(t0.places)) {
	let q = t1.places[id],
		changed = false
	for (const lang of ['zh', 'en']) {
		if (p.guide_links?.[lang]) assert.deepEqual(q.guide_links?.[lang], p.guide_links[lang], id)
		if (!p.guide_links?.[lang] && q.guide_links?.[lang]) {
			links[lang]++
			changed = true
		}
	}
	if (changed) rows++
}
console.log({
	links,
	aliasesAdded,
	rows,
	kaohsiung: [left, right].map((m) => [...m.values()].filter((x) => x.city_zh === '高雄市').length),
})
