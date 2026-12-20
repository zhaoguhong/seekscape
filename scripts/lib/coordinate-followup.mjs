import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'

// Replay the historical city veto against the original point, even on a
// second import. Withdraw only the fields owned by this later review.
export function resetPointLinks(review, patches) {
  for (const row of review.records) {
    const patch = patches[row.slug]
    if (!row.city || !patch?.coordinate_source_url) continue
    assert.equal(patch.coordinate_source_url, row.url, row.slug)
    assert.deepEqual([patch.latitude, patch.longitude], row.position)
    if (row.identity) delete patch.coordinate_review_url
    for (const k of ['latitude', 'longitude', 'coordinate_source', 'coordinate_source_url',
      'city_zh', 'city_en', 'district_zh', 'district_en', 'duplicate_of', 'duplicate_kind']) delete patch[k]
    if (row.correctName) {
      for (const k of ['name_zh', 'name_en', 'pinyin', 'name_en_source', 'aliases']) delete patch[k]
    }
    if (row.source === 'overture') delete patch.upstream_sources
  }
}

export async function applyPointFollowup(review, byId, base, enrichments, patchFor) {
  const sources = []
  for (const [file, sha] of Object.entries(review.inputs)) {
    const data = await readFile(file).catch(error => { if (error.code !== 'ENOENT') throw error })
    if (data) assert.equal(createHash('sha256').update(data).digest('hex'), sha, file)
  }
  for (const row of review.records) {
    const source = base.find(p => p.slug === row.slug)
    const place = byId.get(row.slug)
    assert.equal(place?.name_zh, row.name, row.slug)
    const original = source ?? place
    assert.deepEqual([original.latitude, original.longitude], row.previous, row.slug)
    if (row.decision === 'hold') continue
    const patch = source ? enrichments[row.slug] : patchFor(row.slug)
    assert.equal(patch.coordinate_status, 'unverified', row.slug)
    const [latitude, longitude] = row.position
    if (source) {
      assert.equal(row.source, 'wikivoyage')
      assert.equal(patch.coordinate_review_url, row.identity)
    } else {
      assert.equal(place.source_id, 'overture')
      assert.equal(place.province_zh, '台湾省')
      Object.assign(patch, { city_zh: row.city, city_en: row.cityEn })
      if (row.identity) patch.coordinate_review_url = row.identity
      if (row.district) Object.assign(patch, { district_zh: row.district, district_en: row.districtEn })
    }
    if (row.decision === 'link') {
      const target = byId.get(row.target)
      assert.equal(target?.name_zh, row.targetName)
      assert.equal(target.coordinate_source, row.source)
      assert(!target.duplicate_of && !target.coordinate_status && !target.grade && !place.grade)
      assert.deepEqual([target.province_zh, target.city_zh, target.city_en, target.latitude, target.longitude],
        [place.province_zh, row.city, row.cityEn, latitude, longitude])
      if (target.osm_id) assert.equal(row.url, 'https://www.openstreetmap.org/' + target.osm_id)
      else {
        assert.equal(target.source_url, row.url)
        patch.upstream_sources = [...place.upstream_sources, ...target.upstream_sources]
      }
      if (target.district_zh) Object.assign(patch, { district_zh: target.district_zh, district_en: target.district_en })
      const aliases = [...new Set([...(target.aliases ?? []), place.name_zh, ...place.aliases])]
      patchFor(target.slug).aliases = aliases
      if (row.correctName) Object.assign(patch, { name_zh: target.name_zh, name_en: target.name_en,
        pinyin: target.pinyin, name_en_source: target.name_en_source, aliases })
      Object.assign(patch, { duplicate_of: target.slug, duplicate_kind: 'location' })
    }
    Object.assign(patch, { latitude, longitude, coordinate_source: row.source, coordinate_source_url: row.url })
    delete patch.coordinate_status
    sources.push({ slug: row.slug, coordinateSource: row.url, source: row.source, record: row.target ?? row.record })
  }
  return sources
}
