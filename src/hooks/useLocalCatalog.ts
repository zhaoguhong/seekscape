import { useEffect, useMemo, useState } from 'react'
import { loadDataset } from '../lib/datasets.ts'
import { createCatalogLookup } from '../lib/catalog-lookup.ts'
import { sortAreas, type ScenicArea } from '../lib/scenic.ts'
import { readSavedPreviews } from '../lib/saved-preview.ts'
import { lookupShard, filesNear, unpackPlaces, type CityFile, type LocalDirectory, type PlaceTable } from '../lib/local-catalog.ts'
import { useCatalog } from './useCatalog.tsx'

let directoryRequest: Promise<LocalDirectory> | undefined
export function useCityDirectory(enabled: boolean) {
  const [directory, setDirectory] = useState<LocalDirectory>()
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (!enabled || directory) return
    let active = true
    setFailed(false)
    directoryRequest ??= loadDataset<LocalDirectory>('local/v1/directory.json').catch(error => {
      directoryRequest = undefined
      throw error
    })
    void directoryRequest.then(value => { if (active) setDirectory(value) }, () => { if (active) setFailed(true) })
    return () => { active = false }
  }, [enabled, directory])
  return { directory, failed }
}

const emptyAreas: ScenicArea[] = []
const emptyLookup = createCatalogLookup()
interface LocalResult { files: Set<string>; key: string; areas: ScenicArea[]; lookup: ReturnType<typeof createCatalogLookup> }

async function readFileRows(item: CityFile, signal: AbortSignal) {
  const rows = unpackPlaces(await loadDataset<PlaceTable>(item.file, signal))
  if (rows.length !== item.count) throw Error('Incomplete local catalog')
  return rows
}

export function usePlaceCatalog(region: string, city: string, directory: LocalDirectory | undefined,
  options: { active: boolean; enabled?: boolean; mapReady?: boolean; urgent: boolean; seedOnly?: boolean; selectedSlug?: string; ids?: string[] }) {
  const ids = options.ids
  const scoped = !!region || !!ids
  const key = JSON.stringify([region, city, ids])
  const previews = useMemo(() => ids ? readSavedPreviews(ids) : emptyAreas, [ids])
  const previewLookup = useMemo(() => previews.length ? createCatalogLookup(previews) : emptyLookup, [previews])
  const [local, setLocal] = useState<LocalResult>()
  const [failedKey, setFailedKey] = useState('')
  const result = local?.key === key ? local : undefined
  const selected = options.selectedSlug && result ? result.lookup.byId.get(options.selectedSlug) : undefined
  const missingSelection = !!(!ids && options.selectedSlug && result && !selected)
  const [neighbors, setNeighbors] = useState<{ place: ScenicArea; areas: ScenicArea[] }>()
  const localScope = scoped && !!directory && failedKey !== key
  const national = useCatalog(!!options.mapReady, options.urgent, !!options.seedOnly,
    options.active && options.enabled !== false && (!scoped || missingSelection || failedKey === key))
  useEffect(() => {
    if (!options.active || !scoped || !directory || national.loadState === 'ready' || local?.key === key) return
    const controller = new AbortController()
    async function load() {
      let files: CityFile[]
      if (ids) {
        const shards = [...new Set(ids.map(lookupShard))]
        const indexes = await Promise.all(shards.map(i => loadDataset<Record<string,string>>('local/v1/ids-' + i + '.json', controller.signal)))
        const index = new Map(shards.map((shard,i) => [shard,indexes[i]]))
        const filenames = new Set(ids.map(id => index.get(lookupShard(id))?.[id]))
        files = Object.values(directory!.regions).flat().filter(item => filenames.has(item.file))
      } else {
        files = (directory!.regions[region] ?? []).filter(item => !city || item.city === city)
      }
      const batches = await Promise.all(files.map(item => readFileRows(item, controller.signal)))
      const areas = batches.length === 1 ? batches[0] : sortAreas(batches.flat())
      if (!controller.signal.aborted) {
        setFailedKey('')
        setLocal({ key, areas, files: new Set(files.map(f => f.file)), lookup: createCatalogLookup(areas) })
      }
    }
    void load().catch(() => { if (!controller.signal.aborted) setFailedKey(key) })
    return () => controller.abort()
  }, [region, city, ids, scoped, key, directory, options.active, national.loadState === 'ready', local?.key])
  useEffect(() => {
    if (!options.active || !selected || !result || !directory || national.loadState === 'ready') return
    const controller = new AbortController()
    const extra = filesNear(directory, selected).filter(f => !result.files.has(f.file))
    void Promise.all(extra.map(item => readFileRows(item, controller.signal))).then(batches => {
      if (!controller.signal.aborted) setNeighbors({ place: selected, areas: result.areas.concat(...batches) })
    }).catch(() => { if (!controller.signal.aborted) setFailedKey(key) })
    return () => controller.abort()
  }, [selected, result, directory, options.active, key, national.loadState === 'ready'])
  if (!scoped || national.loadState === 'ready' || failedKey === key || missingSelection) return { ...national, nearbyAreas: national.areas }
  const ready = localScope && result
  return { areas: ready ? result.areas : previews, lookup: ready ? result.lookup : previewLookup,
    nearbyAreas: selected && neighbors?.place === selected ? neighbors.areas : ready ? result.areas : emptyAreas,
    metadata: directory?.metadata ?? national.metadata, loadState: ready ? 'ready' : 'loading',
    receivedCount: 0, retryCatalog: national.retryCatalog }
}
