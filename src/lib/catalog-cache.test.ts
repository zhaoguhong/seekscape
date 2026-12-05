import 'fake-indexeddb/auto'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readCatalogCache, writeCatalogCache } from './catalog-cache.ts'
import type { ScenicArea } from './scenic.ts'

test('catalog cache commits chunks atomically and retains the last good version on clone failure', async () => {
  const base = { name_zh: '湖', latitude: 30, longitude: 120 } as ScenicArea
  const places = Array.from({ length: 5001 }, (_, n) => ({ ...base, slug: 'lake-' + n }))
  await writeCatalogCache('first', places)
  assert.deepEqual(await readCatalogCache('first'), places)
  assert.equal(await readCatalogCache('other'), undefined)
  const broken = [...places]
  Object.assign(broken[5000] = { ...places[5000] }, { uncloneable() {} })
  await writeCatalogCache('second', broken)
  assert.equal(await readCatalogCache('second'), undefined)
  assert.deepEqual(await readCatalogCache('first'), places)
  await writeCatalogCache('second', places.slice(0, 2))
  assert.deepEqual(await readCatalogCache('second'), places.slice(0, 2))
  assert.equal(await readCatalogCache('first'), undefined)
})
