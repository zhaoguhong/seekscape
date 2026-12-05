import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { pathToFileURL } from 'node:url'
import { readdir, readFile, rm } from 'node:fs/promises'
import { constants, gzipSync, gunzipSync, zstdCompressSync, zstdDecompressSync } from 'node:zlib'
import { REGIONS } from '../src/lib/regions.ts'
import { osmViews } from './lib/osm-views.mjs'
import { recorder } from './lib/provenance.mjs'

import { readCatalogInputs } from './lib/startup-assets.ts'
import { baselineFile, verifyPublishedIds } from './lib/published-ids.ts'

const archives = 'data-snapshot/'
const manifestPath = archives + 'manifest.json'
const previousPath = '.cache/seekscape-snapshot.json'
const paired = ['additional-places', 'additional-enrichments', 'grade-enrichments',
  'rated-osm-places', 'ratings-catalog', 'wikivoyage-places']
const sources = [...paired, 'additional-deduplication', 'enrichments', 'open-places',
  'osm-deduplication', 'osm-places', 'scenic-areas', 'theme-atlas', 'world-places'].sort()
const views = ['osm-index.json', ...REGIONS.map(region => `osm-details/${region.id}.json`)]
const sha = bytes => createHash('sha256').update(bytes).digest('hex')
const json = value => JSON.stringify(value, null, 2) + '\n'
const rawName = name => name + '.json'
function outputs(name) {
  const file = rawName(name)
  if (name === 'osm-places') return [file + '.gz']
  return paired.includes(name) ? [file, file + '.gz'] : [file]
}
const published = name => recorder.absolute('public/data/' + name)

async function readOptional(path) {
  try { return await readFile(path) }
  catch (error) { if (error.code !== 'ENOENT') throw error }
}
async function readPublished(file) {
  const bytes = await readOptional(published(file))
  return bytes && file.endsWith('.gz') ? gunzipSync(bytes) : bytes
}
function check(bytes, expected, name) {
  assert(bytes && sha(bytes) === expected, `Snapshot checksum mismatch: ${name}`)
}

// Imports edit the published copy; contributors can edit the tracked copy directly.
// Compare both to the last synchronized hash before replacing either one.
async function planStaticFiles(mode, reserved, keepEdits = false) {
  const directory = archives + 'static/'
  const previous = (await recorder.json(previousPath))?.static ?? {}
  const hashes = {}
  const writes = new Map()
  const removals = []
  for (const entry of await readdir(recorder.absolute(directory), { withFileTypes: true })) {
    const name = entry.name
    if (name.startsWith('.') || name.endsWith('.tmp')) continue
    assert(entry.isFile() && /\.(txt|json)$/.test(name) && !reserved.has(name), 'Unexpected static asset: ' + name)
    const path = directory + name
    const source = await readFile(recorder.absolute(path))
    const copy = await readOptional(published(name))
    const sourceHash = sha(source)
    const copyHash = copy && sha(copy)
    hashes[name] = sourceHash
    if (sourceHash === copyHash) continue
    if (!copy || copyHash === previous[name]) {
      writes.set(published(name), source)
    } else if (sourceHash === previous[name] && mode === 'pack') {
      writes.set(path, copy)
      hashes[name] = copyHash
    } else if (!(keepEdits && sourceHash === previous[name])) {
      throw Error(`数据副本存在未合并的修改：${path} 与 public/data/${name}。请核对这两份文件。`)
    }
  }
  // A tracked notice removed or renamed since the last restore must also leave the website.
  for (const [name, digest] of Object.entries(previous)) {
    assert(!name.includes('/') && !name.includes('\\') && /\.(txt|json)$/.test(name), 'Invalid cached static filename')
    if (Object.hasOwn(hashes, name) || reserved.has(name)) continue
    const copy = await readOptional(published(name))
    if (!copy) continue
    check(copy, digest, name)
    removals.push(published(name))
  }
  return {
    hashes,
    async apply() {
      for (const [path, bytes] of writes) await recorder.atomic(path, bytes)
      for (const path of removals) await rm(path, { force: true })
    },
  }
}

// Check every omitted copy against its source before publishing a new manifest.
export async function packSnapshot() {
  const { places } = await readCatalogInputs(recorder.absolute('public/data'))
  const baseline = await verifyPublishedIds(places.map(place => place.slug), true)
  const manifest = { version: 1, archives: {}, files: {} }
  const updates = new Map()
  const previous = await recorder.json(manifestPath)
  for (const name of sources) {
    const files = outputs(name)
    const raw = await readPublished(files[0])
    assert(raw, 'Missing input: ' + files[0])
    const digest = sha(raw)
    for (const file of files) {
      if (file !== files[0]) check(await readPublished(file), digest, file)
      manifest.files[file] = digest
    }
    if (name === 'osm-places') {
      for (const [view, value] of osmViews(JSON.parse(raw))) {
        const expected = sha(JSON.stringify(value))
        for (const file of [view, view + '.gz']) {
          check(await readPublished(file), expected, file)
          manifest.files[file] = expected
        }
      }
    }
    const path = archives + name + '.json.zst'
    let compressed = await readOptional(recorder.absolute(path))
    const reusable = compressed && previous?.archives[name] === sha(compressed)
      && previous.files[files[0]] === digest
    if (!reusable) {
      compressed = zstdCompressSync(raw, { params: { [constants.ZSTD_c_compressionLevel]: 19 } })
      updates.set(path, compressed)
    }
    check(zstdDecompressSync(compressed), digest, path)
    manifest.archives[name] = sha(compressed)
  }
  const plain = await planStaticFiles('pack', new Set(Object.keys(manifest.files)))
  for (const [path, bytes] of updates) await recorder.atomic(path, bytes)
  await plain.apply()
  if (baseline) await recorder.atomic(baselineFile, baseline)
  await recorder.atomic(manifestPath, json(manifest))
  await recorder.atomic(previousPath, json({ ...manifest.files, static: plain.hashes }))
  console.log(`已校验 ${Object.keys(manifest.files).length} 个网站数据文件，更新 ${updates.size} 个压缩包。`)
}

export async function restoreSnapshot({ keepEdits = false } = {}) {
  const manifest = await recorder.json(manifestPath)
  assert.equal(manifest?.version, 1, 'Missing or unsupported data snapshot')
  const expectedFiles = [...sources.flatMap(outputs), ...views.flatMap(file => [file, file + '.gz'])].sort()
  assert.deepEqual(Object.keys(manifest.files).sort(), expectedFiles, 'Incomplete snapshot manifest')
  assert.deepEqual(Object.keys(manifest.archives).sort(), sources, 'Incomplete snapshot archives')
  const previous = await recorder.json(previousPath) ?? {}
  const plain = await planStaticFiles('restore', new Set(expectedFiles), keepEdits)
  const missing = new Set()
  for (const file of expectedFiles) {
    const bytes = await readPublished(file)
    if (bytes) {
      const current = sha(bytes)
      if (current === manifest.files[file]) continue
      if (current !== previous[file]) {
        if (keepEdits) continue
        throw Error(`本地数据已修改：${file}。请先保留改动或用 npm run data:pack 核验并打包。`)
      }
    }
    missing.add(file)
  }
  const restore = async (file, bytes) => {
    if (!missing.has(file)) return
    check(bytes, manifest.files[file], file)
    await recorder.atomic(published(file), file.endsWith('.gz') ? gzipSync(bytes, { level: 9 }) : bytes)
  }
  const verifiedArchives = new Map()
  for (const name of sources) {
    const path = archives + name + '.json.zst'
    const compressed = await readFile(recorder.absolute(path))
    check(compressed, manifest.archives[name], path)
    verifiedArchives.set(name, compressed)
  }
  for (const name of sources) {
    const files = outputs(name)
    const rebuildViews = name === 'osm-places' && views.some(file => missing.has(file) || missing.has(file + '.gz'))
    if (!rebuildViews && !files.some(file => missing.has(file))) continue
    const raw = zstdDecompressSync(verifiedArchives.get(name))
    for (const file of files) await restore(file, raw)
    if (rebuildViews) {
      for (const [file, data] of osmViews(JSON.parse(raw))) {
        const bytes = Buffer.from(JSON.stringify(data))
        await restore(file, bytes)
        await restore(file + '.gz', bytes)
      }
    }
  }
  await plain.apply()
  await recorder.atomic(previousPath, json({ ...manifest.files, static: plain.hashes }))
  if (missing.size) console.log(`已离线还原 ${missing.size} 个网站数据文件。`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv[2] === 'pack') await packSnapshot()
  else if (process.argv[2] === 'restore') await restoreSnapshot()
  else throw Error('Expected pack or restore')
}
