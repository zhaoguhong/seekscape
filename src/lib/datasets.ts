import type { DatasetMetadata, ScenicArea } from './scenic.ts'
import { assembleCatalog, isCompleteCatalog, withWorldCounts, type CatalogSeed, type OsmIndex } from './catalog-assembly.ts'
export * from './catalog-assembly.ts'

interface DatasetEnvironment { BASE_URL?: string; VITE_DATA_VERSION?: string; PROD?: boolean }
export function datasetRequest(file: string, signal?: AbortSignal, environment: DatasetEnvironment = import.meta.env ?? {}): [string, RequestInit] {
  const version = environment.VITE_DATA_VERSION
  const url = `${environment.BASE_URL ?? '/'}data/${file}${version ? `?v=${encodeURIComponent(version)}` : ''}`
  // Only content-versioned production URLs may reuse a stale HTTP cache entry.
  // Older/unversioned builds keep normal freshness rules; dev revalidates data.
  const cache: RequestCache = version && environment.PROD ? 'force-cache' : environment.PROD ? 'default' : 'no-cache'
  return [url, { signal, cache }]
}

// A successful HTTP response can still contain a broken archive or the
// wrong kind of JSON. Bypass that URL's HTTP cache on the next attempt.
const invalidResponses = new Set<string>()

// WebKit can fetch a link preload a second time when the reader uses a
// versioned cache policy. Hand the initial response to exactly one reader,
// keeping validation, cancellation and plain JSON fallback in loadDataset.
const preloads = new Map<string, { response: Promise<Response>; controller: AbortController }>()
export function preloadDataset(file: string) {
  const controller = new AbortController()
  const [url, options] = datasetRequest(file + ('DecompressionStream' in globalThis ? '.gz' : ''), controller.signal)
  if (preloads.has(url) || invalidResponses.has(url)) return
  const response = fetch(url, options)
  preloads.set(url, { response, controller })
  void response.catch(() => { if (preloads.get(url)?.response === response) preloads.delete(url) })
}

export function loadDataset<T>(file: string, signal?: AbortSignal): Promise<T>
export function loadDataset<T, R>(file: string, signal: AbortSignal | undefined, parse: (value: T) => R): Promise<R>
export async function loadDataset<T, R>(file: string, signal?: AbortSignal, parse?: (value: T) => R) {
  async function read(path: string, compressed: boolean) {
    const [url, options] = datasetRequest(path, signal)
    if (invalidResponses.has(url)) options.cache = 'reload'
    const preload = preloads.get(url)
    if (preload && signal?.aborted) throw new DOMException('Aborted', 'AbortError')
    const abort = () => preload?.controller.abort()
    if (preload) {
      preloads.delete(url)
      signal?.addEventListener('abort', abort, { once: true })
    }
    try {
      const response = await (preload?.response ?? fetch(url, options))
      if (!response.ok) throw new Error(`Data unavailable: ${path}`)
      try {
        const data = compressed ? await decodeDatasetResponse<T>(response) : await response.json() as T
        const value = parse ? parse(data) : data
        invalidResponses.delete(url)
        return value
      } catch (error) {
        if (!signal?.aborted) invalidResponses.add(url)
        throw error
      }
    } finally {
      if (preload) signal?.removeEventListener('abort', abort)
    }
  }
  if ('DecompressionStream' in globalThis) {
    try {
      return await read(`${file}.gz`, true)
    } catch (error) {
      // A stale/broken archive or a host rejecting .gz must not hide a valid
      // JSON counterpart. Cancellation, however, must never start a retry.
      if (signal?.aborted || (error instanceof Error && error.name === 'AbortError')) throw error
    }
  }
  return read(file, false)
}

export async function decodeDatasetResponse<T>(response: Response): Promise<T> {
  if (!response.body) throw new Error('Missing dataset body')
  const reader = response.body.getReader()
  const prefix: Uint8Array[] = []
  let length = 0
  while (length < 2) {
    const chunk = await reader.read()
    if (chunk.done) break
    prefix.push(chunk.value)
    length += chunk.value.length
  }
  const bytes = new Uint8Array(length)
  let offset = 0
  for (const part of prefix) { bytes.set(part, offset); offset += part.length }
  const stream = new ReadableStream<BufferSource>({
    start(controller) { if (bytes.length) controller.enqueue(bytes) },
    async pull(controller) {
      try { const chunk = await reader.read(); if (chunk.done) controller.close(); else controller.enqueue(chunk.value) } catch (error) { controller.error(error) }
    },
    cancel(reason) { return reader.cancel(reason) },
  })
  const body = bytes[0] === 0x1f && bytes[1] === 0x8b ? stream.pipeThrough(new DecompressionStream('gzip')) : stream
  return await new Response(body).json() as T
}

export async function loadCatalogSeed(signal?: AbortSignal): Promise<CatalogSeed> {
  if (import.meta.env) {
    const seed = await loadDataset<CatalogSeed>('catalog-seed.json', signal)
    if (!Array.isArray(seed.base) || !seed.base.length || !Array.isArray(seed.extra) || !seed.enrichments || !seed.metadata) throw new Error('Invalid place data')
    return seed
  }
  const read = async <T,>(file: string): Promise<T> => {
    const response = await fetch(...datasetRequest(file, signal))
    if (!response.ok) throw new Error(`Data unavailable: ${file}`)
    return await response.json() as T
  }
  const [base, extra, enrichments, metadata, world] = await Promise.all([
    read<ScenicArea[]>('scenic-areas.json'), read<ScenicArea[]>('open-places.json'),
    read<Record<string, Partial<ScenicArea>>>('enrichments.json'), read<DatasetMetadata>('metadata.json'), read<ScenicArea[]>('world-places.json'),
  ])
  if (!Array.isArray(base) || !base.length || !Array.isArray(extra)) throw new Error('Invalid place data')
  return { base, extra, enrichments, world, metadata: withWorldCounts(metadata, world.length) }
}

// The initial page and catalog provider can ask for the same seed before
// the HTTP cache is warm. Keep one in-flight read and allow retries on error.
let initialCatalog: Promise<CatalogSeed> | undefined
export function initialCatalogSeed() {
  initialCatalog ??= loadCatalogSeed().catch(error => {
    initialCatalog = undefined
    throw error
  })
  return initialCatalog
}

export async function loadFullCatalog(seed: CatalogSeed, signal?: AbortSignal): Promise<ScenicArea[]> {
  const [index, additional, ratedOsm, grades, voyage, voyagePatches] = await Promise.all([
    loadDataset<OsmIndex>('osm-index.json', signal), loadDataset<ScenicArea[]>('additional-places.json', signal),
    loadDataset<ScenicArea[]>('rated-osm-places.json', signal), loadDataset<Record<string, Partial<ScenicArea>>>('grade-enrichments.json', signal),
    loadDataset<ScenicArea[]>('wikivoyage-places.json', signal), loadDataset<Record<string, Partial<ScenicArea>>>('additional-enrichments.json', signal),
  ])
  const areas = assembleCatalog(seed, { index, additional, ratedOsm, grades, voyage, voyagePatches })
  if (!isCompleteCatalog(areas, seed.metadata.totalCount)) throw Error('Invalid or incomplete place catalog')
  return areas
}

const detailCache = new Map<string, Promise<Record<string, Partial<ScenicArea>>>>()
export function loadOsmDetails(region: string): Promise<Record<string, Partial<ScenicArea>>> {
  let result = detailCache.get(region)
  if (!result) {
    result = loadDataset<Record<string, Partial<ScenicArea>>>(`osm-details/${region}.json`).catch((error: unknown) => { detailCache.delete(region); throw error })
    detailCache.set(region, result)
  }
  return result
}
