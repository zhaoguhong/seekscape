import { fileCache } from './file-cache.ts'
import { loadDataset } from './datasets.ts'
import { lookupShard, nearbyFileNames, nearbyTiles, unpackPlaces,
  type Center, type ExactNames, type LocalDirectory, type PlaceFile, type PlaceTable, type SpatialTile } from './local-catalog.ts'
import type { ScenicArea } from './scenic.ts'

export function checkActive(signal: AbortSignal) {
  if (signal.aborted) throw new DOMException('Catalog request cancelled', 'AbortError')
}

const production = Boolean(import.meta.env?.PROD)
const placesCache = fileCache<ScenicArea[]>(96, production)
const tileCache = fileCache<SpatialTile>(12, production)
const namesCache = fileCache<ExactNames>(8, production)
const idsCache = fileCache<Record<string, string>>(32, production)
export function peekNames(file: string) { return namesCache.peek(file) }
export function loadNames(file: string, signal: AbortSignal) {
  return namesCache.read(file, signal, signal => loadDataset<ExactNames>(file, signal))
}

export async function readRows(item: Pick<PlaceFile, 'file'> & { count?: number }, signal: AbortSignal) {
  const rows = await placesCache.read(item.file, signal, async signal => {
    const places = unpackPlaces(await loadDataset<PlaceTable>(item.file, signal))
    if (item.count !== undefined && places.length !== item.count) throw Error('Incomplete local catalog')
    return places
  })
  if (item.count !== undefined && rows.length !== item.count) throw Error('Incomplete local catalog')
  return rows
}

export async function spatialFiles(directory: LocalDirectory, center: Center, signal: AbortSignal) {
  const tiles = await Promise.all(nearbyTiles(directory.spatial, center).map(file =>
    tileCache.read(file, signal, signal => loadDataset<SpatialTile>(file, signal))))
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
    const file = 'local/v2/ids-' + shard + '.json'
    const entries = await idsCache.read(file, signal, signal => loadDataset<Record<string,string>>(file, signal))
    checkActive(signal)
    for (const id of members) if (Object.hasOwn(entries, id)) files.add(entries[id])
  }))
  return files
}
