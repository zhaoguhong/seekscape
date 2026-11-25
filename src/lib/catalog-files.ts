import { loadDataset } from './datasets.ts'
import { lookupShard, nearbyFileNames, nearbyTiles, unpackPlaces,
  type Center, type ExactNames, type LocalDirectory, type PlaceFile, type PlaceTable, type SpatialTile } from './local-catalog.ts'
import type { ScenicArea } from './scenic.ts'

export function checkActive(signal: AbortSignal) {
  if (signal.aborted) throw new DOMException('Catalog request cancelled', 'AbortError')
}

// Cache only successfully decoded immutable release records. A cancelled request
// cannot poison another scope's retry. Bound the working set on long visits.
function remember<T>(store: Map<string, T>, key: string, value: T, limit: number) {
  if (import.meta.env?.PROD) {
    store.delete(key)
    store.set(key, value)
    if (store.size > limit) store.delete(store.keys().next().value!)
  }
  return value
}
const fileCache = new Map<string, ScenicArea[]>()
const tileCache = new Map<string, SpatialTile>()
const namesCache = new Map<string, ExactNames>()
export function peekNames(file: string) { return namesCache.get(file) }
export async function loadNames(file: string, signal: AbortSignal) {
  const cached = peekNames(file)
  if (cached) return cached
  const names = await loadDataset<ExactNames>(file, signal)
  checkActive(signal)
  return remember(namesCache, file, names, 8)
}


export async function readRows(item: Pick<PlaceFile, 'file'> & { count?: number }, signal: AbortSignal) {
  const cached = fileCache.get(item.file)
  if (cached) return cached
  const rows = unpackPlaces(await loadDataset<PlaceTable>(item.file, signal))
  if (item.count !== undefined && rows.length !== item.count) throw Error('Incomplete local catalog')
  checkActive(signal)
  return remember(fileCache, item.file, rows, 48)
}

export async function spatialFiles(directory: LocalDirectory, center: Center, signal: AbortSignal) {
  const tiles = await Promise.all(nearbyTiles(directory.spatial, center).map(async file => {
    const cached = tileCache.get(file)
    if (cached) return cached
    const tile = await loadDataset<SpatialTile>(file, signal)
    checkActive(signal)
    return remember(tileCache, file, tile, 12)
  }))
  return nearbyFileNames(tiles, center)
}

export async function idFiles(ids: string[], signal: AbortSignal) {
  const shards = new Map<number, string[]>()
  for (const id of ids) {
    const shard = lookupShard(id)
    const members = shards.get(shard)
    if (members) members.push(id)
    else shards.set(shard, [id])
  }
  const files = new Set<string>()
  await Promise.all([...shards].map(async ([shard, members]) => {
    const entries = await loadDataset<Record<string,string>>('local/v2/ids-' + shard + '.json', signal)
    for (const id of members) if (Object.hasOwn(entries, id)) files.add(entries[id])
  }))
  return files
}
