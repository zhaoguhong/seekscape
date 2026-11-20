import { loadFullCatalog, type CatalogSeed } from './datasets.ts'
import { readCatalogCache, writeCatalogCache } from './catalog-cache.ts'

// Download, streaming decompression, JSON decoding, enrichment and national
// sorting run away from the UI and WebGL event loop.
self.onmessage = (event: MessageEvent<CatalogSeed>) => {
  const version = import.meta.env.PROD ? import.meta.env.VITE_DATA_VERSION : ''
  void (async () => {
    const cached = await readCatalogCache(version)
    const areas = cached ?? await loadFullCatalog(event.data)
    const saved = cached ? Promise.resolve() : writeCatalogCache(version, areas)
    // Small messages also keep structured cloning off the critical path for
    // touch input and map frames. Publish the complete catalog atomically.
    for (let offset = 0; offset < areas.length; offset += 750) {
      self.postMessage({ type: 'chunk', areas: areas.slice(offset, offset + 750) })
      await new Promise(resolve => setTimeout(resolve, 0))
    }
    self.postMessage({ type: 'ready', count: areas.length })
    await saved
    self.postMessage({ type: 'complete' })
  })().catch((error: unknown) => {
    self.postMessage({ type: 'error', message: error instanceof Error ? error.message : 'Catalog unavailable' })
  })
}
