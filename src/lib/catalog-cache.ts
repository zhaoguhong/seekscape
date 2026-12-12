import type { ScenicArea } from './scenic.ts'
import { validateCatalogBatch } from './catalog-assembly.ts'

const DATABASE = 'seekscape:catalog-cache'
const STORE = 'catalog'
// Storage format. The data version already includes the assembly rules.
const SCHEMA = 2
const chunkSize = 5000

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
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE)
      }
      request.onsuccess = () => { request.result.onversionchange = () => request.result.close(); finish(request.result) }
      request.onerror = request.onblocked = () => finish()
    } catch { finish() }
  })
}

// Keep manifest and chunks in one transaction so concurrent tabs and failed
// writes cannot expose a mixture of releases. Read the small manifest first.
async function transaction<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore, accept: (result: T) => void) => void) {
  const database = await openCache().catch(() => undefined)
  if (!database) return
  return new Promise<T | undefined>(resolve => {
    let result: T | undefined
    const tx = database.transaction(STORE, mode)
    const timer = setTimeout(() => { try { tx.abort() } catch { /* Already finished. */ } }, 60000)
    const finish = (value?: T) => { clearTimeout(timer); database.close(); resolve(value) }
    tx.oncomplete = () => finish(result)
    tx.onabort = () => finish()
    try { action(tx.objectStore(STORE), value => { result = value }) }
    catch { tx.abort() }
  }).catch(() => { database.close(); return undefined })
}

// Staged rows are private until the transaction commits and returns a count.
// Only the unique IDs survive between reads in the worker.
export async function scanCatalogCache(version: string, expectedCount: number | undefined, stage: (rows: ScenicArea[]) => void) {
  if (!version) return
  return transaction<number>('readonly', (store, accept) => {
    const manifest = store.get('manifest')
    manifest.onsuccess = () => {
      const record = manifest.result
      if (record?.schema !== SCHEMA || record.version !== version || !Number.isSafeInteger(record.count) || record.count < 1) return
      if (expectedCount !== undefined && record.count !== expectedCount) return
      const ids = new Set<string>()
      function readChunk() {
        const request = store.get(ids.size / chunkSize)
        request.onsuccess = () => {
          const rows = request.result
          if (!Array.isArray(rows) || rows.length !== Math.min(record.count - ids.size, chunkSize) ||
              !validateCatalogBatch(rows, ids)) return
          stage(rows)
          if (ids.size < record.count) readChunk()
          else accept(ids.size)
        }
      }
      readChunk()
    }
  })
}

export async function readCatalogCache(version: string, expectedCount?: number) {
  const areas: ScenicArea[] = []
  const count = await scanCatalogCache(version, expectedCount, rows => areas.push(...rows))
  return count === undefined ? undefined : areas
}

export async function writeCatalogCache(version: string, areas: ScenicArea[]) {
  if (!version || !areas.length) return
  await transaction('readwrite', store => {
    store.clear()
    for (let offset = 0; offset < areas.length; offset += chunkSize) {
      store.put(areas.slice(offset, offset + chunkSize), offset / chunkSize)
    }
    store.put({ version, schema: SCHEMA, count: areas.length }, 'manifest')
  })
}
