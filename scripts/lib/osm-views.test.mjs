import assert from 'node:assert/strict'
import { test } from 'node:test'
import { decodeOsmIndex } from '../../src/lib/catalog-assembly.ts'
import { osmViews } from './osm-views.mjs'

const taipei = {
  slug: 'osm-n1', province_zh: '台湾省', city_zh: '台北市', categories: ['museum'],
  district_zh: '信义区', district_en: 'Xinyi District',
}
const indexFor = places => osmViews(places).next().value[1]

test('OSM decoding shares empty aliases and identical categories within a batch', () => {
  const index = indexFor([
    taipei,
    { ...taipei, slug: 'osm-n2', aliases: ['館'] },
    { ...taipei, slug: 'osm-n3', categories: ['park'] },
  ])
  const decoded = decodeOsmIndex(index)
  assert(Object.isFrozen(decoded[0].aliases))
  assert(Object.isFrozen(decoded[0].categories))
  for (const [first, second, third] of [decoded, structuredClone(decoded)]) {
    assert.equal(first.categories, second.categories)
    assert.deepEqual(first.categories, ['museum'])
    assert.deepEqual(third.categories, ['park'])
    assert.equal(first.aliases, third.aliases)
    assert.deepEqual(first.aliases, [])
    assert.deepEqual(second.aliases, ['館'])
  }
})

test('OSM labels stay local to their city, including when a district has a namesake', () => {
  const keelung = { ...taipei, slug: 'osm-n2', city_zh: '基隆市', district_en: 'Xinyi' }
  const index = indexFor([taipei, keelung, { ...taipei, slug: 'osm-n3' }])
  assert.equal(index.rows[0].length, 16)
  assert.deepEqual(decodeOsmIndex(index).map(p => p.district_en), ['Xinyi District', 'Xinyi', 'Xinyi District'])
  const legacy = indexFor([{ ...taipei, district_en: undefined }])
  assert(!('districts' in legacy))
  assert.equal(decodeOsmIndex(legacy)[0].district_en, undefined)
})

test('OSM indexing refuses to invent a missing translation or overwrite a conflicting one', () => {
  for (const district_en of [undefined, 'Another name']) {
    const other = { ...taipei, slug: 'osm-n2', district_en }
    for (const rows of [[other, taipei], [taipei, other]]) {
      assert.throws(() => indexFor(rows), /Ambiguous district label/)
    }
  }
})
