import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { recorder } from './lib/provenance.mjs'

const destination = new URL('../public/data/', import.meta.url)
const upstream = 'https://loreroutes.com/data/china-5a-scenic-areas.json'
const repository = 'https://github.com/tuansuwu/china-5a-scenic-areas'

const refresh = process.argv.includes('--refresh')
let previous = {}
try { previous = JSON.parse(await readFile(new URL('metadata.json', destination), 'utf8')) } catch { /* First sync. */ }
// Older versions saved the validated rows only. Reuse that snapshot honestly,
// without claiming these serialized bytes were the original HTTP response.
for (const [name, published] of [['loreroutes-5a.json', 'scenic-areas.json'], ['loreroutes-license.txt', 'LICENSE-5A.txt']]) {
  if (published === 'scenic-areas.json' && previous.baseCoordinateReview?.wikidataReplacements > 0) continue
  const path = `.cache/data/${name}`
  if (!refresh && (await recorder.artifact(path)).missing) {
    try {
      const bytes = await readFile(new URL(published, destination))
      await recorder.atomic(path, bytes)
      await recorder.event({ type: 'cache-bootstrap', sourceId: 'lore-routes', mode: 'validated-published-snapshot', downloadedAt: null, note: 'Reconstructed from the previously validated local publication; original HTTP bytes/time not retained.', input: await recorder.artifact(`public/data/${published}`), artifact: await recorder.artifact(path) })
    } catch (error) { if (error.code !== 'ENOENT') throw error }
  }
}
const result = await recorder.acquire({ path: '.cache/data/loreroutes-5a.json', url: upstream, sourceId: 'lore-routes', refresh, timeout: 30_000, validate: bytes => { const rows = JSON.parse(bytes); if (!Array.isArray(rows) || rows.length < 300) throw new Error('Unexpected upstream dataset') } })
const raw = JSON.parse(result.bytes)
if (!Array.isArray(raw) || raw.length < 300) throw new Error('Unexpected upstream dataset')
const seen = new Set()
const rows = raw.map((row) => {
  for (const key of ['slug', 'name_zh', 'province_zh', 'city_zh', 'coordinate_source']) {
    if (typeof row[key] !== 'string' || !row[key].trim()) throw new Error(`Missing ${key}: ${row.slug}`)
  }
  if (seen.has(row.slug)) throw new Error(`Duplicate slug: ${row.slug}`)
  seen.add(row.slug)
  if (row.grade !== '5A') throw new Error(`Unexpected grade: ${row.slug}`)
  if (!Number.isFinite(row.latitude) || row.latitude < 18 || row.latitude > 54 ||
      !Number.isFinite(row.longitude) || row.longitude < 73 || row.longitude > 136) {
    throw new Error(`Coordinate outside expected coverage: ${row.slug}`)
  }
  for (const key of ['profile_url', 'guide_url']) {
    if (row[key] && !row[key].startsWith('https://loreroutes.com/')) throw new Error(`Unexpected URL: ${row.slug}`)
  }
  return row
})

let snapshot = previous.snapshot ?? null
if (!result.cacheHit || !snapshot) {
  const readme = await recorder.acquire({ path: '.cache/data/loreroutes-readme.txt', sourceId: 'lore-routes', url: 'https://raw.githubusercontent.com/tuansuwu/china-5a-scenic-areas/main/README.md', refresh: !result.cacheHit || refresh })
  snapshot = readme.bytes.toString().match(/\*\*Snapshot date:\*\*\s*(\d{4}-\d{2}-\d{2})/)?.[1] ?? null
}
const license = (await recorder.acquire({ path: '.cache/data/loreroutes-license.txt', sourceId: 'lore-routes', url: 'https://raw.githubusercontent.com/tuansuwu/china-5a-scenic-areas/main/LICENSE', refresh })).bytes

await mkdir(destination, { recursive: true })
await writeFile(new URL('scenic-areas.json', destination), JSON.stringify(rows))
await writeFile(new URL('metadata.json', destination), JSON.stringify({
  ...previous,
  title: 'China 5A Scenic Areas',
  publisher: 'Lore Routes',
  source: upstream,
  repository,
  snapshot,
  retrievedAt: new Date().toISOString(),
  count: rows.length,
  license: 'CC BY-SA 4.0',
  coordinateSystem: 'WGS 84',
  coordinateSources: {
    wikipedia: 'Chinese Wikipedia — CC BY-SA 4.0',
    wikidata: 'Wikidata — CC0',
    openstreetmap: 'OpenStreetMap contributors — ODbL 1.0',
    manual: 'Manual approximation',
  },
  attribution: 'China 5A Scenic Areas dataset by Lore Routes, CC BY-SA 4.0. Coordinates derived from Chinese Wikipedia, Wikidata and OpenStreetMap contributors.',
}, null, 2))
await writeFile(new URL('LICENSE-5A.txt', destination), license)
console.log(`Validated and saved ${rows.length} scenic-area records. Snapshot: ${snapshot ?? 'unknown'}.`)
