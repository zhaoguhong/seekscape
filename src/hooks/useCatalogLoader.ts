import { startTransition, useCallback, useEffect, useRef, useState } from 'react'
import { loadCatalogSeed, loadFullCatalog, seedPlaces, type CatalogSeed } from '../lib/datasets.ts'
import { scheduleCatalogLoad } from '../lib/catalog-startup.ts'
import { appendCatalogLookup, createCatalogLookup, type CatalogLookup } from '../lib/catalog-lookup.ts'
import { MOBILE_LAYOUT_QUERY } from '../lib/map-layout.ts'
import { prepareSearchIndex, sortAreas, type DatasetMetadata, type ScenicArea } from '../lib/scenic.ts'

export type CatalogLoadState = 'loading' | 'partial' | 'partial-error' | 'ready' | 'error'
export function useCatalogLoader(enabled: boolean, mapReady: boolean, urgent: boolean, seedOnly: boolean) {
  const [catalog, setCatalog] = useState(() => ({ areas: [] as ScenicArea[], lookup: createCatalogLookup() }))
  const [metadata, setMetadata] = useState<DatasetMetadata | null>(null)
  const [loadState, setLoadState] = useState<CatalogLoadState>('loading')
  const [receivedCount, setReceivedCount] = useState(0)
  const [attempt, setAttempt] = useState(0)
  const finished = useRef(false)
  const scheduleRef = useRef<ReturnType<typeof scheduleCatalogLoad> | null>(null)
  const loadNational = useRef<() => void>(undefined)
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
      const batches: ScenicArea[][] = []
      const lookup = createCatalogLookup()
      let count = 0
      let reportedCount = 0
      let receivedChunk = false
      let fallbackStarted = false
      const receive = (areas: ScenicArea[]) => {
        prepareSearchIndex(areas)
        appendCatalogLookup(lookup, areas)
        batches.push(areas)
        count += areas.length
        if (count - reportedCount >= 10000) { reportedCount = count; setReceivedCount(count) }
      }
      const fallback = async () => {
        const areas = await loadFullCatalog(seed, controller.signal)
        for (let offset = 0; offset < areas.length; offset += 750) {
          if (controller.signal.aborted) return
          receive(areas.slice(offset, offset + 750))
          await new Promise(resolve => setTimeout(resolve, 0))
        }
        complete(areas, lookup)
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
        worker.onmessage = (event: MessageEvent<{ type: string; areas?: ScenicArea[]; count?: number }>) => {
          if (event.data.type === 'complete') { worker?.terminate(); worker = undefined; return }
          if (controller.signal.aborted || fallbackStarted) return
          if (event.data.type === 'chunk' && Array.isArray(event.data.areas)) {
            receivedChunk = true
            receive(event.data.areas)
          }
          else if (event.data.type === 'ready') {
            if (count > 0 && count === event.data.count && lookup.byId.size === count) {
              complete(([] as ScenicArea[]).concat(...batches), lookup)
              batches.length = 0
            } else fail()
          } else fail()
        }
        worker.onerror = event => {
          event.preventDefault()
          if (controller.signal.aborted || fallbackStarted) return
          // Module loading/CSP failures arrive asynchronously after construction.
          // Retry only before any data arrives; real catalog errors and partial
          // streams retain their normal retry UI instead of duplicating work.
          if (!receivedChunk && !completed) startFallback()
          else fail()
        }
        worker.postMessage(seed)
      } catch { startFallback() }
    }
    void loadCatalogSeed(controller.signal).then(seed => {
      if (controller.signal.aborted) return
      const areas = sortAreas([...seedPlaces(seed), ...(seed.preview ?? [])])
      prepareSearchIndex(areas)
      setCatalog({ areas, lookup: createCatalogLookup(areas) })
      setMetadata(seed.metadata)
      setLoadState('partial')
      loadNational.current = () => start(seed)
    }).catch(() => { if (!controller.signal.aborted) setLoadState('error') })
    return () => {
      controller.abort()
      scheduleRef.current?.cancel()
      scheduleRef.current = null
      loadNational.current = undefined
      // A published catalog may still be finishing its atomic IndexedDB write.
      // Its final message terminates that worker even after the view changes.
      if (!completed) worker?.terminate()
    }
  }, [attempt, enabled])
  useEffect(() => {
    if (seedOnly || loadState !== 'partial' || !loadNational.current) return
    const schedule = scheduleCatalogLoad(loadNational.current, window.matchMedia(MOBILE_LAYOUT_QUERY).matches)
    scheduleRef.current = schedule
    return () => { schedule.cancel(); scheduleRef.current = null }
  }, [seedOnly, loadState])
  useEffect(() => { if (mapReady) scheduleRef.current?.mapReady() }, [mapReady, loadState, seedOnly])
  useEffect(() => { if (urgent || attempt > 0) scheduleRef.current?.start() }, [urgent, attempt, loadState, seedOnly])
  return { ...catalog, metadata, loadState, receivedCount, retryCatalog }
}
