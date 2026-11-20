import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { recorder } from './lib/provenance.mjs'

const catalogPath = 'public/data/scenic-areas.json'
const metadataPath = 'public/data/metadata.json'
const [base, metadata, review] = await Promise.all([
  recorder.json(catalogPath),
  recorder.json(metadataPath),
  recorder.json('scripts/data/5a-coordinate-review.json'),
])
const decisions = new Map(review.records.map(record => [record.slug, record]))
assert.equal(decisions.size, review.records.length, 'Duplicate 5A coordinate review')

let replaced = 0
const unresolved = []
const rows = base.map(row => {
  const decision = decisions.get(row.slug)
  const replacement = decision?.wikidata
  if (!replacement && row.coordinate_source !== 'openstreetmap') return row

  if (replacement) {
    const { item, revision, latitude, longitude, precision } = replacement
    assert(/^Q[1-9]\d*$/.test(item) && Number.isSafeInteger(revision) && revision > 0, row.slug)
    assert(Number.isFinite(latitude) && latitude >= 18 && latitude <= 54, row.slug)
    assert(Number.isFinite(longitude) && longitude >= 73 && longitude <= 136, row.slug)
    assert(Number.isFinite(precision) && precision > 0, row.slug)
    const sourceUrl = `https://www.wikidata.org/wiki/Special:PermanentLink/${revision}`
    const reviewedFields = [row.slug, row.name_zh, row.province_zh, row.city_zh, row.coordinate_source, row.latitude, row.longitude]
    const matchingInput = createHash('sha256').update(JSON.stringify(reviewedFields)).digest('hex') === decision.inputSha256
    const alreadyApplied = row.coordinate_source === 'wikidata' && row.coordinate_source_url === sourceUrl
      && row.latitude === latitude && row.longitude === longitude && row.coordinate_precision === precision

    if (alreadyApplied || matchingInput) {
      replaced++
      return alreadyApplied ? row : {
        ...row,
        latitude,
        longitude,
        coordinate_source: 'wikidata',
        coordinate_source_url: sourceUrl,
        coordinate_precision: precision,
      }
    }
  }

  if (row.coordinate_source === 'openstreetmap') {
    const reason = replacement ? 'upstream-record-changed' : decision?.reason ?? 'not-yet-reviewed'
    unresolved.push({ slug: row.slug, reason })
  }
  return row
})

if (rows.some((row, index) => row !== base[index])) {
  await recorder.event({ type: 'pre-review-snapshot', sourceId: 'lore-routes', artifact: await recorder.snapshot(catalogPath) })
  await recorder.atomic(catalogPath, JSON.stringify(rows))
}
metadata.baseCoordinateReview = {
  reviewedAt: review.reviewedAt,
  reviewedSnapshot: review.snapshot,
  wikidataReplacements: replaced,
  upstreamOsmCoordinates: unresolved.length,
  unresolved,
}
await recorder.atomic(metadataPath, JSON.stringify(metadata, null, 2))
console.log(`5A coordinates: ${replaced} Wikidata replacements, ${unresolved.length} retained OSM coordinates`)
