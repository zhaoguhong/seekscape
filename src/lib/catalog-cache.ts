import type { ScenicArea } from './scenic.ts'

const DATABASE = 'seekscape:catalog-cache'
const STORE = 'catalog'
// Bump when assembly rules change, even if the source bytes stay the same.
const SCHEMA = 1
interface CachedCatalog { version: string; schema: number; areas: ScenicArea[] }

async function openCache(): Promise<IDBDatabase | undefined> {
  if (!globalThis.indexedDB) return undefined
  return new Promise(resolve => {
    let finished = false
    const finish = (database?: IDBDatabase) => {
      if (finished) { database?.close(); return }
      finished = true
      clearTimeout(timer)
      resolve(database)
    }
    const timer = setTimeout(() => finish(), 1500)
    try {
      const request = indexedDB.open(DATABASE, 1)
      request.onupgradeneeded = () => request.result.createObjectStore(STORE)
      request.onsuccess = () => { request.result.onversionchange = () => request.result.close(); finish(request.result) }
      request.onerror = request.onblocked = () => finish()
    } catch { finish() }
  })
}

// Cache failures (private browsing, quota, eviction) are always optional.
async function transaction<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> {
  const database = await openCache().catch(() => undefined)
  if (!database) return undefined
  return new Promise(resolve => {
    let result: T | undefined
    let finished = false
    const finish = (value?: T) => {
      if (finished) return
      finished = true
      clearTimeout(timer)
      database.close()
      resolve(value)
    }
    let tx: IDBTransaction | undefined
    const timer = setTimeout(() => { try { tx?.abort() } catch { /* Already finished. */ } finish() }, 5000)
    try {
      tx = database.transaction(STORE, mode)
      const request = action(tx.objectStore(STORE))
      request.onsuccess = () => { result = request.result }
      tx.oncomplete = () => finish(result)
      tx.onerror = tx.onabort = () => finish()
    } catch { finish() }
  })
}

export async function readCatalogCache(version: string): Promise<ScenicArea[] | undefined> {
  if (!version) return undefined
  const record = await transaction<CachedCatalog | undefined>('readonly', store => store.get('current'))
  if (record?.schema !== SCHEMA || record.version !== version || !Array.isArray(record.areas) || !record.areas.length) return undefined
  if (!record.areas.every(area => area && typeof area.slug === 'string' && typeof area.name_zh === 'string' && Number.isFinite(area.longitude) && Number.isFinite(area.latitude))) return undefined
  return record.areas
}

export async function writeCatalogCache(version: string, areas: ScenicArea[]): Promise<void> {
  if (!version || !areas.length) return
  // One atomic replacement bounds storage to one dataset version.
  await transaction('readwrite', store => store.put({ version, schema: SCHEMA, areas } satisfies CachedCatalog, 'current'))
}
