import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { baselineFile } from './published-ids.ts'

type Assets = Map<string, { source: string; compressed: Buffer }>

// A local build can skip both assembly and the released-ID check only if
// their inputs, validators and the runtime doing collation/compression match.
export async function catalogBuildKey(version: string) {
  const key = createHash('sha256').update(version).update(JSON.stringify(process.versions))
  for (const file of [baselineFile, new URL('./published-ids.ts', import.meta.url), new URL('./catalog-build-cache.ts', import.meta.url)]) {
    key.update(await readFile(file)).update('\0')
  }
  return key.digest('hex')
}

// Keep a single generation outside public/. The index names the original
// gzip members in order. Bind the checksum to BOTH the version and the index.
async function restore(path: string, key: string) {
  const bytes = await readFile(path)
  const payload = bytes.subarray(65)
  const hash = createHash('sha256').update(key).update(payload).digest('hex')
  if (bytes.toString('ascii', 0, 65) !== hash + '\n') return
  const end = payload.indexOf(10)
  const entries: [string, number][] = JSON.parse(payload.toString('utf8', 0, end))
  const assets: Assets = new Map()
  let offset = end + 1
  for (const [name, size] of entries) {
    if (!/^local\/v[12]\/[a-z0-9-]+\.json$/.test(name) || assets.has(name) || !Number.isSafeInteger(size) || size <= 0) return
    const compressed = payload.subarray(offset, offset + size)
    offset += size
    assets.set(name, { compressed, source: gunzipSync(compressed).toString('utf8') })
  }
  if (offset === payload.length && assets.has('local/v1/directory.json') && assets.has('local/v2/directory.json')) return assets
}

async function save(path: string, key: string, assets: Assets) {
  const index = JSON.stringify(Array.from(assets, ([file, asset]) => [file, asset.compressed.length])) + '\n'
  const hash = createHash('sha256').update(key).update(index)
  const chunks = Array.from(assets.values(), asset => asset.compressed)
  for (const chunk of chunks) hash.update(chunk)
  const temp = path + '.' + randomUUID()
  await mkdir(dirname(path), { recursive: true })
  try {
    await writeFile(temp, [Buffer.from(hash.digest('hex') + '\n' + index), ...chunks])
    await rename(temp, path)
  } finally {
    await rm(temp, { force: true })
  }
}

export async function cachedCatalog(path: string, key: string, generate: () => Promise<Assets>) {
  const assets = await restore(path, key).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') console.warn('Cannot reuse local catalog cache', error.message)
  })
  if (assets) {
    console.info('Reused validated catalog cache (%d files)', assets.size)
    return assets
  }
  const fresh = await generate()
  await save(path, key, fresh).catch(error => console.warn('Cannot save local catalog cache', error.message))
  return fresh
}
