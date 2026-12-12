import type { ScenicArea } from './place-types.ts'
import { normalizedPlaceNames } from './search-normalize.ts'
import { loadFullCatalog, type CatalogSeed } from './datasets.ts'
import { scanCatalogCache, writeCatalogCache } from './catalog-cache.ts'

const batchSize = 750

// Fold names while the main thread builds the preceding batch's lookups.
function sendBatch(areas: ScenicArea[]) {
  self.postMessage({ type: 'chunk', areas, names: areas.map(normalizedPlaceNames) })
}

// Download, streaming decompression, JSON decoding, enrichment and national
// sorting run away from the UI and WebGL event loop.
self.onmessage = (event: MessageEvent<CatalogSeed>) => {
  const version = import.meta.env.PROD ? import.meta.env.VITE_DATA_VERSION : ''
  void (async () => {
    let staged = false
    const cached = await scanCatalogCache(version, event.data.metadata.totalCount, rows => {
      // Each IDB success event yields to the next read. Do not keep a second
      // copy of already delivered batches while validating the remaining IDs.
      staged = true
      for (let offset = 0; offset < rows.length; offset += batchSize) {
        sendBatch(rows.slice(offset, offset + batchSize))
      }
    })
    if (cached !== undefined) {
      self.postMessage({ type: 'ready', count: cached })
      self.postMessage({ type: 'complete' })
      return
    }
    if (staged) self.postMessage({ type: 'reset' })
    const areas = await loadFullCatalog(event.data)
    const saved = writeCatalogCache(version, areas)
    // Small messages also keep structured cloning off the critical path for
    // touch input and map frames. Publish the complete catalog atomically.
    const channel = new MessageChannel()
    for (let offset = 0; offset < areas.length; offset += batchSize) {
      sendBatch(areas.slice(offset, offset + batchSize))
      await new Promise<void>(resolve => {
        channel.port1.onmessage = () => resolve()
        channel.port2.postMessage(null)
      })
    }
    channel.port1.close()
    channel.port2.close()
    self.postMessage({ type: 'ready', count: areas.length })
    await saved
    self.postMessage({ type: 'complete' })
  })().catch((error: unknown) => {
    self.postMessage({ type: 'error', message: error instanceof Error ? error.message : 'Catalog unavailable' })
  })
}
