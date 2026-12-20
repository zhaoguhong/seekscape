import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { gzipSync } from 'node:zlib'
import { readFile } from 'node:fs/promises'
import { pinyin } from 'pinyin-pro'
import { resetPointLinks, applyPointFollowup } from './lib/coordinate-followup.mjs'
import { applyLocationNotes, followUpCities } from './lib/location-review.mjs'
import { applyReviewedGaps } from './lib/reviewed-gaps.mjs'
import { applyRatedProfiles } from './lib/rated-visitor-profiles.mjs'
import { recorder } from './lib/provenance.mjs'
import { assembleCatalog } from '../src/lib/catalog-assembly.ts'
import { namesFacility } from '../src/lib/rating-subject.ts'
import { getCategories } from '../src/lib/scenic.ts'
import { REGIONS, getRegion } from '../src/lib/regions.ts'
import { adminName, gradePatch, normalizeName } from './lib/rating-match.mjs'

const directory = 'public/data/'
const load = name => recorder.json(directory + name + '.json')
const review = await recorder.json('scripts/data/destinations-2026-11.json')
const locations = await recorder.json('scripts/data/location-review.json')
review.cityCandidates = await followUpCities(review.cityCandidates, locations)
review.coordinates.push(...locations.corrections)
Object.assign(review.officialEvidence, locations.evidence)
const [base, extra, enrichments, metadata, index, additional, ratedOsm, grades, voyage, voyagePatches, catalog, audit] =
  await Promise.all(['scenic-areas', 'open-places', 'enrichments', 'metadata', 'osm-index', 'additional-places',
    'rated-osm-places', 'grade-enrichments', 'wikivoyage-places', 'additional-enrichments', 'ratings-catalog', 'expansion-audit'].map(load))
const seed = { base, extra, enrichments, metadata }
const extras = { index, additional, ratedOsm, grades, voyage, voyagePatches }
const register = await recorder.json('scripts/data/heritage-2013-matches.json')
const sparseProfiles = await recorder.json('scripts/data/sparse-city-profiles.json')
const ministryProfiles = await recorder.json('scripts/data/mct-visitor-profiles.json')
const regionalProfiles = await recorder.json('scripts/data/regional-visitor-profiles.json')
const ratedProfiles = await recorder.json('scripts/data/rated-visitor-profiles.json')
const ratedProfileIds = new Set(ratedProfiles.records.map(row => row.slug))
const visitorProfiles = [
  ...ministryProfiles.map(row => ({ ...row, collection: 'mct-visitor-profiles', provider: '文化和旅游部 · Ministry of Culture and Tourism',
    url: 'https://sjfw.mct.gov.cn/site/dataservice/culdetails?curId=10&id=' + row.id })),
  ...regionalProfiles.map(row => ({ ...row, collection: 'regional-visitor-profiles' })),
]
const visitorSources = new Map(visitorProfiles.map(row => [row.slug, row.url]))
const registerIds = new Set(register.matches.map(row => row.slug))
const sparseIds = new Set(sparseProfiles.map(row => row.slug))
// Remove only fields owned by this supplement if a later extraction rejects an identity.
for (const [slug, patch] of Object.entries(voyagePatches)) {
  for (const [language, source] of Object.entries(patch.description_sources ?? {})) {
    const withdrawn = (source.transcription && source.provider === '国务院 · State Council (2013)' && !registerIds.has(slug)) ||
      (source.collection === 'sparse-city-profiles' && !sparseIds.has(slug)) ||
      (source.collection === 'rated-visitor-profiles' && !ratedProfileIds.has(slug)) ||
      (['regional-visitor-profiles', 'mct-visitor-profiles'].includes(source.collection) && visitorSources.get(slug) !== source.url)
    if (withdrawn) {
      delete patch['description_' + language]
      delete patch.description_sources[language]
    }
  }
  if (patch.official_visitor_url && !ministryProfiles.some(row => row.slug === slug)) delete patch.official_visitor_url
  if (patch.description_sources && !Object.keys(patch.description_sources).length) delete patch.description_sources
  if (!Object.keys(patch).length) delete voyagePatches[slug]
}
const followup = await recorder.json('scripts/data/coordinate-followup.json')
resetPointLinks(followup, voyagePatches)
const original = assembleCatalog(seed, extras)
const byId = new Map(original.map(place => [place.slug, place]))
const sourceConfig = await recorder.json('data-records/sources.json')
const sourceById = new Map(sourceConfig.sources.map(source => [source.id, source]))
const regionDetails = new Map()
async function details(place) {
  if (place.source_id !== 'openstreetmap') return {}
  const region = getRegion(place.province_zh).id
  if (!regionDetails.has(region)) regionDetails.set(region, await load('osm-details/' + region))
  return regionDetails.get(region)[place.slug] ?? {}
}
const sha = text => createHash('sha256').update(text).digest('hex')
for (const [sourceId, evidence] of Object.entries(review.officialEvidence)) {
  const source = sourceById.get(sourceId)
  assert.equal(source?.url, evidence.url)
  assert.equal(source?.version, evidence.sourceVersion)
  const bytes = await readFile(source.rawPatterns[0]).catch(error => {
    if (error.code !== 'ENOENT') throw error
  })
  if (bytes) assert.equal(sha(bytes), evidence.sha256, 'Reviewed source changed: ' + sourceId)
}
const patchFor = slug => voyagePatches[slug] ??= {}

// Keep the publisher's source database intact. The ODbL coordinate belongs to
// the attributed supplement. Seed, national and local views merge this same patch.
for (const decision of review.coordinates) {
  const place = base.find(place => place.slug === decision.slug)
  assert.equal(place?.name_zh, decision.name)
  assert.deepEqual([place.latitude, place.longitude], decision.previous, 'Source coordinates changed; review again')
  const patch = enrichments[place.slug] ??= {}
  if (!decision.osmSlug) {
    Object.assign(patch, { coordinate_status: 'unverified', coordinate_review_url: decision.identityUrl })
    continue
  }
  const target = byId.get(decision.osmSlug)
  assert.equal(target?.name_zh, decision.osmName)
  assert.equal(target.province_zh, place.province_zh)
  assert.equal(target.city_zh, place.city_zh)
  if (decision.district) {
    assert.equal(target.district_zh, decision.district)
    if (target.city_en && !place.city_en && !patch.city_en) patch.city_en = target.city_en
  }
  assert.equal((await details(target)).source_url, decision.coordinateUrl)
  assert.deepEqual([target.latitude, target.longitude], decision.representative)
  Object.assign(patch, { latitude: target.latitude, longitude: target.longitude, coordinate_source: 'openstreetmap',
    coordinate_source_url: decision.coordinateUrl, coordinate_review_url: decision.identityUrl })
  delete patch.coordinate_status
  if (decision.aliases) patch.aliases = [...new Set([...(patch.aliases ?? []), ...decision.aliases])]
  // A named lake can locate the wider destination while retaining its own identity.
  if (decision.component) {
    assert(!target.grade && !target.duplicate_of && target.subtype === 'lake')
    continue
  }
  const equivalent = patchFor(target.slug)
  assert(!equivalent.duplicate_of || equivalent.duplicate_of === place.slug)
  Object.assign(equivalent, { duplicate_of: place.slug, duplicate_kind: 'scenic-area' })
}

for (const entry of review.profiles) {
  const place = byId.get(entry.slug)
  assert.equal(place?.name_zh, entry.name)
  assert.equal(place.province_zh, entry.region)
  const text = entry.textByLanguage ?? { [entry.language]: entry.text }
  if (entry.sourceTextSha256) {
    assert.equal(sha(place['description_' + entry.sourceLanguage] || ''), entry.sourceTextSha256,
      'Original text changed; recheck translation for ' + place.slug)
    const originalSource = place.description_sources?.[entry.sourceLanguage]
    assert.equal(originalSource?.url, entry.source.url, place.slug)
    assert.equal(originalSource?.record, entry.source.record, place.slug)
    assert.equal(originalSource?.revision, entry.source.revision, place.slug)
  }
  const patch = patchFor(place.slug)
  for (const [language, body] of Object.entries(text)) {
    const field = 'description_' + language
    assert(!place[field] || place[field] === body, 'A different translation already exists for ' + place.slug)
    patch[field] = body
    const sources = patch.description_sources ??= { ...place.description_sources }
    sources[language] = { ...entry.source, source_language: entry.sourceLanguage,
      ...(language !== entry.sourceLanguage ? { translation_by: 'Seekscape' } : {}) }
  }
}

// Join the dated register to existing places without replacing a richer description.
const registerUrl = sourceById.get('national-heritage-2013').url
const registerTypes = ['', '古遗址', '古墓葬', '古建筑', '石窟寺及石刻', '近现代重要史迹及代表性建筑', '其他文物']
const registerTypesEn = ['', 'archaeological sites', 'historic tombs', 'historic architecture',
  'cave temples and stone carvings', 'modern historic sites and architecture', 'other protected sites']
for (const row of register.matches) {
  const place = byId.get(row.slug)
  assert.equal(place?.name_zh, row.name)
  assert(place.district_zh && [place.province_zh + place.district_zh,
    place.province_zh + place.city_zh + place.district_zh].includes(row.address), row.slug)
  const type = Number(row.record.split('-')[2])
  const existing = { ...place, ...await details(place) }
  const notes = {
    zh: row.name + '位于' + row.address + '。第七批全国重点文物保护单位名录记载的年代为' + row.era + '，类别为' + registerTypes[type] + '。',
    en: 'The 2013 national heritage register lists this place in its ' + registerTypesEn[type] + ' category (entry ' + row.record + ').',
  }
  for (const lang of ['zh', 'en']) {
    if (existing['description_' + lang] && existing.description_sources?.[lang]?.provider !== '国务院 · State Council (2013)') continue
    const patch = patchFor(row.slug)
    patch['description_' + lang] = notes[lang]
    const sources = patch.description_sources ??= { ...existing.description_sources }
    sources[lang] = { provider: '国务院 · State Council (2013)', url: registerUrl,
      record: row.record, source_language: 'zh', transcription: 'https://zh.wikisource.org/w/index.php?oldid=' + register.revision,
      ...(lang === 'en' ? { translation_by: 'Seekscape' } : {}) }
  }
}

for (const row of sparseProfiles) {
  const place = byId.get(row.slug)
  assert.equal(place?.name_zh, row.name)
  assert.equal(place.province_zh, row.province)
  assert.equal(place.city_zh, row.city)
  const [lat, lon] = row.coordinates
  const offsetKm = 111.2 * Math.hypot(lat - place.latitude, (lon - place.longitude) * Math.cos(lat * Math.PI / 180))
  const existing = { ...place, ...await details(place) }
  if (existing.wikidata_id) assert.equal(existing.wikidata_id, row.qid, row.slug)
  assert(offsetKm <= (existing.wikidata_id ? 2 : .25), row.slug)
  if (existing.description_zh && existing.description_sources?.zh?.collection !== 'sparse-city-profiles') continue
  const patch = patchFor(place.slug)
  patch.description_zh = row.text
  const sources = patch.description_sources ??= { ...existing.description_sources }
  sources.zh = { provider: 'Wikipedia', url: 'https://zh.wikipedia.org/w/index.php?oldid=' + row.revision,
    revision: row.revision, license: 'CC BY-SA 4.0', license_url: 'https://creativecommons.org/licenses/by-sa/4.0/',
    source_language: 'zh', collection: 'sparse-city-profiles' }
}

for (const row of visitorProfiles) {
  const place = byId.get(row.slug)
  assert.equal(place?.name_zh, row.name)
  assert.equal(place.city_zh, row.city)
  const patch = patchFor(place.slug)
  const { provider, url, collection } = row
  const existing = { ...place, ...await details(place) }
  for (const lang of ['zh', 'en']) {
    // Preserve existing substantive prose. These records were reviewed for missing Chinese introductions.
    if (existing['description_' + lang] && existing.description_sources?.[lang]?.url !== url) continue
    patch['description_' + lang] = row[lang]
    const sources = patch.description_sources ??= { ...existing.description_sources }
    sources[lang] = { provider, url, collection, ...(row.id ? { record: String(row.id) } : {}),
      source_language: 'zh', ...(lang === 'en' ? { translation_by: 'Seekscape' } : {}) }
  }
  if (row.id) patch.official_visitor_url = url
}

const knownNames = new Map()
for (const place of original) {
  for (const name of [place.name_zh, place.name_en, ...(place.aliases ?? [])].filter(Boolean)) {
    const key = place.province_zh + '|' + normalizeName(name)
    const ids = knownNames.get(key) ?? new Set()
    ids.add(place.slug)
    knownNames.set(key, ids)
  }
}
for (const decision of review.cityCandidates) {
  if (decision.decision === 'pending') continue
  const s = decision.source
  const guide = { url: 'https://' + s.language + '.wikivoyage.org/wiki/' + encodeURIComponent(s.article.replaceAll(' ', '_')),
    kind: 'travelGuide', provider: 'Wikivoyage', language: s.language }
  if (decision.decision === 'add') {
    assert.equal(getRegion(s.province_zh)?.id, decision.region)
    assert(s.city_zh && s.district_zh && s.snapshot && s.revision && s.name_en && Number.isFinite(s.latitude) && Number.isFinite(s.longitude))
    for (const name of [decision.name, s.name_en, ...(decision.aliases ?? [])]) {
      const collisions = knownNames.get(s.province_zh + '|' + normalizeName(name))
      assert(!collisions || [...collisions].every(slug => slug === decision.slug), 'Recheck duplicate candidate ' + name)
    }
    const existing = byId.get(decision.slug)
    if (existing) {
      assert.equal(existing.name_zh, decision.name)
      assert.equal(existing.source_revision, s.revision)
      assert.deepEqual([existing.latitude, existing.longitude], [s.latitude, s.longitude])
      continue
    }
    const place = { slug: decision.slug, name_zh: decision.name, name_en: s.name_en, name_en_source: 'source',
      pinyin: pinyin(decision.name, { toneType: 'none' }), aliases: decision.aliases, province_zh: s.province_zh, province_en: s.province_en,
      city_zh: s.city_zh, city_en: s.city_en, district_zh: s.district_zh, latitude: s.latitude, longitude: s.longitude,
      scope: decision.scope, categories: [decision.category], grade: null, source_id: 'wikivoyage', coordinate_source: 'wikivoyage',
      source_url: guide.url, source_revision: s.revision, source_snapshot: s.snapshot.slice(0, 10),
      profile_url: '', guide_url: '', guide_links: { [s.language]: guide } }
    voyage.push(place)
    byId.set(place.slug, place)
    continue
  }
  const place = byId.get(decision.slug)
  assert.equal(place?.province_zh, s.province_zh)
  assert(!place.city_zh || place.city_zh === s.city_zh, place.slug)
  const detail = await details(place)
  if (s.wikidata_id && (detail.wikidata_id || place.wikidata_id)) assert.equal(detail.wikidata_id || place.wikidata_id, s.wikidata_id)
  const patch = patchFor(place.slug)
  if (decision.aliases) assert.equal(place.district_zh, s.district_zh)
  if (place.name_zh !== decision.name || decision.aliases) {
    const names = place.name_zh === decision.name ? [] : [decision.name]
    const upstream = extra.find(row => row.slug === place.slug)
    patch.aliases = [...new Set([...(upstream?.aliases ?? []), ...(place.aliases ?? []), ...names, ...(decision.aliases ?? [])])]
  }
  if (!(detail.guide_links?.[s.language] || place.guide_links?.[s.language])) (patch.guide_links ??= {})[s.language] = guide
}

const coverageReview = await recorder.json('scripts/data/coverage-review-2026-12.json')
for (const entry of review.ratings) {
  const matches = catalog.filter(row => row.name_zh === entry.name_zh && row.source_url === entry.source_url && row.snapshot === entry.snapshot)
  assert.equal(matches.length, 1, 'Changed official record ' + entry.name_zh)
  const row = matches[0]
  assert.equal(row.grade, entry.grade)
  assert.equal(row.province_zh, entry.province_zh)
  assert.equal(row.city_zh, entry.city_zh)
  assert.equal(row.district_zh, entry.district_zh)
  if (entry.decision === 'pending') {
    // A later review may resolve the original ambiguity. Only allow the exact
    // source row and destination reviewed below, retaining the old candidates.
    const resolved = coverageReview.ratings.find(next => next.name_zh === row.name_zh &&
      next.source_url === row.source_url && next.snapshot === row.snapshot && next.slug === row.slug)
    if (resolved) {
      assert.deepEqual(new Set(row.candidates), new Set([...entry.candidates, resolved.slug]))
      continue
    }
    assert.equal(row.status, 'unresolved', row.name_zh)
    assert.deepEqual(new Set(row.candidates), new Set(entry.candidates))
    continue
  }
  if (entry.decision === 'withhold') {
    assert(!row.slug || row.slug === entry.previousSlug)
    if (row.candidates) assert.deepEqual(new Set(row.candidates), new Set(entry.candidates))
    const old = grades[entry.previousSlug]
    assert(!old || (old.grade_official_name === row.name_zh && old.grade_snapshot === row.snapshot))
    delete grades[entry.previousSlug]
    // Fresh imports may have withheld the feature before this manual review.
    // Use the same field order as an upgrade from a previously matched row.
    for (const key of ['slug', 'latitude', 'longitude', 'coordinate_source', 'match', 'candidates', 'reason']) delete row[key]
    Object.assign(row, { status: 'unresolved', candidates: entry.candidates, reason: entry.reason })
    continue
  }
  const place = byId.get(entry.slug)
  if (row.candidates) assert.deepEqual(new Set(row.candidates), new Set(entry.candidates))
  assert(place && place.province_zh === row.province_zh && adminName(place.city_zh) === adminName(row.city_zh), row.name_zh)
  assert(entry.candidates.includes(place.slug))
  assert(!row.slug || row.slug === place.slug)
  assert(!['peak', 'pavilion', 'lake', 'cave_entrance', 'trail'].includes(place.subtype))
  const patch = gradePatch(place, row, metadata.snapshot)
  if (patch) grades[place.slug] = patch
  Object.assign(row, { status: patch ? 'matched' : 'matched-newer-rating-preserved', slug: place.slug, latitude: place.latitude,
    longitude: place.longitude, coordinate_source: place.coordinate_source, match: 'reviewed-designated-site', candidates: entry.candidates })
  delete row.reason
}

// Keep the dated roster row and its candidate, even when a former name-only
// assignment must be withheld. Source or subject changes require a fresh review.
const holds = await recorder.json('scripts/data/rating-subject-holds.json')
for (const hold of holds) {
  const { slug, official, reason } = hold
  const place = byId.get(slug)
  assert(place && namesFacility(place), slug)
  for (const key of ['name_zh', 'name_en']) assert.equal(place[key], hold[key], slug)
  for (const key of ['province_zh', 'city_zh', 'district_zh']) assert.equal(place[key], official[key], slug)
  assert.deepEqual([place.longitude, place.latitude], hold.coordinates, slug)
  assert.equal((await details(place)).source_url, hold.osmUrl, slug)
  const rows = catalog.filter(row => Object.entries(official).every(([k,v]) => row[k] === v))
  assert.equal(rows.length, 1, slug)
  const [row] = rows
  if (row.slug) {
    assert.equal(row.slug, slug)
    assert.equal(row.match, hold.previousMatch)
    assert.deepEqual(grades[slug], gradePatch({ ...place, grade: null }, official))
    delete grades[slug]
  } else {
    assert.equal(row.status, 'unresolved')
    assert.equal(row.reason, reason)
    assert.deepEqual(row.candidates, [slug])
    assert(!grades[slug])
  }
  for (const key of ['slug', 'latitude', 'longitude', 'coordinate_source', 'match', 'reason', 'candidates']) delete row[key]
  Object.assign(row, { status: 'unresolved', reason, candidates: [slug] })
  patchFor(slug).coordinate_status = 'unverified'
}

const currentReview = await recorder.json('scripts/data/search-and-rating-review.json')
for (const entry of currentReview.aliases) {
  const place = byId.get(entry.slug)
  assert.equal(place?.name_zh, entry.name)
  const patch = enrichments[entry.slug] ??= {}
  patch.aliases = [...new Set([...(place.aliases ?? []), ...entry.aliases])]
}
const proposal = currentReview.proposal
const compiled = base.find(place => place.slug === proposal.slug)
assert.equal(compiled?.name_zh, proposal.name)
assert.equal(compiled.grade, proposal.compiledGrade)
assert.equal(metadata.snapshot, proposal.compilationDate, 'Recheck proposal against the new compilation')
assert(!grades[proposal.slug], 'Reconcile with the new official rating')
const notice = sourceById.get(proposal.sourceId)
const evidence = await readFile(notice.rawPatterns[0]).catch(error => {
  if (error.code !== 'ENOENT') throw error
})
if (evidence) assert.equal(sha(evidence), proposal.sha256)
Object.assign(enrichments[proposal.slug] ??= {}, {
  grade: null, grade_snapshot: null, grade_proposal: { grade: proposal.compiledGrade, date: proposal.date, url: notice.url },
})
const coverageUpdate = await applyReviewedGaps({ review: coverageReview, byId, enrichments, patches: voyagePatches,
  seedIds: new Set([...base, ...extra].map(place => place.slug)), catalog, grades, metadata, details })
coverageUpdate.ratedVisitorProfiles = await applyRatedProfiles({ review: ratedProfiles, byId, patches: voyagePatches, grades, details })
for (const row of locations.englishLabels) {
  const place = base.find(item => item.slug === row.slug)
  assert.equal(place?.name_en, row.previous)
  const patch = enrichments[row.slug]
  assert(!patch.name_en || patch.name_en === row.label, row.slug)
  patch.name_en = row.label
  patch.aliases = [...new Set([...(patch.aliases ?? []), row.previous])]
}
applyLocationNotes({ review: locations, byId, patchFor, sourceById, enrichments })
const restored = await applyPointFollowup(followup, byId, base, enrichments, patchFor)
const places = assembleCatalog(seed, extras)
const unique = new Set(places.map(p => p.slug))
assert.equal(unique.size, places.length)
for (const place of original) assert(unique.has(place.slug))
for (const entry of review.profiles) {
  const place = places.find(p => p.slug === entry.slug)
  assert(place.description_zh && place.description_en, entry.slug)
}
const matched = catalog.filter(row => row.status !== 'unresolved')
assert.equal(new Set(matched.map(row => row.slug)).size, matched.length)
metadata.totalCount = places.length
metadata.expansionCount = additional.length + voyage.length
metadata.ratingMatchCount = matched.length
for (const group of metadata.ratingSnapshots) {
  group.matched = matched.filter(row => row.province_zh === group.province && row.snapshot === group.date && (!group.city || row.city_zh === group.city)).length
}
for (const source of metadata.sources) {
  if (source.role === 'ratings') source.matchedCount = matched.filter(row => row.source_url === source.url).length
  if (source.id === 'wikivoyage') source.count = voyage.length
}
metadata.regionCounts = Object.fromEntries(REGIONS.map(region => [region.id, places.filter(p => p.province_zh === region.name_zh).length]))
metadata.gradeCounts = Object.fromEntries(['5A', '4A', '3A', '2A', '1A'].map(grade => [grade, places.filter(p => p.grade === grade).length]))
metadata.destinationReview = { date: locations.reviewedOn, profiles: review.profiles.length + locations.profiles.length, ratingDecisions: review.ratings.length,
  cityCandidates: review.cityCandidates.length, newPlaces: review.cityCandidates.filter(row => row.decision === 'add').length,
  coordinateSources: review.coordinates.map(row => ({ slug: row.slug, identitySource: sourceById.get(row.evidenceId).url,
    ...(row.osmSlug ? { coordinateSource: row.coordinateUrl, license: row.license, sourceSnapshot: row.coordinateSnapshot } : { status: 'unverified' }) })) }
for (const item of restored) {
  const source = metadata.destinationReview.coordinateSources.find(p => p.slug === item.slug)
  if (source) {
    delete source.status
    const { revision, revisionTime } = followup.records.find(p => p.slug === item.slug)
    Object.assign(source, item, { license: 'CC BY-SA 4.0', revision, sourceSnapshot: revisionTime })
  }
}
audit.coordinateFollowup = { date: followup.date, restored, held: followup.records.filter(r => r.decision === 'hold').map(r => r.slug) }
Object.assign(audit, { ratingSubjectHolds: holds.map(({slug, reason, reviewDate}) => ({slug, reason, reviewDate})), coverageUpdate, matchedRatings: matched.length, ratingPatches: Object.keys(grades).length, unresolvedRatings: catalog.length - matched.length,
  ratingSnapshots: metadata.ratingSnapshots, addedPlaces: metadata.expansionCount + ratedOsm.length, totalPlaces: places.length,
  gradeCounts: metadata.gradeCounts, destinationReview: metadata.destinationReview })
audit.addedBySource.wikivoyage = voyage.length
audit.guideEnrichmentCount = Object.values(voyagePatches).filter(p => p.guide_links && Object.keys(p.guide_links).length).length
audit.categories = {}
for (const place of places) { const key = getCategories(place)[0]; audit.categories[key] = (audit.categories[key] || 0) + 1 }

const results = [['additional-enrichments', voyagePatches], ['grade-enrichments', grades], ['ratings-catalog', catalog], ['wikivoyage-places', voyage]]
for (const [name, value] of results) {
  const bytes = Buffer.from(JSON.stringify(value))
  const gzip = gzipSync(bytes, { level: 9 })
  audit.datasetSizes[name + '.json'] = { bytes: bytes.length, gzipBytes: gzip.length }
  await recorder.atomic(directory + name + '.json', bytes)
  await recorder.atomic(directory + name + '.json.gz', gzip)
}
for (const [name, value, indent] of [['enrichments', enrichments], ['metadata', metadata, 2], ['expansion-audit', audit, 2]]) {
  await recorder.atomic(directory + name + '.json', JSON.stringify(value, null, indent))
}
const sourceNoticePath = directory + 'SOURCES-additional.txt'
const priorNotice = await readFile(sourceNoticePath, 'utf8')
const noticeMarker = 'Destination identity and profiles (2026-11-25):'
if (!priorNotice.includes(noticeMarker)) {
  const notice = [
    noticeMarker,
    'Wanfo Lake: Seekscape uses the WGS84 representative of OSM way 1512884359 in the enrichment overlay. © OpenStreetMap contributors, ODbL 1.0. https://www.openstreetmap.org/way/1512884359 and https://opendatacommons.org/licenses/odbl/1-0/. The original Lore Routes snapshot retains its original fields.',
    'English adaptations of Taiwan Tourism Administration records: Government Data Open License 1.0, https://data.gov.tw/license . The attribution in each translated entry retains the official record and source snapshot. Wikipedia adaptations retain CC BY-SA 4.0 attribution and language-specific revisions.',
    'The two Tianjin municipal accounts are Seekscape summaries of public facts. The local source pages and PDF retain their original rights. Added Wikivoyage records retain their language edition and revision, CC BY-SA 4.0.',
    'Decisions on 50 profiles, 50 rating subjects and 20 city listings: scripts/data/destinations-2026-11.json in the source repository.',
  ]
  await recorder.atomic(sourceNoticePath, priorNotice.trimEnd() + '\n\n' + notice.join('\n') + '\n')
}
const noticeHeading = 'Regional outing profiles:'
const notices = await readFile(sourceNoticePath, 'utf8')
const regionalNotice = [
  noticeHeading,
  'Seventh national heritage register (2013), State Council: ' + registerUrl,
  'Digitized table: https://zh.wikisource.org/w/index.php?oldid=' + register.revision + '. Only factual identifiers, dates, categories and locations are used. Chinese and English summaries by Seekscape.',
  'Ministry of Culture and Tourism and regional visitor profiles: Seekscape summaries of public facts. Each profile links to its individual government or cultural source.',
  'Locality review (2026-12-12) by Seekscape. City assignments use © OpenStreetMap contributors, ODbL 1.0 (https://www.openstreetmap.org/copyright), Wikidata (CC0), GeoNames (CC BY 4.0) and the Macau guide on Wikivoyage (revision 5430897, CC BY-SA 4.0). See scripts/data/city-gaps.json for source IDs and geometry versions.',
  'Reviewed scenic area names and ratings use the ministry and local rosters recorded in scripts/data/coverage-review-2026-12.json. Official records do not rate the individual features inside a scenic area.',
  'Chinese and English adaptations by Seekscape of texts by Wikipedia contributors, CC BY-SA 4.0 (https://creativecommons.org/licenses/by-sa/4.0/). The description source in each record links to the credited article revision.',
  'Selected visitor profiles also adapt individual listings by Wikivoyage contributors under CC BY-SA 4.0 (https://creativecommons.org/licenses/by-sa/4.0/). Each adaptation by Seekscape credits the original language edition and article revision. See scripts/data/rated-visitor-profiles.json.',
  '2026-12-20: Scenic area polygons, Tianchi lake and Biancheng town coordinates © OpenStreetMap contributors (ODbL 1.0, 2026-10-02). See scripts/data/location-review.json for feature IDs and holds. New Haikou coordinates from Wikivoyage contributors, https://en.wikivoyage.org/w/index.php?oldid=5403545 (CC BY-SA 4.0). Public-source summaries by Seekscape.',
  'Additional Chinese excerpts from Wikipedia: CC BY-SA 4.0, https://creativecommons.org/licenses/by-sa/4.0/. Individual article revisions are linked in each entry.',
  'Coordinate follow-up (2026-12-20): Wikivoyage contributors (CC BY-SA 4.0), https://en.wikivoyage.org/w/index.php?oldid=5389593 and https://en.wikivoyage.org/w/index.php?oldid=5248759. Taiwan Tourism Administration, https://data.gov.tw/dataset/7777 (Government Data Open License 1.0). © OpenStreetMap contributors, ODbL 1.0. Overture Maps Places 2026-09-23.1, Meta, CDLA-Permissive-2.0. See scripts/data/coordinate-followup.json for source IDs and corrections.',
].join('\n')
const previousBlock = /Regional outing profiles:[^\n]*(?:\n(?!\n)[^\n]+)*/
const updated = notices.includes(noticeHeading) ? notices.replace(previousBlock, regionalNotice) : notices.trimEnd() + '\n\n' + regionalNotice + '\n'
if (updated !== notices) await recorder.atomic(sourceNoticePath, updated)
console.log('December coverage review', coverageUpdate)
console.log('Reviewed', review.coordinates.length, 'coordinates,', metadata.destinationReview.profiles, 'profiles,',
  review.ratings.length, 'rating subjects and', review.cityCandidates.length, 'city candidates;', places.length, 'places,', matched.length, 'official matches')
