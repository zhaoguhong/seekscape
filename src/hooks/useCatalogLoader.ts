import { startTransition, useCallback, useEffect, useRef, useState } from 'react'
import { initialCatalogSeed, loadFullCatalog, seedPlaces, type CatalogSeed } from '../lib/datasets.ts'
import { createCatalogPool } from '../lib/catalog-pool.ts'
import { scheduleCatalogLoad } from '../lib/catalog-startup.ts'
import { appendCatalogLookup, createCatalogLookup, type CatalogLookup } from '../lib/catalog-lookup.ts'
import { MOBILE_LAYOUT_QUERY } from '../lib/map-layout.ts'
import { appendSearchBatch, prepareSearchIndex, sortAreas, type DatasetMetadata, type ScenicArea } from '../lib/scenic.ts'

export type CatalogLoadState = 'loading' | 'partial' | 'partial-error' | 'ready' | 'error'
export function useCatalogLoader(enabled: boolean, mapReady: boolean, urgent: boolean, seedOnly: boolean) {
  const [catalog, setCatalog] = useState(() => ({ areas: [] as ScenicArea[], lookup: createCatalogLookup() }))
  const [sample, setSample] = useState<typeof catalog>()
  const [metadata, setMetadata] = useState<DatasetMetadata | null>(null)
  const [loadState, setLoadState] = useState<CatalogLoadState>('loading')
  const [receivedCount, setReceivedCount] = useState(0)
  const [attempt, setAttempt] = useState(0)
  const finished = useRef(false)
  // With a cached seed React can batch loading → partial back to partial.
  // Track each new load explicitly so returning from a city can start it.
  const [pending, setPending] = useState<{ start: () => void }>()
  const retryCatalog = useCallback(() => setAttempt(value => value + 1), [])

  useEffect(() => {
    if (!enabled || finished.current) return
    const controller = new AbortController()
    let worker: Worker | undefined
    let started = false
    let completed = false
    setLoadState('loading')
    setReceivedCount(0)
    const complete = (areas: ScenicArea[], lookup: CatalogLookup) => {
      if (controller.signal.aborted) return
      completed = true
      finished.current = true
      startTransition(() => { setCatalog({ areas, lookup }); setLoadState('ready'); setReceivedCount(areas.length) })
    }
    const fail = () => {
      if (!controller.signal.aborted && !completed) setLoadState('partial-error')
      worker?.terminate()
      worker = undefined
    }
    const start = (seed: CatalogSeed) => {
      if (started || controller.signal.aborted) return
      started = true
      const pool = createCatalogPool()
      const staged: ScenicArea[] = []
      let lookup = createCatalogLookup()
      let reportedCount = 0
      let fallbackStarted = false
      const receive = (areas: ScenicArea[], names?: string[]) => {
        appendSearchBatch(staged, areas, names)
        appendCatalogLookup(lookup, areas)
        const count = staged.length
        if (count - reportedCount >= 10000) { reportedCount = count; setReceivedCount(count) }
      }
      const fallback = async () => {
        const areas = await loadFullCatalog(seed, controller.signal)
        for (let offset = 0; offset < areas.length; offset += 750) {
          if (controller.signal.aborted) return
          receive(areas.slice(offset, offset + 750))
          await new Promise(resolve => setTimeout(resolve, 0))
        }
        complete(staged, lookup)
      }
      const startFallback = () => {
        if (fallbackStarted || completed || controller.signal.aborted) return
        fallbackStarted = true
        worker?.terminate()
        worker = undefined
        void fallback().catch(fail)
      }
      try {
        worker = new Worker(new URL('../lib/catalog.worker.ts', import.meta.url), { type: 'module' })
        worker.onmessage = (event: MessageEvent<{ type: string; areas?: ScenicArea[]; names?: string[]; count?: number }>) => {
          if (event.data.type === 'complete') { worker?.terminate(); worker = undefined; return }
          if (controller.signal.aborted || fallbackStarted) return
          if (event.data.type === 'reset') {
            // A later cache chunk failed validation. None of these staged
            // rows have reached the view. Start the static-file retry clean.
            staged.length = 0
            lookup = createCatalogLookup()
            reportedCount = 0
            setReceivedCount(0)
          } else if (event.data.type === 'chunk' && Array.isArray(event.data.areas)) {
            pool(event.data.areas)
            receive(event.data.areas, event.data.names)
          }
          else if (event.data.type === 'ready') {
            const count = staged.length
            if (count > 0 && count === event.data.count && lookup.byId.size === count &&
              (seed.metadata.totalCount === undefined || count === seed.metadata.totalCount)) {
              complete(staged, lookup)
            } else fail()
          } else fail()
        }
        worker.onerror = event => {
          event.preventDefault()
          if (controller.signal.aborted || fallbackStarted) return
          // Module loading/CSP failures arrive asynchronously after construction.
          // Retry only before any data arrives; real catalog errors and partial
          // streams retain their normal retry UI instead of duplicating work.
          if (!staged.length && !completed) startFallback()
          else fail()
        }
        worker.postMessage(seed)
      } catch { startFallback() }
    }
    // Keep a stable small view for Back after opening the full catalog.
    void initialCatalogSeed().then(seed => {
      if (controller.signal.aborted) return
      const areas = sortAreas([...seedPlaces(seed), ...(seed.preview ?? [])])
      prepareSearchIndex(areas)
      const initial = { areas, lookup: createCatalogLookup(areas) }
      setSample(initial)
      setCatalog(initial)
      setMetadata(seed.metadata)
      setLoadState('partial')
      setPending({ start: () => start(seed) })
    }).catch(() => { if (!controller.signal.aborted) setLoadState('error') })
    return () => {
      controller.abort()
      setPending(undefined)
      // A published catalog may still be finishing its atomic IndexedDB write.
      // Its final message terminates that worker even after the view changes.
      if (!completed) worker?.terminate()
    }
  }, [attempt, enabled])
  useEffect(() => {
    if (!enabled || seedOnly || loadState !== 'partial' || !pending) return
    const schedule = scheduleCatalogLoad(pending.start, window.matchMedia(MOBILE_LAYOUT_QUERY).matches)
    if (urgent || attempt > 0) schedule.start()
    else if (mapReady) schedule.mapReady()
    return schedule.cancel
  }, [enabled, seedOnly, loadState, pending, urgent, attempt, mapReady])
  return { ...catalog, sample, metadata, loadState, receivedCount, retryCatalog }
}
