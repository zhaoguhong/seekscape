import { missingHighlightIds } from '../lib/nearby-discovery.ts'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { loadDataset } from '../lib/datasets.ts'
import { createCatalogLookup } from '../lib/catalog-lookup.ts'
import { hasVerifiedPosition, sortAreas, type ScenicArea } from '../lib/scenic.ts'
import { readSavedPreviews } from '../lib/saved-preview.ts'
import { cityParts, type Center, type LocalDirectory, type PlaceFile } from '../lib/local-catalog.ts'
import { checkActive, checkDirectory, idFiles, spatialFiles, readIdCatalog, readRows } from '../lib/catalog-files.ts'
import { useCatalog, useCompletedCatalog } from './useCatalog.tsx'
import { useQueryPreview } from './useQueryPreview.ts'
export { useExactPlaceSearch } from './useQueryPreview.ts'
import type { CatalogLoadState } from './useCatalogLoader.ts'

let directoryRequest: Promise<LocalDirectory> | undefined
export function loadCityDirectory() {
  directoryRequest ??= loadDataset('local/v2/directory.json', undefined, checkDirectory).catch(error => {
    directoryRequest = undefined
    throw error
  })
  return directoryRequest
}

export function useCityDirectory(enabled: boolean) {
  const [directory, setDirectory] = useState<LocalDirectory>()
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const retry = useCallback(() => setAttempt(n => n + 1), [])
  useEffect(() => {
    if (!enabled || directory) return
    let active = true
    setFailed(false)
    void loadCityDirectory().then(value => { if (active) setDirectory(value) }, () => { if (active) setFailed(true) })
    return () => { active = false }
  }, [enabled, directory, attempt])
  return { directory, failed, retry }
}

const emptyAreas: ScenicArea[] = []
const emptyLookup = createCatalogLookup()
interface LocalResult { key: string; areas: ScenicArea[]; lookup: ReturnType<typeof createCatalogLookup>; files: Set<string>; state: CatalogLoadState }
function localResult(key: string, areas: ScenicArea[], files: Set<string>, state: CatalogLoadState): LocalResult {
  return { key, areas, lookup: createCatalogLookup(areas), files, state }
}

interface Options {
  active: boolean; enabled?: boolean; mapReady?: boolean; urgent: boolean; seedOnly?: boolean
  selectedSlug?: string; ids?: string[]; center?: Center; query?: string
  directoryFailed?: boolean; retryDirectory?: () => void
}
export function usePlaceCatalog(region: string, city: string, directory: LocalDirectory | undefined, options: Options) {
  const { ids, center, selectedSlug, directoryFailed, retryDirectory } = options
  const active = options.active && options.enabled !== false
  // A single shared destination also needs the rest of its local package
  // for site highlights. Avoid separate ID lookups for those neighbors.
  const direct = ids?.length === 1 && ids[0] === selectedSlug
  const scoped = !!region || !!city || !!ids || !!center
  const term = !scoped ? options.query?.trim() || '' : ''
  const key = JSON.stringify([region, city, ids, center?.latitude, center?.longitude, center?.radius])
  const previews = useMemo(() => ids ? readSavedPreviews(ids) : emptyAreas, [ids])
  const previewLookup = useMemo(() => previews.length ? createCatalogLookup(previews) : emptyLookup, [previews])
  const allFiles = useMemo(() => directory ? Object.values(directory.regions).flat().flatMap(cityParts) : [], [directory])
  const complete = useCompletedCatalog()
  const residentAreas = useMemo(() => {
    if (!active || !complete) return emptyAreas
    if (ids) return ids.flatMap(id => { const area = complete.lookup.byId.get(id); return area ? [area] : [] })
    const regional = region ? complete.lookup.byRegion.get(region) ?? emptyAreas : complete.areas
    return city ? regional.filter(area => area.city_zh === city) : regional
  }, [active, complete, ids, region, city])
  const quick = useQueryPreview(term, active && !scoped && !complete, directory, allFiles)
  const national = useCatalog(!!options.mapReady, options.urgent, !!options.seedOnly,
    active && !scoped && (!!complete || !term || quick.released || !!directoryFailed))
  const [local, setLocal] = useState<LocalResult>()
  const previousIds = useRef(new Map<string, ScenicArea>())
  const [attempt, setAttempt] = useState(0)
  const retryLocal = useCallback(() => { if (directoryFailed) retryDirectory?.(); setAttempt(n => n+1) }, [directoryFailed, retryDirectory])
  const result = local?.key === key ? local : undefined
  const [neighborAttempt, setNeighborAttempt] = useState(0)
  const retryNeighbors = useCallback(() => setNeighborAttempt(n => n+1), [])
  const [neighbors, setNeighbors] = useState<{ key: string; slug: string; areas: ScenicArea[]; failed: boolean }>()
  useEffect(() => {
    if (!active || complete || !scoped || !directory) return
    const controller = new AbortController()
    const signal = controller.signal
    const manifest = directory
    async function load() {
      if (ids && !direct) {
        const available = new Map(allFiles.map(file => [file.file, file]))
        const { found, failed } = await readIdCatalog(ids, available, previousIds.current, signal,
          rows => setLocal(localResult(key, rows, new Set(), 'partial')))
        checkActive(signal)
        previousIds.current = found
        // A filtered ID result never represents a full city file for nearby searches.
        const areas = sortAreas([...found.values()])
        setLocal(localResult(key, areas, new Set(), failed ? (areas.length ? 'partial-error' : 'error') : 'ready'))
        return
      }
      let files: PlaceFile[]
      let failed = false
      if (ids || center) {
        const selection = ids ? await idFiles(ids, signal) : await spatialFiles(manifest, center!, signal)
        files = allFiles.filter(item => selection.files.has(item.file))
        failed = selection.failed || files.length !== selection.files.size
      } else {
        const cities = region ? manifest.regions[region] ?? [] : Object.values(manifest.regions).flat()
        files = cities.filter(item => !city || item.city === city).flatMap(cityParts)
      }
      const batches = new Map<string, ScenicArea[]>()
      const loaded = new Set<string>()
      // Publish the first usable package immediately. Keep a small queue so a
      // user selecting a city doesn't leave every province package in flight.
      let next = 0
      async function readNext() {
        while (next < files.length) {
          checkActive(signal)
          const file = files[next++]
          try {
            const rows = await readRows(file, signal)
            checkActive(signal)
            batches.set(file.file, rows)
            loaded.add(file.file)
            if (batches.size === 1 && files.length > 1)
              setLocal(localResult(key, rows, new Set(loaded), 'partial'))
          } catch (error) {
            if (signal.aborted) throw error
            failed = true
          }
        }
      }
      await Promise.all(Array.from({ length: Math.min(6, files.length) }, readNext))
      const areas = sortAreas(files.flatMap(file => batches.get(file.file) ?? []))
      if (!signal.aborted) setLocal(localResult(key, areas, loaded, failed ? (areas.length ? 'partial-error' : 'error') : 'ready'))
    }
    void load().catch(() => { if (!signal.aborted) setLocal(localResult(key, [], new Set(), 'error')) })
    return () => controller.abort()
  }, [active, complete, scoped, directory, allFiles, key, ids, direct, region, city, center?.latitude, center?.longitude, attempt])

  const selected = selectedSlug && result?.lookup.byId.get(selectedSlug)
  // A valid historical share can carry a stale city/region. Resolve its ID
  // independently without downloading the national catalog or changing filters.
  const [outside, setOutside] = useState<{key: string; slug: string; area?: ScenicArea; failed?: boolean}>()
  const missing = selectedSlug && !ids && result?.state === 'ready' && !selected
  useEffect(() => {
    if (!active || complete || !missing || !selectedSlug) return
    const controller = new AbortController()
    const signal = controller.signal
    void idFiles([selectedSlug], signal).then(async ({ files, failed }) => {
      const parts = allFiles.filter(item => files.has(item.file))
      const rows = await Promise.all(parts.map(part => readRows(part, signal)))
      const area = rows.flat().find(p => p.slug === selectedSlug)
      if (!signal.aborted) setOutside({ key, slug: selectedSlug, area, failed: failed || (files.size > 0 && !area) })
    }).catch(() => { if (!signal.aborted) setOutside({key, slug: selectedSlug, failed: true}) })
    return () => controller.abort()
  }, [active, complete, missing, selectedSlug, key, attempt, allFiles])
  const external = missing && outside?.key === key && outside.slug === selectedSlug ? outside : undefined
  const primary = selected || external?.area
  const lookup = useMemo(() => {
    if (!result || !external?.area) return result?.lookup ?? previewLookup
    const byId = new Map(result.lookup.byId)
    byId.set(external.area.slug, external.area)
    return { ...result.lookup, byId }
  }, [result, external, previewLookup])

  useEffect(() => {
    if (!active || complete || !primary || !hasVerifiedPosition(primary) || !result || !directory) return
    const controller = new AbortController()
    const signal = controller.signal
    const manifest = directory, current = result, place = primary
    async function load() {
      const missing = missingHighlightIds(place, current.lookup.byId)
      const batches = await Promise.all([spatialFiles(manifest, place, signal), idFiles(missing, signal)])
      const filenames = new Set(batches.flatMap(batch => [...batch.files]))
      for (const file of current.files) filenames.delete(file)
      const files = allFiles.filter(f => filenames.has(f.file))
      const responses = await Promise.allSettled(files.map(f => readRows(f, signal)))
      if (signal.aborted) return
      const loaded = responses.flatMap(r => r.status === 'fulfilled' ? r.value : [])
      const areas = current.areas.concat(loaded.filter(row => !current.lookup.byId.has(row.slug)))
      const failed = files.length !== filenames.size || batches.some(batch => batch.failed) || responses.some(r => r.status === 'rejected')
      setNeighbors({key, slug: place.slug, areas, failed})
    }
    void load().catch(() => {
      if (!signal.aborted) setNeighbors({key, slug: primary.slug, areas: result.areas, failed:true})
    })
    return () => controller.abort()
  }, [active, complete, primary, result, directory, allFiles, key, neighborAttempt])

  const currentNeighbors = primary && neighbors?.slug === primary.slug && neighbors.key === key ? neighbors : undefined
  const nearby = { neighborError: !!currentNeighbors?.failed, retryNeighbors }
  if (!active) return { ...national, areas: emptyAreas, lookup: emptyLookup, nearbyAreas: emptyAreas, ...nearby }
  if (complete) return { ...complete, areas: residentAreas, nearbyAreas: complete.areas, neighborError: false, retryNeighbors }
  if (!scoped) {
    const early = quick.result
    if (early?.areas.length && national.loadState !== 'ready') {
      return { ...national, areas: early.areas, lookup: early.lookup, nearbyAreas: early.areas, ...nearby,
        loadState: national.loadState.includes('error') ? 'partial-error' : 'partial' }
    }
    return { ...national, nearbyAreas: national.areas, ...nearby }
  }
  return { areas: result?.areas.length ? result.areas : previews, lookup,
    nearbyAreas: currentNeighbors?.areas ?? result?.areas ?? emptyAreas, ...nearby,
    metadata: directory?.metadata ?? national.metadata,
    loadState: directoryFailed || external?.failed ? 'error' : missing && !external ? 'loading' : result?.state ?? 'loading',
    receivedCount: 0, retryCatalog: retryLocal }
}
