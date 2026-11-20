import { mkdir, stat, rename, readFile, writeFile } from 'node:fs/promises'
import { createWriteStream } from 'node:fs'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { recorder } from './lib/provenance.mjs'

const cache = new URL('../.cache/osm/', import.meta.url)
await mkdir(cache, { recursive: true })
// The extracts are transport packages. Every region uses the same OSM admission rules.
const extracts = [
  ['zhejiang', 'https://download.geofabrik.de/asia/china/zhejiang-latest.osm.pbf'],
  ['china', 'https://download.geofabrik.de/asia/china-latest.osm.pbf'],
  ['taiwan', 'https://download.geofabrik.de/asia/taiwan-latest.osm.pbf'],
]
let manifests = []
try { manifests = JSON.parse(await readFile(new URL('downloads.json', cache), 'utf8')) } catch { /* First download. */ }
for (const [id, url] of extracts) {
  const path = new URL(`${id}.osm.pbf`, cache)
  if (!process.argv.includes('--refresh')) {
    if (await recorder.validFileCache(path, url, 10000)) {
      const existing = await stat(path)
      await recorder.reuse(path, { sourceId: 'openstreetmap', request: { method: 'GET', url } })
      console.log(`Using cached ${id}: ${(existing.size / 1048576).toFixed(1)} MB`)
      continue
    }
  }
  const previous = await recorder.snapshot(path)
  const startedAt = new Date().toISOString()
  try {
    const partial = new URL(`${id}.osm.pbf.partial`, cache)
    const response = await fetch(url, { headers: { 'User-Agent': 'SeekscapeDataImporter/0.3' }, signal: AbortSignal.timeout(1800000) })
    if (!response.ok || !response.body) throw new Error(`OSM download ${id}: HTTP ${response.status}`)
    let received = 0, lastLog = 0
    const total = Number(response.headers.get('content-length'))
    const stream = Readable.fromWeb(response.body)
    stream.on('data', chunk => { received += chunk.length; if (Date.now() - lastLog > 20000) { lastLog = Date.now(); console.log(`${id}: ${(received / 1048576).toFixed(1)}${total ? ` / ${(total / 1048576).toFixed(1)}` : ''} MB`) } })
    await pipeline(stream, createWriteStream(partial))
    if (total && received !== total) throw new Error(`Incomplete extract: ${id}`)
    await rename(partial, path)
    const entry = await recorder.completedDownload(path, { url, sourceId: 'openstreetmap', startedAt, responseHeaders: { etag: response.headers.get('etag'), lastModified: response.headers.get('last-modified'), contentLength: response.headers.get('content-length') } })
    if (!previous.missing) await recorder.event({ type: 'cache-replacement', sourceId: 'openstreetmap', acquisitionEventId: entry.id, previousArtifact: previous, artifact: entry.artifact })
    manifests = [...manifests.filter((item) => item.id !== id), { id, url, bytes: received, modified: response.headers.get('last-modified'), retrievedAt: new Date().toISOString() }]
    await writeFile(new URL('downloads.json', cache), JSON.stringify(manifests, null, 2))
    console.log(`Downloaded ${id}: ${(received / 1048576).toFixed(1)} MB`)
  } catch (error) {
    await recorder.event({ type: 'acquisition', mode: 'network', status: 'failed', sourceId: 'openstreetmap', request: { method: 'GET', url }, startedAt, finishedAt: new Date().toISOString(), cachePath: recorder.relativePath(path), error: error.message })
    throw error
  }
}
