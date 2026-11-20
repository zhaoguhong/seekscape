import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { gunzipSync } from 'node:zlib'
import { createLocalCatalogAssets } from '../../scripts/lib/startup-assets.ts'
import { assembleCatalog } from './catalog-assembly.ts'
import { lookupShard, filesNear, matchingCities, unpackPlaces, type LocalDirectory } from './local-catalog.ts'
import { getRegion } from './regions.ts'
import { nearbyPlaces } from './scenic.ts'

test('local packages reproduce the national catalog, including unknown cities and cross-border neighbors', async () => {
  const root = new URL('../../public/data/', import.meta.url)
  const read = async (name: string) => JSON.parse(await readFile(new URL(name + '.json', root), 'utf8'))
  const [base, extra, enrichments, metadata, index, additional, ratedOsm, grades, voyage, voyagePatches] =
    await Promise.all(['scenic-areas', 'open-places', 'enrichments', 'metadata', 'osm-index', 'additional-places',
      'rated-osm-places', 'grade-enrichments', 'wikivoyage-places', 'additional-enrichments'].map(read))
  const all = assembleCatalog({ base, extra, enrichments, metadata }, { index, additional, ratedOsm, grades, voyage, voyagePatches })
  const original = new Map(all.map(p => [p.slug, p]))
  const assets = await createLocalCatalogAssets(fileURLToPath(root))
  const directory: LocalDirectory = JSON.parse(assets.get('local/v1/directory.json')!.source)
  assert.equal(Object.keys(directory.regions).length, 34)
  const bySlug = new Map<string, string>()
  for (const [region, cities] of Object.entries(directory.regions)) {
    for (const item of cities) {
      const compressed = assets.get(item.file)!.compressed
      const places = unpackPlaces(JSON.parse(gunzipSync(compressed).toString()))
      assert.equal(places.length, item.count)
      for (const place of places) {
        assert.equal(getRegion(place.province_zh)?.id, region)
        assert.equal(place.city_zh, item.city)
        assert.ok(!bySlug.has(place.slug))
        bySlug.set(place.slug, item.file)
        assert.deepEqual(place, JSON.parse(JSON.stringify(original.get(place.slug))))
      }
    }
  }
  assert.equal(bySlug.size, metadata.totalCount)
  for (const [name,city] of [['南京路步行街','上海市'],['吉林省博物院','长春市']]) {
    const names = JSON.parse(assets.get('local/v1/names-'+lookupShard(name)+'.json')!.source)
    assert.ok(names[name].some((row:string[]) => row[4] === city || row[3] === 'shanghai' && city === '上海市'))
  }
  for (const id of ['osm-n5042033121','overture-3fbee04c-f9b6-49b4-bce7-2796c9f6253a']) {
    const ids = JSON.parse(assets.get('local/v1/ids-'+lookupShard(id)+'.json')!.source)
    assert.equal(ids[id],bySlug.get(id))
  }
  const [suzhou] = matchingCities(directory, '苏州博物馆')
  assert.equal(suzhou.city, '苏州市')
  assert.equal(suzhou.count, all.filter(p => p.city_zh === suzhou.city && p.province_zh === '江苏省').length)
  assert.equal(matchingCities(directory, '布达拉宫').length, 0)
  for (const id of ['jinji-lake', 'potala-palace', 'west-lake']) {
    const place = original.get(id)!
    const files = new Set(filesNear(directory, place).map(row => row.file))
    assert.ok(nearbyPlaces(place, all, Infinity).every(row => files.has(bySlug.get(row.slug)!)))
  }
})
