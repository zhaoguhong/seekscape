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

// Precompressed static files keep a national catalog inexpensive to download.
// Hosting does not need gzip configuration or a backend; older browsers use JSON.
export async function loadDataset<T>(file: string, signal?: AbortSignal): Promise<T> {
  if ('DecompressionStream' in globalThis) {
    try {
      const compressed = await fetch(...datasetRequest(`${file}.gz`, signal))
      if (compressed.ok && compressed.body) {
        // Inspect the stream header without buffering/cloning the entire archive.
        // Some hosts already decompress .gz via Content-Encoding.
        return await decodeDatasetResponse<T>(compressed)
      }
    } catch (error) {
      // A stale/broken archive or a host rejecting .gz must not hide a valid
      // JSON counterpart. Cancellation, however, must never start a retry.
      if (signal?.aborted || (error instanceof Error && error.name === 'AbortError')) throw error
    }
  }
  const response = await fetch(...datasetRequest(file, signal))
  if (!response.ok) throw new Error(`Data unavailable: ${file}`)
  return await response.json() as T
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
