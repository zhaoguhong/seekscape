import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { gunzipSync, gzipSync } from 'node:zlib'
import * as OpenCC from 'opencc-js'
import { hasVerifiedPosition } from '../src/lib/geo.ts'
import { osmViews } from './lib/osm-views.mjs'
import { recorder } from './lib/provenance.mjs'

const evidence = await recorder.json('.cache/osm/subarea-evidence.json')
const { relations, decisions, snapshot, inputSha256, extractSha256 } = evidence
const directory = 'public/data/'
const source = directory + 'osm-places.json.gz'
const bytes = await readFile(source)
assert.equal(createHash('sha256').update(bytes).digest('hex'), inputSha256, 'Rebuild OSM subarea evidence')
assert.equal((await recorder.json(directory + 'metadata.json')).osmSnapshot, snapshot)
const places = JSON.parse(gunzipSync(bytes))
const simplify = OpenCC.Converter({ from: 'tw', to: 'cn' })
const records = []
const counts = new Map()
for (const place of places) {
  if (place.province_zh !== '台湾省' || place.source_id !== 'openstreetmap') continue
  const slug = place.slug
  const decision = decisions[slug]
  if (typeof decision === 'string') {
    assert(!place.district_osm_id, 'Previously assigned district needs review for ' + slug)
    counts.set(decision, (counts.get(decision) ?? 0) + 1)
    records.push({ slug, hold: decision })
    continue
  }
  assert(Number.isSafeInteger(decision) && decision > 0, slug)
  const child = relations[decision]
  const city = relations[child.parent]
  assert(city.children.includes(decision) && city.name === place.city_zh, slug)
  assert.equal(child.level, city.name.endsWith('市') ? '7' : '8', slug)
  assert(hasVerifiedPosition(place) && ['spot', 'site'].includes(place.scope), slug)
  const name = simplify(child.name)
  assert(/^[\p{Script=Han}]+[区乡镇市]$/u.test(name), name)
  const english = child.nameEn?.trim()
  if (english) assert(/^[A-Za-z][A-Za-z.'’ -]{1,63}$/.test(english), english)
  assert(!place.district_zh || (place.district_zh === name && place.district_osm_id === decision), slug)
  assert(!place.district_en || place.district_en === english, slug)
  records.push({ slug, before: place.district_zh ?? null, after: name,
    beforeEn: place.district_en ?? null, afterEn: english ?? null, relation: decision,
    version: child.version, city: child.parent, cityVersion: city.version })
  place.district_zh = name
  place.district_osm_id = decision
  if (english) place.district_en = english
}
assert.equal(records.length, Object.keys(decisions).length)
const matched = records.filter(record => record.relation).length
assert(matched > 0)

const audit = { snapshot, extractSha256, inputSha256, matched, held: Object.fromEntries(counts), records }
await recorder.atomic('.cache/osm/subarea-audit.json', JSON.stringify(audit))
async function update(path, value) {
  const old = await readFile(path).catch(error => {
    if (error.code !== 'ENOENT') throw error
  })
  if (!old?.equals(value)) await recorder.atomic(path, value)
}
// Rebuild both projections on retries too, even if only one file was stale.
for (const [name, data] of osmViews(places)) {
  if (name !== 'osm-index.json' && name !== 'osm-details/taiwan.json') continue
  const raw = Buffer.from(JSON.stringify(data))
  await update(directory + name, raw)
  await update(directory + name + '.gz', gzipSync(raw, { level: 9 }))
}
const notice = directory + 'SOURCES-osm.txt'
const text = await readFile(notice, 'utf8')
const attribution = 'Taiwan district_osm_id references an OSM administrative relation at the snapshot above. Districts refer to the mapped point only.\n'
if (!text.includes(attribution)) await recorder.atomic(notice, text.trimEnd() + '\n' + attribution)
await update(source, gzipSync(JSON.stringify(places), { level: 9 }))
console.log('OSM subareas', matched, 'matched, held by reason', audit.held)
