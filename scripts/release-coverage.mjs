import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { cityParts, unpackPlaces } from '../src/lib/local-catalog.ts'
import { BROWSE_REGIONS, placeRegion } from '../src/lib/regions.ts'
import outings from '../src/data/outing-groups.json' with { type: 'json' }
import { getScope, getCategories, chooseGuide, ratingSourceUrl } from '../src/lib/scenic.ts'
import { validatePlace } from '../src/lib/catalog-validation.ts'
import { verifyPublishedIds } from './lib/published-ids.ts'
import { isTravelPlace } from '../src/lib/discovery.ts'
import { t } from '../src/lib/i18n.ts'

// Read the same city shards and regional detail that reach the browser.
// Write counts to stdout so a release can be checked without editing its report.
const directory = join(process.argv[2] ?? 'dist', 'data')
async function load(file) {
  const bytes = await readFile(join(directory, file + '.gz'))
  return JSON.parse(gunzipSync(bytes))
}
const { regions, metadata } = await load('local/v2/directory.json')
const { places: themeMembers } = await load('theme-directory.json')
const categories = ['attraction', 'mountain', 'water', 'park', 'culture', 'museum', 'hiking', 'viewpoint', 'religious', 'transport']
const header = ['地区', '类型', '类型键', '全部地点', '默认旅行地点', '中文简介', '英文简介', '双语简介', '中文介绍链接',
  '英文介绍链接', '双语介绍链接', '任一介绍链接', '默认内中文简介', '默认内英文简介', '默认内双语简介', '默认内中文介绍链接',
  '默认内英文介绍链接', '默认内双语介绍链接', '默认内任一介绍链接', '有城市字段', '有A级评级', '双语简介兼双语介绍链接',
  '主题成员', '有逐点政府评级链接', '有评级日期']
const lines = [header.join('\t')]
const seen = new Set()
const childGroups = outings.groups.filter(group => group.parent && group.relationSource)
const highlightIds = new Set(childGroups.flatMap(group => group.ids))
const kinds = { site: 0, spot: 0, trail: 0, segments: 0, routes: 0, otherTrails: 0, pending: 0, linkedDuplicates: 0 }
const totals = Array(header.length - 3).fill(0)
function hasGuide(place, language) {
  const guide = chooseGuide(place, language)
  if (!guide || guide.language !== language) return false
  return guide.kind !== 'sourceInfo' || (guide.provider === 'Lore Routes' && new URL(guide.url).pathname.includes('/destinations/5a/'))
}
assert.deepEqual(new Set(Object.keys(regions)), new Set(BROWSE_REGIONS.map(region => region.id)))
for (const region of BROWSE_REGIONS) {
  const detail = region.id === 'world' ? {} : await load('osm-details/' + region.id + '.json')
  const buckets = new Map(categories.map(key => [key, Array(header.length - 3).fill(0)]))
  let provinceCount = 0
  for (const city of regions[region.id]) {
    let cityCount = 0
    for (const part of cityParts(city)) {
      const places = unpackPlaces(await load(part.file))
      assert.equal(places.length, part.count)
      cityCount += places.length
      for (const place of places) {
        assert(!seen.has(place.slug), 'Duplicate shard ID: ' + place.slug)
        seen.add(place.slug)
        assert.equal(placeRegion(place)?.id, region.id)
        const more = detail[place.slug]
        const area = more ? { ...place, ...more, guide_links: { ...place.guide_links, ...more.guide_links } } : place
        validatePlace(area)
        const scope = getScope(area)
        kinds[scope]++
        if (scope === 'trail') {
          if (area.trail_kind === 'segment') kinds.segments++
          else if (area.trail_kind === 'route') kinds.routes++
          else kinds.otherTrails++
        }
        if (area.coordinate_status === 'unverified') kinds.pending++
        if (area.duplicate_of) kinds.linkedDuplicates++
        const travel = isTravelPlace(place)
        const zh = !!area.description_zh?.trim(), en = !!area.description_en?.trim()
        const guideZh = hasGuide(area, 'zh'), guideEn = hasGuide(area, 'en')
        const bilingual = zh && en, bothGuides = guideZh && guideEn, someGuide = guideZh || guideEn
        const coverage = [zh, en, bilingual, guideZh, guideEn, bothGuides, someGuide]
        const values = [1, travel, ...coverage, ...coverage.map(value => travel && value), !!place.city_zh, !!place.grade,
          bilingual && bothGuides, !!themeMembers[place.slug], !!place.grade && !!ratingSourceUrl(area), !!place.grade && !!area.grade_snapshot]
        assert.equal(values.length, header.length - 3)
        values.forEach((value, index) => { totals[index] += Number(value) })
        for (const category of getCategories(place)) {
          const bucket = buckets.get(category)
          assert(bucket, category)
          values.forEach((value, index) => { bucket[index] += Number(value) })
        }
      }
    }
    assert.equal(cityCount, city.count)
    provinceCount += cityCount
  }
  if (region.id !== 'world') assert.equal(provinceCount, metadata.regionCounts[region.id])
  for (const [key, counts] of buckets) lines.push([region.name_zh, t('zh', key), key, ...counts].join('\t'))
}
assert.equal(seen.size, metadata.totalCount)
assert.equal(kinds.site + kinds.spot + kinds.trail, seen.size)
assert.equal(kinds.segments + kinds.routes + kinds.otherTrails, kinds.trail)
for (const id of highlightIds) assert(seen.has(id), 'Missing scenic highlight ' + id)
await verifyPublishedIds([...seen])
const summary = Object.fromEntries(header.slice(3).map((name, index) => [name, totals[index]]))
// Relationships overlap scopes. Never count every small geographic feature as a park highlight.
Object.assign(summary, { ...kinds, highlightGroups: childGroups.length, highlightIds: highlightIds.size })
if (process.argv.includes('--update-docs') || process.argv.includes('--check-docs')) {
  const number = (key) => summary[key].toLocaleString('en-US')
  const block = [
    '<!-- release-counts -->',
    `发布目录包括 ${number('全部地点')} 个地点，覆盖国内 34 个省级行政区和海外名胜。默认旅行视图收录 ${number('默认旅行地点')} 个地点。`,
    '',
    `普通地点详情中，${number('中文简介')} 个有中文简介，${number('英文简介')} 个有英文简介，${number('双语简介')} 个兼有两种语言。另有 ${number('任一介绍链接')} 个地点提供至少一种语言的介绍链接。`,
    '<!-- /release-counts -->',
  ].join('\n')
  const doc = await readFile('docs/data.md', 'utf8')
  const match = doc.match(/<!-- release-counts -->[\s\S]*?<!-- \/release-counts -->/)
  assert(match, 'Missing release counts section')
  if (process.argv.includes('--check-docs')) assert.equal(match[0], block, 'Update docs/data.md with --update-docs')
  else await writeFile('docs/data.md', doc.replace(match[0], block))
} else {
  process.stdout.write((process.argv.includes('--summary') ? JSON.stringify(summary, null, 2) : lines.join('\n')) + '\n')
}
