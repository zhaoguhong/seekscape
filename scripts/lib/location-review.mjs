import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'

export async function followUpCities(previous, review) {
  const pending = previous.filter(row => row.decision === 'pending')
  const updates = new Map(review.cities.map(row => [row.name, row]))
  assert.equal(updates.size, pending.length)
  const cache = await readFile('.cache/additional/city-guide-listings.json').catch(error => {
    if (error.code !== 'ENOENT') throw error
  })
  if (cache) assert.equal(createHash('sha256').update(cache).digest('hex'), review.guideDigest)
  const listings = cache && JSON.parse(cache)
  return previous.map(row => {
    if (row.decision !== 'pending') return row
    const update = updates.get(row.name)
    assert.equal(update?.revision, row.source.revision, row.name)
    if (listings) {
      const same = listings.filter(item => item.name_zh === row.name &&
        Object.entries(row.source).every(([key, value]) => value === item[key]))
      assert.equal(same.length, 1, row.name)
    }
    return { ...row, ...update }
  })
}

export function applyLocationNotes({ review, byId, patchFor, sourceById, enrichments }) {
  const hold = review.rockArtHold
  const candidate = byId.get(hold.slug)
  assert.equal(candidate?.name_zh, hold.name)
  assert.equal(candidate.district_zh, hold.district)
  assert.deepEqual([candidate.latitude, candidate.longitude], hold.previous)
  Object.assign(patchFor(hold.slug), { coordinate_status: 'unverified', coordinate_review_url: review.evidence['review-helan'].url })

  for (const row of review.profiles) {
    const place = byId.get(row.slug)
    assert.equal(place?.name_zh, row.name, row.slug)
    const source = sourceById.get(row.sourceId)
    const url = row.sourceId === 'biancheng' ? review.township.identityUrl : source.url
    const provider = row.sourceId === 'biancheng' ? '湖南省民族宗教事务委员会' : source.name
    const patch = place.source_id ? patchFor(row.slug) : enrichments[row.slug]
    patch.aliases = [...new Set([...(patch.aliases ?? place.aliases ?? []), ...row.aliases])]
    const sources = patch.description_sources ??= {}
    for (const language of ['zh', 'en']) {
      const field = 'description_' + language
      const existing = sources[language] ?? place.description_sources?.[language]
      assert(row[language] && (!(patch[field] || place[field]) || existing?.collection === 'location-review'), row.slug)
      patch[field] = row[language]
      sources[language] = { provider, url, source_language: 'zh', collection: 'location-review',
        ...(language === 'en' ? { translation_by: 'Seekscape' } : {}) }
    }
  }
}
