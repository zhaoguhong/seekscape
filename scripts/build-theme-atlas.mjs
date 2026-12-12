import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { recorder } from './lib/provenance.mjs'
import { assembleCatalog } from '../src/lib/datasets.ts'
import { addHongKongTrailThemes } from './lib/hk-trail-themes.mjs'
import { TOPICS } from '../src/lib/themes.ts'
import { getRegion, REGIONS } from '../src/lib/regions.ts'

const read = async name => JSON.parse(await readFile(`public/data/${name}.json`, 'utf8'))
const [base, extra, enrichments, metadata, index, additional, ratedOsm, grades, voyage, voyagePatches] = await Promise.all(
  ['scenic-areas', 'open-places', 'enrichments', 'metadata', 'osm-index', 'additional-places', 'rated-osm-places', 'grade-enrichments', 'wikivoyage-places', 'additional-enrichments'].map(read))
const catalog = assembleCatalog({base, extra, enrichments, metadata}, {index, additional, ratedOsm, grades, voyage, voyagePatches})
const guide = await recorder.json('scripts/data/theme-guide.json')
addHongKongTrailThemes(guide,catalog)
const world = await read('world-places')
const sections = await recorder.json('scripts/data/world-landmarks.json')
const worldIds = new Set(world.map(p => p.slug))
for (const [key, section] of Object.entries(sections)) {
  const members = [...section.places.map(p => p.qid), ...(section.include ?? [])]
    .map(id => /^Q\d+$/.test(id) ? 'wd-' + id.toLowerCase() : id)
  guide.themes.push({ id: 'world-' + key, scope: 'world', kind: 'editorial', topics: [section.topic],
    name: section.name, description: section.description, members })
}
const ids = new Set(guide.themes.flatMap(theme => theme.members))
const places = Object.fromEntries(world.map(place => {
  // Full source citations are in the place catalog. Theme cards need only
  // the membership, map, search and visitor-facing reference fields.
  const { description_sources, source_snapshot, has_guide, ...card } = place
  return [place.slug, card]
}))
assert.equal(worldIds.size, world.length)
assert.ok(world.every(p => ids.has(p.slug)), 'Every international place must belong to a theme')
assert.ok(catalog.every(p => !worldIds.has(p.slug)), 'International ID collides with the domestic catalog')
for (const area of catalog) {
  if (!ids.has(area.slug)) continue
  const note = guide.places[area.slug]
  assert(note?.description.zh && note.description.en && note.name.zh && note.name.en, `Incomplete member: ${area.slug}`)
  assert(getRegion(area.province_zh) && Number.isFinite(area.latitude) && Number.isFinite(area.longitude), area.slug)
  // The editorial label may describe a view within the catalog's wider site.
  // Keep official grades and original names on the linked catalog entry.
  const { slug, pinyin, province_zh, province_en, city_zh, city_en, latitude, longitude, coordinate_source, coordinate_source_url, coordinate_precision,
    source_id, source_url, profile_url, guide_url, guide_links, osm_id, geonames_id, wikidata_id, overture_id } = area
  places[slug] = { slug, pinyin, province_zh, province_en, city_zh, city_en, latitude, longitude, coordinate_source, coordinate_source_url, coordinate_precision,
    source_id, source_url, profile_url, guide_url, guide_links, osm_id, geonames_id, wikidata_id, overture_id,
    grade: null, name_zh: note.name.zh, name_en: note.name.en, description_zh: note.description.zh, description_en: note.description.en }

}

// The compact OSM index carries only a guide flag. Reuse the exact language
// links already published for this ID, keeping any curated link for that language.
const osmMembers = Object.values(places).filter(place => place.source_id === 'openstreetmap')
for (const region of REGIONS) {
  const details = await read('osm-details/' + region.id)
  for (const place of osmMembers) {
    if (getRegion(place.province_zh)?.id !== region.id) continue
    const links = details[place.slug]?.guide_links
    if (links) place.guide_links = { ...links, ...place.guide_links }
  }
}

for (const members of Object.values(sections).map(s => s.include ?? [])) {
  for (const id of members.filter(id => !/^Q\d+$/.test(id))) assert.ok(places[id], 'Unresolved shared domestic place: ' + id)
}
const missing = [...ids].filter(id => !places[id])
assert.deepEqual(missing, [], 'Unresolved theme member IDs: ' + missing.join(', '))
assert.equal(new Set(guide.themes.map(theme => theme.id)).size, guide.themes.length)
for (const theme of guide.themes) {
  assert(theme.members.length >= 2 && new Set(theme.members).size === theme.members.length, theme.id)
  assert(theme.topics?.length && theme.topics.every(topic => Object.hasOwn(TOPICS, topic)), theme.id)
  const coordinates = theme.members.map(id => [places[id].longitude, places[id].latitude].join(','))
  assert.equal(new Set(coordinates).size, theme.members.length, 'Coincident theme markers: ' + theme.id)
  assert(theme.description.zh && theme.description.en && theme.name.zh && theme.name.en, theme.id)
  assert(theme.kind !== 'documented' || theme.source?.startsWith('https://'), theme.id)
}
// Preserve the canonical names, grades and categories when a theme member
// is opened in the general explorer before the national catalog is ready.
const seedIds = new Set([...base, ...extra].map(place => place.slug))
const preview = catalog.filter(place => ids.has(place.slug) && !seedIds.has(place.slug))
await recorder.atomic('public/data/theme-atlas.json', JSON.stringify({ themes: guide.themes, places, preview }) + '\n')
console.log(`Theme atlas: ${guide.themes.length} themes, ${ids.size} unique catalog IDs`)
