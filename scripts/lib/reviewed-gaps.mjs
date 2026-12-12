import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { getRegion } from '../../src/lib/regions.ts'
import { recorder } from './provenance.mjs'
import { adminName, gradePatch } from './rating-match.mjs'

const digest = bytes => createHash('sha256').update(bytes).digest('hex')

// Importers can replay the signed-off decisions without any raw files. If a
// local original is available, fail on source drift instead of silently rematching.
async function checkedBytes(file, expected) {
  const bytes = await readFile(file).catch(error => { if (error.code !== 'ENOENT') throw error })
  if (bytes) assert.equal(digest(bytes), expected, file)
  return bytes
}

export async function applyReviewedGaps({ review, byId, seedIds, enrichments, patches, catalog, grades, metadata, details }) {
  const cities = await recorder.json('scripts/data/city-gaps.json')
  function patch(place) {
    const target = seedIds.has(place.slug) ? enrichments : patches
    return target[place.slug] ??= {}
  }
  function identify(slug, name) {
    const place = byId.get(slug)
    assert.equal(place?.name_zh, name, 'Recheck identity: ' + slug)
    return place
  }
  function addAliases(place, names) {
    const fields = patch(place)
    fields.aliases = [...new Set([...(fields.aliases ?? place.aliases ?? []), ...names])]
  }
  assert.equal(new Set(cities.records.map(row => row.slug)).size, cities.summary.filled)
  assert.equal(cities.records.length, cities.summary.filled)
  for (const held of cities.conflicts) {
    const place = identify(held.slug, held.name)
    assert.equal(place.source_id, held.source)
    assert.deepEqual([place.longitude, place.latitude], held.coordinates)
    assert(!cities.records.some(row => row.slug === held.slug), 'Resolve administrative conflict first: ' + held.slug)
    assert.equal(getRegion(place.province_zh)?.id, held.region, held.slug)
    // A stronger source vetoes an otherwise valid containment match. Only
    // withdraw the exact proposed pair. Never change the underlying point.
    const fields = patch(place)
    if (fields.city_zh) {
      assert.deepEqual([fields.city_zh, fields.city_en], [held.city, held.city_en], held.slug)
      delete fields.city_zh
      delete fields.city_en
    }
    if (held.coordinate_status === 'unverified') fields.coordinate_status = 'unverified'
    if (!Object.keys(fields).length) delete (seedIds.has(held.slug) ? enrichments : patches)[held.slug]
  }
  for (const row of cities.records) {
    const place = identify(row.slug, row.name)
    assert.equal(getRegion(place.province_zh)?.id, row.region, row.slug)
    assert.equal(place.source_id, row.source, row.slug)
    assert.deepEqual([place.longitude, place.latitude], row.coordinates, row.slug)
    const boundary = cities.boundaries[row.evidence.osmRelation]
    assert.deepEqual([boundary.region, boundary.city, boundary.city_en], [row.region, row.city, row.city_en], row.slug)
    assert(!place.coordinate_status && row.city && row.city_en, row.slug)
    assert((!place.city_zh && !place.city_en) || (place.city_zh === row.city && place.city_en === row.city_en), row.slug)
    Object.assign(patch(place), { city_zh: row.city, city_en: row.city_en })
  }

  const ministry = (await checkedBytes('.cache/data/review-wanfo.html', review.mct.sha256))?.toString()
  function checkMinistry(row) {
    assert(Number.isInteger(row.mctId) && row.mctName, row.slug)
    if (ministry) {
      const item = ministry.match(new RegExp('\\{id:' + row.mctId + ',grade:[^}]+\\}'))
      assert(item?.[0].includes(row.mctName), row.slug)
    }
  }
  for (const row of review.aliases) {
    const place = identify(row.slug, row.name)
    assert.equal(place.province_zh, row.province_zh, row.slug)
    assert.equal(place.city_zh, row.city_zh, row.slug)
    checkMinistry(row)
    assert(row.aliases.every(name => name && row.mctName.includes(name)), row.slug)
    addAliases(place, row.aliases)
  }
  const themes = await recorder.json('scripts/data/theme-guide.json')
  for (const row of review.themeAliases) {
    const place = identify(row.slug, row.name_zh)
    assert.deepEqual(themes.places[row.slug]?.name, { zh: row.name_zh, en: row.alias }, row.slug)
    addAliases(place, [row.alias])
  }

  for (const source of Object.values(review.additionalSources)) await checkedBytes(source.path, source.sha256)
  const geometry = await recorder.json('.cache/additional/rating-geometry-audit.json')
  if (geometry) assert.deepEqual(geometry.evidenceSHA256, review.geometryInputs)
  for (const row of review.ratings) {
    const place = identify(row.slug, row.publishedName)
    assert.equal(place.city_zh, row.publishedCity, row.slug)
    assert.equal(place.province_zh, row.province_zh, row.slug)
    assert.equal(adminName(place.city_zh), adminName(row.city_zh), row.slug)
    assert(!place.duplicate_of && !place.coordinate_status, row.slug)
    const matches = catalog.filter(item => ['name_zh', 'grade', 'province_zh', 'city_zh', 'district_zh', 'source_url', 'snapshot']
      .every(key => item[key] === row[key]))
    assert.equal(matches.length, 1, row.slug)
    const item = matches[0]
    assert(!item.slug || item.slug === place.slug, row.slug)
    if (row.decision === 'matched-newer-rating-preserved') {
      checkMinistry(row)
      assert.equal(place.grade, '5A', row.slug)
      assert.equal(gradePatch(place, item, metadata.snapshot), undefined, row.slug)
    } else {
      assert.equal(row.decision, 'matched')
      assert.equal(row.grade, '4A')
      assert.equal(place.district_zh, row.publishedDistrict, row.slug)
      if (row.pointSlug) {
        const evidence = review.parkGeometry.find(r => r.slug === row.slug)
        assert(evidence?.covers && evidence.pointSlug === row.pointSlug, row.slug)
        if (geometry) {
          const source = geometry.records.find(r => r.slug === row.slug)
          for (const [field, value] of Object.entries(evidence)) assert.deepEqual(source[field], value, row.slug)
        }
        for (const [entity, [lon, lat]] of [[place, evidence.siteCoordinates], [byId.get(row.pointSlug), evidence.pointCoordinates]]) {
          assert(entity && Math.abs(entity.longitude - lon) < 1e-6 && Math.abs(entity.latitude - lat) < 1e-6, row.slug)
        }
      }
      assert.equal((await details(place)).source_url, row.osmUrl, row.slug)
      assert(!place.grade || (place.grade === row.grade && place.grade_source_url === row.source_url &&
        place.grade_official_name === row.name_zh && place.grade_snapshot === row.snapshot), row.slug)
      grades[row.slug] = gradePatch(place, item, metadata.snapshot)
    }
    addAliases(place, [row.name_zh])
    Object.assign(item, { status: row.decision, slug: place.slug, latitude: place.latitude, longitude: place.longitude,
      coordinate_source: place.coordinate_source, match: 'reviewed-designated-site',
      candidates: [...new Set([...(item.candidates ?? []), row.slug])] })
    delete item.reason
  }

  for (const row of review.translations) {
    const place = identify(row.slug, row.name_zh)
    const from = row.sourceLanguage
    const to = from === 'zh' ? 'en' : 'zh'
    const source = place.description_sources?.[from]
    assert.equal(source?.license, 'CC BY-SA 4.0', row.slug)
    assert.equal(source.url, row.url, row.slug)
    assert.equal(source.revision, row.revision, row.slug)
    const original = place['description_' + from]
    const field = 'description_' + to
    const fields = patches[place.slug] ??= {}
    if (row.keepThrough && digest(original) === row.sourceTextSha256) {
      const end = original.indexOf(row.keepThrough)
      assert(end >= 0, row.slug)
      fields['description_' + from] = original.slice(0, end + row.keepThrough.length)
    }
    assert.equal(digest(fields['description_' + from] ?? original), row.excerptSha256 ?? row.sourceTextSha256, row.slug)
    if (place[field] || fields[field]) {
      const previous = fields.description_sources?.[to]
      assert(previous?.translation_by === 'Seekscape' && previous.url === row.url &&
        previous.revision === row.revision && previous.source_language === from, 'Existing translation: ' + row.slug)
    }
    fields[field] = row.text
    const credits = fields.description_sources ??= { ...place.description_sources }
    credits[to] = { ...source, source_language: from, translation_by: 'Seekscape',
      provider: to === 'zh' ? '维基百科编者（译写）' : 'Wikipedia contributors (adapted translation)' }
  }
  return { cityAssignments: cities.records.length, translations: review.translations.length,
    officialNames: review.aliases.reduce((n, row) => n + row.aliases.length, 0),
    themeAliases: review.themeAliases.length, ratingDecisions: review.ratings.length }
}
