import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useCatalogLoader } from './useCatalogLoader.ts'

interface Demand { mapReady: boolean; urgent: boolean; seedOnly: boolean }
type Catalog = ReturnType<typeof useCatalogLoader>
const CatalogContext = createContext<{ catalog: Catalog; request: (demand: Demand) => () => void } | null>(null)

export function CatalogProvider({ children }: { children: ReactNode }) {
  const [requests, setRequests] = useState<Demand[]>([])
  const request = useMemo(() => (demand: Demand) => {
    setRequests(previous => [...previous, demand])
    return () => setRequests(previous => previous.filter(item => item !== demand))
  }, [])
  const catalog = useCatalogLoader(requests.length > 0, requests.some(r => r.mapReady),
    requests.some(r => r.urgent && !r.seedOnly), requests.every(r => r.seedOnly))
  return <CatalogContext.Provider value={{ catalog, request }}>{children}</CatalogContext.Provider>
}

// Reuse a completed national catalog for subsequent local views without a
// second fetch, decode or lookup rebuild. Reading it does not create demand.
export function useCompletedCatalog() {
  const shared = useContext(CatalogContext)
  return shared?.catalog.loadState === 'ready' ? shared.catalog : undefined
}

export function useCatalog(mapReady: boolean, urgent: boolean, seedOnly: boolean, enabled = true) {
  const context = useContext(CatalogContext)
  if (!context) throw new Error('Missing catalog provider')
  const { request, catalog } = context
  useEffect(() => {
    if (enabled) return request({ mapReady, urgent, seedOnly })
  }, [request, enabled, mapReady, urgent, seedOnly])
  return catalog
}
