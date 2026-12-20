import assert from 'node:assert/strict'
import { gzipSync } from 'node:zlib'
import { readFile } from 'node:fs/promises'
import { recorder } from './lib/provenance.mjs'
import { readCatalogInputs } from './lib/startup-assets.ts'
import { getRegion } from '../src/lib/regions.ts'

const review = await recorder.json('scripts/data/municipal-city-review.json')
const decisions = new Map(review.records.map(row => [row.slug, row]))
assert.equal(decisions.size, review.records.length)
const followup = await recorder.json('scripts/data/municipal-city-followup.json')
const rechecked = new Map(followup.records.map(row => [row.slug, row]))
assert.deepEqual(new Set(rechecked.keys()), new Set(review.records.filter(row => row.decision === 'hold').map(row => row.slug)))
const { township } = await recorder.json('scripts/data/location-review.json')
const touched = new Set()
const directory = 'public/data/'
const writes = new Map()
function apply(place, primary) {
  const decision = decisions.get(place.slug)
  if (!decision) return
  const city = review.municipalities[decision.region]
  const town = place.slug === township.slug
  if (town) {
    assert.equal(place.name_zh, township.name)
    assert.deepEqual(decision.coordinates, [...township.previous].reverse())
  }
  const corrected = town && place.coordinate_source_url === township.coordinateUrl
  assert.deepEqual([place.longitude, place.latitude], corrected ? [...township.representative].reverse() : decision.coordinates, place.slug)
  if (primary) {
    assert.equal(place.source_id, decision.source, place.slug)
    assert(!touched.has(place.slug), place.slug)
    touched.add(place.slug)
  }
  const correction = rechecked.get(place.slug)
  if (correction?.decision === 'correct') {
    const fields = Object.keys(correction.after).filter(key => key !== 'coordinate_status')
    const matches = state => fields.every(key => place[key] === state[key])
    assert(matches(correction.before) || matches(correction.after), 'Unexpected prior values for ' + place.slug)
    Object.assign(place, correction.after)
    if (town) {
      const [latitude, longitude] = township.representative
      Object.assign(place, { latitude, longitude, coordinate_source: 'openstreetmap',
        coordinate_source_url: township.coordinateUrl, coordinate_review_url: township.identityUrl })
      delete place.coordinate_status
    }
    return
  }
  assert.equal(place.province_zh, city.zh, place.slug)
  if (decision.decision === 'hold') {
    assert.equal(correction.decision, 'hold')
    assert(!place.city_zh && !place.city_en, place.slug)
    return
  }
  assert.equal(decision.decision, 'fill')
  assert(!place.city_zh || place.city_zh === city.zh, place.slug)
  assert(!place.city_en || place.city_en === city.en, place.slug)
  place.city_zh = city.zh
  place.city_en = city.en
}
for (const name of ['additional-places', 'open-places', 'theme-atlas']) {
  const file = directory + name + '.json'
  const before = await readFile(file, 'utf8')
  const value = JSON.parse(before)
  if (name === 'theme-atlas') {
    for (const place of [...Object.values(value.places), ...value.preview]) apply(place, false)
  } else {
    for (const place of value) apply(place, true)
  }
  const after = JSON.stringify(value) + (before.endsWith('\n') ? '\n' : '')
  if (before !== after) writes.set(file, after)
  // Heal a partial previous write on retry, including a stale gzip counterpart.
  if (name === 'additional-places') {
    const compressed = gzipSync(after, { level: 9 })
    if (!(await readFile(file + '.gz')).equals(compressed)) writes.set(file + '.gz', compressed)
  }
}
assert.equal(touched.size, decisions.size, 'Missing reviewed IDs in source datasets')
for (const [file, bytes] of writes) await recorder.atomic(file, bytes)
// Recompute using the same assembled catalog as the website, including on retry.
const { places, metadata } = await readCatalogInputs(directory)
const counts = Object.fromEntries(Object.keys(metadata.regionCounts).map(id => [id, 0]))
for (const place of places) {
  const region = getRegion(place.province_zh)
  if (region) counts[region.id]++
}
if (Object.keys(counts).some(id => counts[id] !== metadata.regionCounts[id])) {
  await recorder.atomic(directory + 'metadata.json', JSON.stringify({ ...metadata, regionCounts: counts }, null, 2) + '\n')
}
console.log('Municipal review:', touched.size, 'stable IDs;', writes.size, 'files updated.')
