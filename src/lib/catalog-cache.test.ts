import 'fake-indexeddb/auto'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readCatalogCache, scanCatalogCache, writeCatalogCache } from './catalog-cache.ts'
import type { ScenicArea } from './scenic.ts'

const base: ScenicArea = { slug: 'west-lake', name_zh: '湖', name_en: 'Lake', pinyin: 'hu',
  province_zh: '浙江省', province_en: 'Zhejiang', city_zh: '杭州市', latitude: 30, longitude: 120,
  grade: null, coordinate_source: 'wikidata', profile_url: '', guide_url: '' }

test('catalog cache commits chunks atomically and retains the last good version on clone failure', async () => {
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

test('cache rejects incomplete manifests, duplicate IDs and rows that break search, then accepts a repair', async () => {
  await writeCatalogCache('current', [base])
  assert.equal(await readCatalogCache('current', 2), undefined)
  await writeCatalogCache('current', [base, base])
  assert.equal(await readCatalogCache('current', 2), undefined)
  for (const fields of [{ city_zh: undefined }, { province_zh: undefined }, { aliases: 1 },
    { categories: ['unused'] }, { scope: 'wrong' }, { trail_kind: 'road' }, { coordinate_source: null },
    { grade: '6A', grade_snapshot: '2026-10-01' }, { grade: '5A' }, { grade: '5A', grade_snapshot: '2026-02-30' },
    { grade: '4A', grade_snapshot: '2026-10', grade_source_url: 'https://not-a-roster.example/' },
    { grade: '5A', grade_snapshot: '2026-10', subtype: 'pavilion' },
    { country_codes: ['bad!'] }, { latitude: 100 }, { coordinate_status: 'typo' }]) {
    await writeCatalogCache('current', [{ ...base, ...fields } as ScenicArea])
    assert.equal(await readCatalogCache('current', 1), undefined)
  }
  const restored: ScenicArea[] = [base, { ...base, slug: 'pending', coordinate_status: 'unverified' }]
  await writeCatalogCache('current', restored)
  assert.deepEqual(await readCatalogCache('current', 2), restored)
})

test('cache streams ordered batches but commits no count when a later chunk repeats an ID', async () => {
  const places = Array.from({ length: 5001 }, (_, n) => ({ ...base, slug: 'park-' + n }))
  const batches: string[][] = []
  const stage = (rows: ScenicArea[]) => batches.push(rows.map(row => row.slug))
  await writeCatalogCache('warm', [...places.slice(0, 5000), places[0]])
  assert.equal(await scanCatalogCache('warm', places.length, stage), undefined)
  assert.deepEqual(batches.map(batch => batch.length), [5000])
  assert.equal(await readCatalogCache('warm', places.length), undefined)

  batches.length = 0
  await writeCatalogCache('warm', places)
  assert.equal(await scanCatalogCache('warm', places.length + 1, stage), undefined)
  assert.equal(batches.length, 0)
  assert.equal(await scanCatalogCache('warm', places.length, stage), places.length)
  assert.deepEqual(batches.map(batch => batch.length), [5000, 1])
  assert.deepEqual(batches.flat(), places.map(p => p.slug))
})
