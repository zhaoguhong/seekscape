import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { gzipSync } from 'node:zlib'
import { osmViews } from './lib/osm-views.mjs'
import * as OpenCC from 'opencc-js'
import { pinyin } from 'pinyin-pro'
import { REGIONS, getRegion } from '../src/lib/regions.ts'
import { getCategories, getScope } from '../src/lib/scenic.ts'

const root = new URL('../', import.meta.url)
const cache = new URL('.cache/osm/', root)
const destination = new URL('public/data/', root)
const read = async (name, dir = destination) => JSON.parse(await readFile(new URL(name, dir), 'utf8'))
const simplify = OpenCC.Converter({ from: 'tw', to: 'cn' })
const normalized = (name) => simplify(name).normalize('NFKC').replace(/[\s·（）()，,;；\-_]/g, '').toLowerCase()
const distance = (a, b) => {
  const rad = Math.PI / 180
  const dy = (a.latitude - b.latitude) * rad
  const dx = (a.longitude - b.longitude) * rad
  return 12742 * Math.asin(Math.min(1, Math.sqrt(Math.sin(dy / 2) ** 2 + Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin(dx / 2) ** 2)))
}
const transliterate = (name) => pinyin(name, { toneType: 'none', nonZh: 'consecutive' })
const wikiLink = (title, language) => ({ url: `https://${language}.wikipedia.org/wiki/${encodeURIComponent(title.replaceAll(' ', '_'))}`, language, provider: 'Wikipedia', kind: 'encyclopedia' })
function guides(tags) {
  const result = {}
  for (const language of ['zh', 'en']) {
    const dedicated = tags[`wikipedia:${language}`]
    const tagged = tags.wikipedia?.startsWith(`${language}:`) ? tags.wikipedia.slice(language.length + 1) : undefined
    const title = dedicated?.replace(new RegExp(`^${language}:`), '') || tagged
    if (title && !/^(https?:|Special:|Category:)/i.test(title)) result[language] = wikiLink(title, language)
  }
  return result
}
const nameTag = (tags) => tags['name:zh-Hans'] || tags['name:zh'] || tags['name:zh-Hant'] || tags.name || tags['name:en']
const existing = [...await read('scenic-areas.json'), ...await read('open-places.json')]
const enrichments = await read('enrichments.json')
const known = existing.map((p) => ({ ...p, ...enrichments[p.slug] }))
const assigned = await read('assigned-places.json', cache)
const audit = await read('assignment-audit.json', cache)
const verifiedLinks = (await read('verified-place-links.json', cache)).patches
const knownByWiki = new Map(known.filter((p) => p.wikidata_id).map((p) => [p.wikidata_id, p]))
const byName = new Map()
const addName = (p) => {
  const key = `${getRegion(p.province_zh)?.id}:${normalized(p.name_zh)}`
  const entries = byName.get(key) || []
  entries.push(p)
  byName.set(key, entries)
}
known.forEach(addName)
const shortId = (id) => `osm-${id[0]}${id.split('/')[1]}`
// Nodes are preferred over a second polygon marker for the same named object.
// Separate named peaks, temples and viewpoints inside a scenic area stay separate.
assigned.sort((a, b) => (a.id.startsWith('node/') ? 0 : a.id.startsWith('relation/') ? 1 : 2) - (b.id.startsWith('node/') ? 0 : b.id.startsWith('relation/') ? 1 : 2) || a.id.localeCompare(b.id))
const places = []
const duplicateMap = []
const admissionRejected = []
const trailByEndpoint = new Map()
for (const raw of assigned) {
  const tags = raw.tags
  const region = REGIONS.find((r) => r.id === raw.region_id)
  const originalName = nameTag(tags)
  const name = simplify(originalName).trim()
  if (['rock', 'stone'].includes(raw.kind[1]) && !['attraction', 'viewpoint'].includes(tags.tourism) && !tags.historic &&
      (/^(?:boulder|rock|stone)\s*#?\s*\d+(?:\.\d+)?$/i.test(name) || /^\d{4}年.*(?:落石|塌方|滑坡|崩塌)/.test(name))) {
    admissionRejected.push({ id: raw.id, name, region: raw.region_id, reason: 'Numbered rock or dated incident annotation, without a tourism identity' })
    continue
  }
  const py = tags['name:zh_pinyin'] || transliterate(name)
  const sourceEnglish = tags['name:en'] && !/[\p{Script=Han}]/u.test(tags['name:en']) ? tags['name:en'].trim() : ''
  const english = sourceEnglish || py.replace(/\b[a-z]/g, (c) => c.toUpperCase())
  const city = raw.city && nameTag(raw.city)
  const district = raw.district && nameTag(raw.district)
  const point = {
    slug: shortId(raw.id), name_zh: name, name_en: english, pinyin: py,
    province_zh: region.name_zh, province_en: region.name_en,
    city_zh: city ? simplify(city) : ['beijing', 'tianjin', 'shanghai', 'chongqing'].includes(region.id) ? region.name_zh : '',
    city_en: raw.city?.['name:en']?.replace(/ City$/, '') || '',
    grade: null, latitude: Number(raw.point[1].toFixed(7)), longitude: Number(raw.point[0].toFixed(7)),
    coordinate_source: 'openstreetmap', profile_url: '', guide_url: '',
    categories: [raw.kind[0]], subtype: raw.kind[1], scope: raw.kind[2],
    source_id: 'openstreetmap', source_url: `https://www.openstreetmap.org/${raw.id}`,
    osm_id: raw.id, administrative_source: raw.administrative_source,
    name_en_source: sourceEnglish ? 'source' : 'transliteration',
  }
  if (district) point.district_zh = simplify(district)
  const aliases = [originalName, tags.alt_name, tags.old_name, tags.loc_name, tags.official_name].filter(Boolean).flatMap((s) => s.split(';')).filter((s) => s !== name && s !== english)
  if (aliases.length) point.aliases = [...new Set(aliases)]
  if (/^Q\d+$/.test(tags.wikidata ?? '')) point.wikidata_id = tags.wikidata
  const links = guides(tags)
  if (Object.keys(links).length) point.guide_links = links
  const patch = verifiedLinks[raw.id]
  if (patch) {
    point.guide_links = { ...point.guide_links, ...patch.guide_links }
    point.aliases = [...new Set([...(point.aliases || []), ...patch.aliases])]
    if (patch.categories) point.categories = patch.categories
  }
  if (['rock', 'stone'].includes(point.subtype) && /刻石|刻字|碑|雕塑|雕像|造像/.test(name)) { point.categories = ['culture']; point.subtype = 'heritage' }
  // A named exhibition inside a temple is distinct from its worship halls.
  if (point.categories[0] === 'religious' && /博物馆|博物院|文物展厅|美术馆|展览馆/.test(name)) {
    point.categories = ['museum']; point.subtype = /美术馆/.test(name) ? 'gallery' : 'museum'
    point.classification_note = 'Named museum or exhibition within a religious site'
  }
  if (point.categories[0] === 'attraction' && /景区|景區|风景名胜区|風景名勝區|scenic area/i.test(name)) point.scope = 'site'
  const elevation = Number(tags.ele?.replace(/\s*m$/, ''))
  if (tags.ele && Number.isFinite(elevation) && elevation >= -500 && elevation < 9000) point.elevation_m = elevation
  for (const key of ['access', 'foot', 'fee', 'wheelchair', 'surface', 'sac_scale', 'trail_visibility']) if (tags[key]) point[key] = tags[key]
  if (raw.trail_kind) { point.trail_kind = raw.trail_kind; point.length_km = raw.length_km; point.segment_count = raw.trail_kind === 'segment' ? 1 : undefined }
  // Hiking members are not counted as new complete routes. Join only connected,
  // identically named segments; disconnected paths remain explicitly segments.
  if (raw.endpoints && raw.trail_kind === 'segment') {
    const key = `${region.id}:${normalized(name)}`
    const endpointKeys = raw.endpoints.map((c) => `${key}:${c.map((n) => n.toFixed(7)).join(',')}`)
    const groups = [...new Set(endpointKeys.map((k) => trailByEndpoint.get(k)).filter(Boolean))]
    if (groups.length) {
      const target = groups[0]
      target.segment_count += 1
      target.length_km = Number((target.length_km + point.length_km).toFixed(2))
      target.osm_ids ??= [target.osm_id]
      target.osm_ids.push(raw.id)
      duplicateMap.push({ id: raw.id, into: target.slug, reason: 'connected-trail-segment' })
      for (const other of groups.slice(1)) {
        if (other === target) continue
        target.segment_count += other.segment_count
        target.length_km = Number((target.length_km + other.length_km).toFixed(2))
        target.osm_ids.push(...(other.osm_ids || [other.osm_id]))
        other.merged_into = target.slug
        duplicateMap.push({ id: other.osm_id, into: target.slug, reason: 'connected-trail-segment' })
        for (const [k, value] of trailByEndpoint) if (value === other) trailByEndpoint.set(k, target)
      }
      endpointKeys.forEach((k) => trailByEndpoint.set(k, target))
      continue
    }
    endpointKeys.forEach((k) => trailByEndpoint.set(k, point))
  }
  const qidMatch = point.wikidata_id && knownByWiki.get(point.wikidata_id)
  const nameKey = `${region.id}:${normalized(name)}`
  const neighbors = byName.get(nameKey) || []
  const compatible = (p) => getScope(p) === point.scope && getCategories(p).some((category) => point.categories.includes(category) || (['religious', 'culture'].includes(category) && ['religious', 'culture'].includes(point.categories[0])))
  const match = qidMatch && distance(point, qidMatch) < 2 && point.scope !== 'trail' && getScope(qidMatch) === point.scope ? qidMatch : neighbors.find((p) => point.scope !== 'trail' && compatible(p) && distance(point, p) < .25)
  if (match) {
    duplicateMap.push({ id: raw.id, into: match.slug, reason: qidMatch === match ? 'verified-identity-nearby' : 'same-name-nearby' })
    if (!match.city_zh && point.city_zh && known.some((p) => p.slug === match.slug)) {
      enrichments[match.slug] = { ...enrichments[match.slug], city_zh: point.city_zh, city_en: point.city_en }
      match.city_zh = point.city_zh; match.city_en = point.city_en
    }
    continue
  }
  places.push(point)
  addName(point)
}
const mergedCanonical = new Map(places.filter((p) => p.merged_into).map((p) => [p.slug, p.merged_into]))
for (const entry of duplicateMap) {
  while (mergedCanonical.has(entry.into)) entry.into = mergedCanonical.get(entry.into)
}
const final = places.filter((p) => !p.merged_into).map((p) => { delete p.merged_into; return p })
const byRegion = Object.fromEntries(REGIONS.map((r) => [r.id, final.filter((p) => p.province_zh === r.name_zh).length]))
if (Object.values(byRegion).some((n) => n === 0)) throw new Error('OSM import does not cover every region')
async function saveJson(name, data) {
  const bytes = Buffer.from(JSON.stringify(data))
  await writeFile(new URL(name, destination), bytes)
  await writeFile(new URL(`${name}.gz`, destination), gzipSync(bytes, { level: 9 }))
  return { bytes: bytes.length, gzipBytes: gzipSync(bytes).length }
}
await mkdir(new URL('osm-details/', destination), { recursive: true })
let indexSize
for (const [name, data] of osmViews(final)) {
  const sizes = await saveJson(name, data)
  if (name === 'osm-index.json') indexSize = sizes
}
await writeFile(new URL('osm-places.json.gz', destination), gzipSync(Buffer.from(JSON.stringify(final)), { level: 9 }))
const metadata = await read('metadata.json')
metadata.osmCount = final.length
metadata.osmSnapshot = audit.snapshots.china
metadata.retrievedAt = new Date().toISOString()
metadata.totalCount = known.length + final.length
metadata.regionCounts = Object.fromEntries(REGIONS.map((r) => [r.id, known.filter((p) => getRegion(p.province_zh)?.id === r.id).length + byRegion[r.id]]))
metadata.sources = (metadata.sources || []).filter((s) => s.id !== 'openstreetmap')
metadata.sources.push({ id: 'openstreetmap', name: 'OpenStreetMap contributors / Geofabrik', url: 'https://download.geofabrik.de/asia/china.html', license: 'ODbL 1.0', licenseUrl: 'https://opendatacommons.org/licenses/odbl/1-0/', count: final.length })
await writeFile(new URL('enrichments.json', destination), JSON.stringify(enrichments))
await writeFile(new URL('metadata.json', destination), JSON.stringify(metadata, null, 2))
await writeFile(new URL('SOURCES-osm.txt', destination), `© OpenStreetMap contributors. Derived OSM database licensed under ODbL 1.0.\nLicense: https://opendatacommons.org/licenses/odbl/1-0/\nAttribution: https://www.openstreetmap.org/copyright\nExtracts: Geofabrik China, Taiwan, Zhejiang (transport partitions, identical admission rules).\nSnapshot: ${metadata.osmSnapshot}\nPublic domain administrative fallback: geoBoundaries CHN ADM1, boundaryID ${audit.fallback.boundaryID}, 2019 geometry. ${audit.fallback.gjDownloadURL}\nGeometries are used for region assignment, not drawn as official borders.\nChinese names may be simplified, Latin names may be transliterated; no A ratings or visitor scores inferred.\nTrail markers represent mapped routes or explicitly labelled segments, not recommended itineraries or verified trailheads.\nAdministrative parent identities: Wikidata CC0, https://www.wikidata.org/wiki/Wikidata:Data_access.\nWikipedia links come from OSM source tags and verified Wikipedia API counterparts; article bodies and images are not included.\nDownload the complete derived OSM database: osm-places.json.gz. Other sources retain their own licenses in separate files.\nRetrieved: ${metadata.retrievedAt}\n`)
const report = { ...audit, importedOsmPlaces: final.length, admissionRejectedCount: admissionRejected.length, admissionRejected, totalPlaces: metadata.totalCount, osmByRegion: byRegion, regionCounts: metadata.regionCounts, duplicateCount: duplicateMap.length, duplicateReasons: Object.fromEntries([...new Set(duplicateMap.map((p) => p.reason))].map((reason) => [reason, duplicateMap.filter((p) => p.reason === reason).length])), categories: Object.fromEntries([...new Set(final.map((p) => p.categories[0]))].map((category) => [category, final.filter((p) => p.categories[0] === category).length])), indexSize, rounds: [{ round: 1, work: 'Nationwide OSM extraction and detailed Zhejiang coverage', status: 'complete' }, { round: 2, work: 'Identity, administrative assignment, type and rating audit', status: 'complete' }], pending: ['User experience and performance audit', 'Final validation and remaining gaps'] }
await writeFile(new URL('data-audit.json', destination), JSON.stringify(report, null, 2))
await writeFile(new URL('osm-deduplication.json', destination), JSON.stringify(duplicateMap))
console.log(`Imported ${final.length} OSM places; total ${metadata.totalCount}; Zhejiang ${metadata.regionCounts.zhejiang}`)
console.log('Index:', indexSize, 'Regions:', metadata.regionCounts)
