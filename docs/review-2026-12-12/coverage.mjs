// One row per region. Counting categories separately would double-count a multi-category place.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { cityParts, unpackPlaces } from '../../src/lib/local-catalog.ts'
import { BROWSE_REGIONS } from '../../src/lib/regions.ts'
import { isTravelPlace } from '../../src/lib/discovery.ts'
import { chooseGuide, ratingSourceUrl } from '../../src/lib/scenic.ts'

const data = join(process.argv[2] || 'dist', 'data')
const load = (path) => JSON.parse(readFileSync(join(data, path)))
const { regions, metadata } = load('local/v2/directory.json')
const { places: members } = load('theme-atlas.json')
const filled = new Map(
	JSON.parse(readFileSync(new URL('../../scripts/data/city-gaps.json', import.meta.url))).records.map((row) => [
		row.slug,
		row,
	]),
)
const ids = new Set()
const backlog = [['地区', '城市或旅行分组', '地点 ID', '地点名称', '评级', '名录日期', '评级依据（仅作核对）']]
const hasGuide = (area) =>
	['zh', 'en'].some((language) => {
		const guide = chooseGuide(area, language)
		return (
			guide?.language === language &&
			(guide.kind !== 'sourceInfo' ||
				(guide.provider === 'Lore Routes' && new URL(guide.url).pathname.includes('/destinations/5a/')))
		)
	})
const header = [
	'地区',
	'全部',
	'默认',
	'本轮补地区',
	'仍缺地区',
	'坐标待核',
	'A 级',
	'默认有中文简介',
	'默认有英文简介',
	'默认有介绍链接',
	'默认无地点正文及介绍链接',
	'仅有主题正文的成员',
	'默认扣除主题后仍缺内容',
	'其中有A级评级',
]
const lines = [header.join('\t')]
const totals = header.slice(1).map(() => 0)
for (const region of BROWSE_REGIONS) {
	const details = region.id === 'world' ? {} : load('osm-details/' + region.id + '.json')
	const counts = totals.map(() => 0)
	for (const part of regions[region.id].flatMap(cityParts)) {
		for (const place of unpackPlaces(load(part.file))) {
			const id = place.slug,
				extra = details[id]
			assert(!ids.has(id), id)
			ids.add(id)
			const area = extra ? { ...place, ...extra, guide_links: { ...place.guide_links, ...extra.guide_links } } : place
			const travel = isTravelPlace(place)
			const theme = members[id]?.description_zh?.trim() || members[id]?.description_en?.trim()
			const zh = !!area.description_zh?.trim(),
				en = !!area.description_en?.trim(),
				guide = hasGuide(area)
			const review = filled.get(id)
			const missing = travel && !zh && !en && !guide
			if (missing && !theme && place.grade) {
				const source = ratingSourceUrl(area)
				assert(source && place.grade_snapshot, id)
				backlog.push([region.name_zh, place.city_zh, id, place.name_zh, place.grade, place.grade_snapshot, source])
			}
			if (review) {
				assert.equal(region.id, review.region, id)
				assert.equal(place.city_zh, review.city, id)
				assert.equal(place.city_en, review.city_en, id)
			}
			const row = [
				1,
				travel,
				!!review,
				!place.city_zh,
				place.coordinate_status === 'unverified',
				!!place.grade,
				travel && zh,
				travel && en,
				travel && guide,
				missing,
				!!theme && !zh && !en,
				missing && !theme,
				missing && !theme && !!place.grade,
			]
			row.forEach((flag, i) => {
				counts[i] += Number(flag)
				totals[i] += Number(flag)
			})
		}
	}
	lines.push([region.name_zh, ...counts].join('\t'))
}
assert.equal(ids.size, metadata.totalCount)
assert.equal(totals[2], filled.size)
lines.push(['合计', ...totals].join('\t'))
if (process.argv.includes('--missing-rated')) {
	for (const row of backlog) {
		assert(row.every((value) => !/[\t\r\n]|^[=+@-]/.test(value)))
		console.log(row.join('\t'))
	}
} else console.log(lines.join('\n'))
