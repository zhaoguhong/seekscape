import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { gunzipSync } from 'node:zlib'
import { decodeOsmIndex, type OsmIndex } from './datasets.ts'
import { chooseGuide, getCategories, getScope, inBounds, makeNameGroups, matchesSearch, nearbyPlaces, placeRank, type ScenicArea } from './scenic.ts'
import { REGIONS } from './regions.ts'

const read = async (file: string) => readFile(new URL(`../../public/data/${file}`, import.meta.url))
const index: OsmIndex = JSON.parse((await read('osm-index.json')).toString())
const osm = decodeOsmIndex(index)
const meta = JSON.parse((await read('metadata.json')).toString())
const zhejiang = osm.filter((p) => p.province_zh === '浙江省')
const zhejiangDetails: Record<string, Partial<ScenicArea>> = JSON.parse((await read('osm-details/zhejiang.json')).toString())
const base: ScenicArea[] = JSON.parse((await read('scenic-areas.json')).toString())
const extra: ScenicArea[] = JSON.parse((await read('open-places.json')).toString())
const audit = JSON.parse((await read('data-audit.json')).toString())
const deduplication: { id: string; into: string }[] = JSON.parse((await read('osm-deduplication.json')).toString())
const awaitGzip = await read('osm-index.json.gz')

test('national OSM catalog covers every region with permanent IDs, valid positions and no invented ratings', () => {
  assert.equal(new Set(osm.map((p) => p.slug)).size, osm.length)
  assert.equal(osm.length, meta.osmCount)
  for (const r of REGIONS) assert.ok(osm.some((p) => p.province_zh === r.name_zh), r.id)
  for (const p of osm) {
    assert.match(p.slug, /^osm-[nwr]\d+$/)
    assert.match(p.osm_id!, /^(node|way|relation)\/\d+$/)
    assert.ok(p.name_zh && p.name_en && p.source_id === 'openstreetmap')
    assert.ok(Number.isFinite(p.latitude) && p.latitude >= 18 && p.latitude <= 54)
    assert.ok(Number.isFinite(p.longitude) && p.longitude >= 73 && p.longitude <= 136)
    assert.equal(p.grade, null)
    assert.ok(['site','spot','trail'].includes(getScope(p)))
    assert.equal(getScope(p) === 'trail', getCategories(p).includes('hiking'))
  }
  assert.deepEqual(JSON.parse(gunzipSync(awaitGzip).toString()), index)
  assert.equal(audit.assignedPlaces, osm.length + deduplication.length + audit.admissionRejectedCount)
  assert.equal(new Set(deduplication.map((p) => p.id)).size, deduplication.length)
  const retained = new Set([...osm, ...base, ...extra].map((p) => p.slug))
  assert.ok(deduplication.every((p) => retained.has(p.into)), 'Every removed marker must point to a retained identity')
})

test('Zhejiang includes all 11 cities, West Lake peaks and real named walking segments', () => {
  for (const city of ['杭州','宁波','温州','嘉兴','湖州','绍兴','金华','衢州','舟山','台州','丽水']) assert.ok(zhejiang.some((p) => p.city_zh === `${city}市`), city)
  for (const name of ['九溪烟树','五云山','北高峰','南高峰','宝石山','狮峰','老和山']) {
    const p = zhejiang.find((p) => p.name_zh === name)!
    assert.ok(p, name)
    assert.equal(p.city_zh, '杭州市')
    assert.equal(p.grade, null)
  }
  assert.ok(zhejiang.some((p) => matchesSearch(p, '九溪十八涧')))
  for (const name of ['十里琅珰','九溪十八涧']) {
    const p = zhejiang.find((p) => p.name_zh === name && p.scope === 'trail')!
    assert.ok(p, name)
    assert.equal(zhejiangDetails[p.slug].trail_kind, 'segment')
    assert.ok(zhejiangDetails[p.slug].length_km! > 0)
  }
  assert.equal(getCategories(zhejiang.find((p) => p.name_zh === '九溪烟树')!)[0], 'water')
  assert.equal(getCategories(zhejiang.find((p) => p.name_zh === '灵隐寺文物展厅')!)[0], 'museum')
  assert.ok(matchesSearch(zhejiang.find((p) => p.name_zh === '五云山')!, 'wu yun shan'))
})

test('administrative identity audit prevents coastal Fuding places being assigned to Zhejiang', () => {
  const fuding = osm.filter((p) => p.district_zh === '福鼎市')
  assert.ok(fuding.length > 10)
  assert.ok(fuding.every((p) => p.province_zh === '福建省'))
  assert.ok(fuding.every((p) => p.city_zh === '宁德市'))
  const hainan = osm.filter((p) => p.province_zh === '海南省')
  assert.ok(hainan.length > 100)
  assert.ok(hainan.every((p) => p.latitude < 22), 'Hainan prefecture in Qinghai must not be confused with Hainan province')
})

test('detailed guides prefer actual language counterparts and provide a labelled source when no article exists', () => {
  const temple = zhejiang.find((p) => p.name_zh === '灵隐寺')!
  const detailed = { ...temple, ...zhejiangDetails[temple.slug] }
  assert.equal(chooseGuide(detailed, 'zh')?.language, 'zh')
  assert.equal(chooseGuide(detailed, 'en')?.language, 'en')
  const peak = zhejiang.find((p) => p.name_zh === '五云山')!
  assert.equal(chooseGuide(peak, 'en')?.provider, 'OpenStreetMap')
  assert.equal(chooseGuide(peak, 'en')?.kind, 'sourceInfo')
  assert.match(chooseGuide(peak, 'zh')!.url, /locale=zh-CN$/)
  const sameNamePeak = osm.find((p) => p.name_zh === '黄山' && p.province_zh !== '安徽省')!
  const huangshan = base.find((p) => p.slug === 'huangshan-scenic-area')!
  assert.ok(placeRank(huangshan) < placeRank(sameNamePeak))
})

test('map labels and list bounds preserve visible places while nearby links use geographic distance', () => {
  const bounds: [number,number,number,number] = [120.04,30.18,120.16,30.28]
  const visible = zhejiang.filter((p) => inBounds(p, bounds))
  const groups = makeNameGroups(osm, new Set(), 'zh', 9, undefined, bounds)
  const slugs = groups.features.flatMap((f) => JSON.parse(f.properties!.slugs) as string[])
  assert.deepEqual(new Set(slugs), new Set(visible.map((p) => p.slug)))
  const dense = makeNameGroups(osm, new Set(), 'zh', 10.5, undefined, bounds)
  assert.ok(dense.features.length < visible.length / 2, 'A city view must aggregate dense fine places instead of drawing every dot')
  assert.deepEqual(new Set(dense.features.flatMap((f) => JSON.parse(f.properties!.slugs))), new Set(visible.map((p) => p.slug)))
  const compact = makeNameGroups(osm, new Set(), 'zh', 10.5, undefined, bounds, false)
  assert.equal(compact.features.reduce((count, f) => count + f.properties!.count, 0), visible.length)
  for (let i = 0; i < dense.features.length; i++) {
    const original = dense.features[i]
    const rendered = compact.features[i]
    assert.equal(rendered.properties!.slug, original.properties!.slug)
    assert.equal(rendered.properties!.name, original.properties!.name)
    assert.equal(rendered.properties!.slugs, undefined)
    const extent = JSON.parse(rendered.properties!.bounds) as [number, number, number, number]
    const members = new Set(JSON.parse(original.properties!.slugs))
    assert.ok(visible.filter(p => members.has(p.slug)).every(p => inBounds(p, extent)), 'Compact bounds must expose every grouped point when tapped')
  }
  assert.ok(JSON.stringify(compact).length < JSON.stringify(dense).length)
  const peak = zhejiang.find((p) => p.name_zh === '五云山')!
  const nearby = nearbyPlaces(peak, osm)
  assert.ok(nearby.length > 0 && nearby.every((p) => p.slug !== peak.slug && p.distance_km <= 10))
  assert.ok(nearby.every((p, i) => i === 0 || p.distance_km >= nearby[i-1].distance_km))
})
