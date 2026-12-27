import subjectHolds from './data/rating-subject-holds.json' with { type: 'json' }
import pointReview from './data/coordinate-followup.json' with { type: 'json' }
import { verifyPublishedIds } from './lib/published-ids.ts'
import { gunzipSync } from 'node:zlib'
import { REGIONS } from '../src/lib/regions.ts'
import { countTravelPlaces } from '../src/lib/city-coverage.ts'
import { isTravelPlace } from '../src/lib/discovery.ts'
import { activities, matchesActivity } from '../src/lib/place-activity.ts'
import { hasVerifiedPosition } from '../src/lib/geo.ts'
import coast from '../data-snapshot/static/coast-search-audit.json' with { type: 'json' }
import { lstat, readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { lookupShard, lookupShardCount, cityParts, unpackPlaces } from '../src/lib/local-catalog.ts'
import { suggestionFile, suggestionNames, suggestionShard, suggestionShardCount } from '../src/lib/suggest-index.ts'
import { distanceKm, getCategories, makeGeoJSON } from '../src/lib/scenic.ts'
import { connectionLines } from '../src/lib/collection-lines.ts'
import { placeMapLinks } from '../src/lib/place-maps.ts'
import { exportEntry } from '../src/lib/collection-export.ts'
import assert from 'node:assert/strict'
import { checkStatic } from './check-compat.mjs'

const root = path.resolve(process.argv[2] ?? 'dist')
async function walk(directory) {
  for (const name of await readdir(directory)) {
    const file = path.join(directory, name)
    const stat = await lstat(file)
    assert(!stat.isSymbolicLink(), `Symlink: ${file}`)
    assert(!name.startsWith('.') && !['src', 'node_modules', 'data-records'].includes(name), `Private path: ${file}`)
    assert(!/\.(?:pem|key|p12|pfx|ppk|der|crt|jks|keystore|sh|map|zip|har|log)(?:\.gz)?$/i.test(name), `Unexpected public file: ${file}`)
    assert(!/^(?:id_(?:rsa|ed25519)|seekscape-(?:(?:original|backup)-.*\.json|.*\.(?:gpx|kml|geojson)))(?:\.gz)?$/i.test(name), `Private export or key: ${file}`)
    if (stat.isDirectory()) await walk(file)
  }
}
await walk(root)
const html = await readFile(path.join(root, 'index.html'), 'utf8')
const base = process.env.SEEKSCAPE_BASE || '/'
assert(base.startsWith('/') && base.endsWith('/'))
for (const match of html.matchAll(/(?:src|href)="(\/[^"?#]+)(?:[?#][^"]*)?"/g)) {
  const pathname = match[1]
  assert(pathname.startsWith(base), `Link outside base: ${pathname}`)
  const target = path.join(root, pathname.slice(base.length), pathname.endsWith('/') ? 'index.html' : '')
  assert((await lstat(target)).isFile(), `Missing target: ${pathname}`)
}
const origin = process.env.SEEKSCAPE_PUBLIC_ORIGIN
const urls = []
function checkMetadata(page, target) {
  assert(page.includes('property="og:title"') && page.includes('<noscript>'), target)
  if (!origin) return
  const url = new URL(base + target, origin).href
  urls.push(url)
  assert(page.includes('rel="canonical" href="' + url + '"'), url)
  assert(page.includes('property="og:url" content="' + url + '"'), url)
  assert(page.includes('property="og:image" content="' + new URL(base + 'share-mark.png', origin).href + '"'), url)
}
async function readPair(file) {
  const name = path.join(root, 'data', file)
  const [plain, compressed] = await Promise.all([readFile(name), readFile(name + '.gz')])
  assert(plain.length && gunzipSync(compressed).equals(plain), 'Mismatched gzip fallback: ' + file)
  return JSON.parse(plain)
}
const directory = await readPair('theme-directory.json')
assert.deepEqual(JSON.parse(await readFile(path.join(root, 'data/coast-search-audit.json'))), coast)
assert.equal(Object.keys(coast.positions).length, coast.counts.matched)
const themeText = await readPair('theme-text.json')
assert.deepEqual(Object.keys(themeText).sort(), Object.keys(directory.places).sort(), 'Missing theme text')
assert(directory.themes.length > 0, 'Empty theme directory')
assert(html.indexOf('charset=') >= 0 && html.indexOf('charset=') < html.indexOf('modulepreload'))
checkMetadata(html, '')
for (const theme of directory.themes) {
  const target = 'themes/' + theme.id + '/'
  const page = await readFile(path.join(root, target, 'index.html'), 'utf8')
  assert(html.includes('href="' + base + target + '"'), target)
  checkMetadata(page, target)
  const notes = await readPair('theme-notes/' + theme.id + '.json')
  for (const id of theme.members) {
    assert.deepEqual(themeText[id], [notes[id].description_zh, notes[id].description_en], 'Mismatched theme text for ' + id)
  }
}
if (origin) {
  assert((await lstat(path.join(root, 'share-mark.png'))).size > 0)
  const robots = await readFile(path.join(root, 'robots.txt'), 'utf8')
  assert(robots.includes('Sitemap: ' + new URL(base + 'sitemap.xml', origin).href))
  const sitemap = await readFile(path.join(root, 'sitemap.xml'), 'utf8')
  assert.equal(new Set(urls).size, urls.length)
  assert.deepEqual([...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(match => match[1]).sort(), urls.sort())
}
const seed = await readPair('catalog-seed.json')
const seedIds = new Set([...seed.base, ...seed.extra, ...seed.world, ...seed.preview].map(row => row.slug))
await readPair('theme-memberships.json')

// Both formats remain public. Resolve every ID to its actual city part, including
// migrated rows. Checking only the set of keys would miss a broken deep link.
const pending = new Set()
const reviewed = new Map(pointReview.records.map(row => [row.slug, row]))
const restored = new Set(pointReview.records.filter(row => row.city).map(row => row.slug))
const assignments = JSON.parse(await readFile('scripts/data/city-gaps.json', 'utf8'))
const assigned = new Map(assignments.records.map(row => [row.slug, row]))
assert.equal(assigned.size, assignments.summary.filled)
function checkStatus(row, file) {
  if (pending.has(row.slug)) assert.equal(row.coordinate_status, 'unverified', file + ': ' + row.slug)
}
async function checkCatalog(version, buckets) {
  const local = await readPair(version + '/directory.json')
  const current = version === 'local/v2'
  const regions = REGIONS.map(r => r.id)
  if (current) regions.push('world')
  assert.deepEqual(Object.keys(local.regions).sort(), regions.sort())
  const destinations = new Map()
  const suggestions = new Map()
  const rated = new Map()
  const remainingCoast = new Set(Object.keys(coast.positions))
  const samples = new Map()
  if (current) {
    const guides = local.guides
    for (const { theme, title, label, ids } of guides.results) {
      const match = directory.themes.find(t => t.id === theme)
      assert.deepEqual(title, match.name)
      assert(ids.length && ids.every(id => seedIds.has(id)))
      assert.deepEqual(label ? match.members.filter(id => ids.includes(id)) : match.members, ids)
    }
    assert(Object.values(guides.queries).flat().every(n => guides.results[n]))
    const expected = [...Object.keys(activities), 'mountain', 'water', 'park', 'hiking', 'religious', 'museum']
    assert.deepEqual(Object.keys(local.samples).sort(), expected.sort())
    for (const [key, description] of Object.entries(local.samples)) {
      assert.equal(description.file, 'local/v2/examples-' + key + '.json')
      const rows = unpackPlaces(await readPair(description.file))
      assert.equal(rows.length, description.count)
      assert(rows.length && rows.length <= 24 && new Set(rows.map(r => r.slug)).size === rows.length)
      for (const row of rows) {
        assert(isTravelPlace(row) && hasVerifiedPosition(row) && !row.country_codes?.length)
        assert(activities[key] ? matchesActivity(row, key) : getCategories(row).includes(key), key + '/' + row.slug)
        if (samples.has(row.slug)) assert.deepEqual(row, samples.get(row.slug))
        samples.set(row.slug, row)
      }
    }
  }
  for (const [region, cities] of Object.entries(local.regions)) for (const city of cities) {
    const districts = new Map()
    const cityRows = []
    const parts = cityParts(city)
    assert.equal(parts.reduce((sum, part) => sum + part.count, 0), city.count, city.file)
    for (const { file, count } of parts) {
      const rows = unpackPlaces(await readPair(file))
      assert.equal(rows.length, count, file)
      if (current && region !== 'world') cityRows.push(...rows)
      for (const row of rows) {
        assert.equal(row.city_zh || '', city.city, file + ': ' + row.slug)
        assert(!destinations.has(row.slug), 'Duplicate ID: ' + row.slug)
        destinations.set(row.slug, file)
        if (current) {
          if (city.city && region !== 'world' && !row.duplicate_of && row.district_zh && row.district_zh !== city.city) {
            if (!districts.has(row.district_zh)) districts.set(row.district_zh, new Set())
            if (row.district_en) districts.get(row.district_zh).add(row.district_en)
          }
          if (row.grade) rated.set(row.slug, row)
          if (remainingCoast.delete(row.slug)) assert(matchesActivity(row, 'coast'), 'Stale coastal point: ' + row.slug)
          if (samples.has(row.slug)) {
            assert.deepEqual(samples.get(row.slug), row, 'Sample mismatch: ' + row.slug)
            samples.delete(row.slug)
          }
          const names = suggestionNames(row)
          if (names.size) suggestions.set(row.slug, names)
          const member = directory.places[row.slug]
          if (member) assert.deepEqual(member.categories, getCategories(row), 'Theme category mismatch: ' + row.slug)
          const decision = reviewed.get(row.slug)
          if (decision) {
            const held = decision.decision === 'hold'
            assert.equal(row.coordinate_status, held ? 'unverified' : undefined, row.slug)
            assert.deepEqual([row.latitude, row.longitude], held ? decision.previous : decision.position, row.slug)
            if (!held) {
              assert.equal(row.coordinate_source_url, decision.url, row.slug)
              if (decision.identity) assert.equal(row.coordinate_review_url, decision.identity, row.slug)
              assert.equal(row.duplicate_of, decision.target, row.slug)
              if (decision.city) assert.equal(row.city_zh, decision.city, row.slug)
              assert.deepEqual(exportEntry(row.slug, row, '', [], 'zh').coordinates, [...decision.position].reverse())
            }
            reviewed.delete(row.slug)
          }
          const review = assigned.get(row.slug)
          if (review) {
            assert.equal(row.city_zh, review.city, row.slug)
            assert.equal(row.city_en, review.city_en, row.slug)
            assigned.delete(row.slug)
          }
          if (row.coordinate_status === 'unverified') {
            pending.add(row.slug)
            const reference = { ...row, coordinate_status: undefined }
            assert.equal(distanceKm(row, reference), Infinity, row.slug)
            assert.equal(makeGeoJSON([row], new Set()).features.length, 0, row.slug)
            assert.equal(connectionLines([reference, row, reference]).features.length, 0, row.slug)
            for (const lang of ['zh', 'en']) {
              assert.equal(placeMapLinks(row, lang).length, 0, row.slug)
              assert.equal(exportEntry(row.slug, row, '', [], lang).coordinates, null, row.slug)
            }
          }
        } else checkStatus(row, file)
      }
    }
    if (current) {
      if (region !== 'world') assert.deepEqual(city.travel, countTravelPlaces(cityRows), 'Travel counts: ' + city.file)
      assert.equal(city.districts?.length ?? 0, districts.size, 'District count: ' + city.file)
      for (const [name, english] of city.districts ?? []) {
        const labels = districts.get(name)
        assert(labels && (english ? labels.has(english) : !labels.size), 'District mismatch: ' + city.file + '/' + name)
        districts.delete(name)
      }
      assert.equal(districts.size, 0, 'Missing district: ' + city.file)
    }
  }
  assert.equal(destinations.size, local.metadata.totalCount)
  if (current) {
    await verifyPublishedIds([...destinations.keys()])
    assert.equal(samples.size, 0, 'Missing sampled place')
    assert.equal(remainingCoast.size, 0, 'Missing coastal place')
    assert.equal(local.rated.file, 'local/v2/rated.json')
    assert.equal(local.rated.count, rated.size)
    for (const row of unpackPlaces(await readPair(local.rated.file))) {
      assert.deepEqual(row, rated.get(row.slug), 'Rating subset mismatch: ' + row.slug)
      rated.delete(row.slug)
    }
    assert.equal(rated.size, 0, 'Incomplete rating subset')
    for (const slug of Object.keys(directory.places)) assert(destinations.has(slug), 'Missing theme member: ' + slug)
    for (let n = 0; n < suggestionShardCount; n++) {
      const file = suggestionFile(n)
      const shard = await readPair(file)
      assert((await lstat(path.join(root, 'data', file + '.gz'))).size <= 180_000, 'Oversized suggestion file: ' + file)
      for (const [name, cards] of Object.entries(shard)) {
        assert.equal(suggestionShard(name), n, name)
        for (const card of cards) {
          const names = suggestions.get(card[0])
          assert(names?.delete(name), 'Unexpected suggestion: ' + card[0] + ' ' + name)
          if (!names.size) suggestions.delete(card[0])
          assert.equal(destinations.get(card[0]), card[11], 'Misrouted suggestion: ' + name)
          if (pending.has(card[0])) assert.equal(card[12], 'unverified', card[0])
        }
      }
    }
    assert.equal(suggestions.size, 0, 'Incomplete suggestion index')
  }
  const indexed = new Set()
  for (let n = 0; n < buckets; n++) {
    const shard = await readPair(version + '/ids-' + n + '.json')
    for (const [slug, file] of Object.entries(shard)) {
      assert.equal(lookupShard(slug, buckets), n, slug)
      assert.equal(destinations.get(slug), file, slug)
      indexed.add(slug)
    }
    const names = await readPair(version + '/names-' + n + '.json')
    for (const [name, cards] of Object.entries(names)) {
      assert.equal(lookupShard(name, buckets), n, name)
      if (current) for (const card of cards) {
        assert.equal(destinations.get(card[0]), card[11], 'Misrouted name: ' + name)
        if (pending.has(card[0])) assert.equal(card[12], 'unverified', card[0])
      }
    }
  }
  assert.equal(indexed.size, destinations.size, 'Unindexed place in ' + version)
  for (const file of local.spatial ?? []) await readPair(file)
  return local
}
await checkCatalog('local/v2', lookupShardCount)
assert.equal(reviewed.size, 0, 'Missing reviewed places')
for (const hold of subjectHolds) assert(pending.has(hold.slug), hold.slug)
assert.equal(assigned.size, 0, 'Missing reviewed city assignments')
const legacy = await checkCatalog('local/v1', 128)

// The December locality review moved rows out of eleven previously published
// buckets. Older clients know their original paths, even for multi-part cities.
const former = unpackPlaces(await readPair('local/v2/taiwan-0-remaining.json'))
for (const row of assignments.conflicts) {
  if (restored.delete(row.slug)) {
    const previous = former.find(p => p.slug === row.slug)
    assert.equal(previous?.city_zh, '', row.slug)
    assert.deepEqual([previous.latitude, previous.longitude], pointReview.records.find(p => p.slug === row.slug).position)
    continue
  }
  if (row.coordinate_status === 'unverified') assert(pending.has(row.slug), row.slug)
}
assert.equal(restored.size, 0, 'Unknown former city assignment')
for (const region of new Set(assignments.records.map(row => row.region))) {
  const old = legacy.regions[region].find(city => !city.city)
  const expected = new Set(unpackPlaces(await readPair(old.file)).map(row => row.slug))
  const stem = old.file.replace('/v1/', '/v2/').slice(0, -5)
  for (let i = 0; expected.size; i++) {
    const file = stem + (i ? '-' + i : '') + '.json'
    const rows = unpackPlaces(await readPair(file))
    assert(rows.length, file)
    for (const row of rows) {
      assert(expected.delete(row.slug), 'Unexpected former city member: ' + row.slug)
      checkStatus(row, file)
    }
  }
}

// A stale lookup may still address the original empty-city or hold files.
const municipalReview = JSON.parse(await readFile('scripts/data/municipal-city-review.json', 'utf8'))
const followup = JSON.parse(await readFile('scripts/data/municipal-city-followup.json', 'utf8'))
for (const region of Object.keys(municipalReview.municipalities)) {
  const previous = municipalReview.records.filter(row => row.region === region).map(row => row.slug)
  const holds = followup.records.filter(row => previous.includes(row.slug))
  for (const suffix of holds.some(row => row.before) ? ['', '-remaining'] : ['']) {
    const file = 'local/v2/' + region + '-1' + suffix + '.json'
    const rows = unpackPlaces(await readPair(file))
    const expected = suffix ? holds.map(row => row.slug) : previous
    const available = new Set(rows.map(row => row.slug))
    assert(expected.every(slug => available.has(slug)), 'Missing former city-shard member in ' + file)
    for (const row of rows) checkStatus(row, file)
  }
}
for (const name of await readdir('data-snapshot/static')) {
  if (name.endsWith('.txt')) assert.deepEqual(await readFile(path.join(root, 'data', name)), await readFile(path.join('data-snapshot/static', name)))
}
assert.equal(await readFile(path.join(root, 'THIRD-PARTY-NOTICES.txt'), 'utf8'), await readFile('public/THIRD-PARTY-NOTICES.txt', 'utf8'))
for (const name of ['osm-places.json.gz', 'ratings-catalog.json', ...REGIONS.map(r => 'osm-details/' + r.id + '.json.gz')])
  assert((await lstat(path.join(root, 'data', name))).size > 0, name)
const assets = await readdir(path.join(root, 'assets'))
async function mapModule(prefix) {
  const names = assets.filter(file => file.startsWith(prefix + '-') && file.endsWith('.js'))
  assert.equal(names.length, 1, 'Expected a single map chunk: ' + prefix)
  return { file: names[0], code: await readFile(path.join(root, 'assets', names[0]), 'utf8') }
}
const worker = await mapModule('maplibre-gl-worker')
const renderer = await mapModule('maplibre-renderer')
const map = await mapModule('TravelMap')
assert(map.code.includes(worker.file) && map.code.includes(renderer.file), 'Map renderer or worker URL is missing')
for (const name of ['maplibre-shared', 'maplibre-style']) {
  const shared = await mapModule(name)
  assert(renderer.code.includes(shared.file) && worker.code.includes(shared.file), 'Expected both contexts to reuse ' + name)
}
const shaders = await mapModule('maplibre-shaders')
assert(renderer.code.includes(shaders.file) && !worker.code.includes(shaders.file))
assert(worker.code.includes('createObjectURL') && worker.code.includes('new Blob'), 'Expected a local map worker')
let mapBytes = 0
for (const name of assets) {
  if (!/\.(css|js)$/.test(name)) continue
  const file = path.join(root, 'assets', name)
  const content = await readFile(file)
  assert(!content.includes('!~{'), 'Unresolved asset hash: ' + name)
  const compressed = await readFile(file + '.gz')
  if (/^(?:TravelMap|MapFallback|maplibre)-/.test(name)) {
    assert(content.length <= 500_000, 'Oversized map chunk: ' + name)
    if (name.endsWith('.css') && !name.startsWith('MapFallback-')) assert(content.includes('maplibregl-ctrl-attrib-button'), 'Attribution styling missing')
    mapBytes += compressed.length
  }
  assert.deepEqual(gunzipSync(compressed), content, name)
}
// Count the actual gzip assets once, independently of browser cache behavior.
assert(mapBytes <= 340_000, 'Map scripts and styles exceed the gzip budget: ' + mapBytes)
console.log('地图脚本和样式 gzip 合计 ' + mapBytes + ' 字节。')
checkStatic(root)
console.log('构建目录、专题、分片及发布 ID 检查通过。')
