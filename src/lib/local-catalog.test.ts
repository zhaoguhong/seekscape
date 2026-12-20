import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { gunzipSync } from 'node:zlib'
import { createLocalCatalogAssets } from '../../scripts/lib/startup-assets.ts'
import { assembleCatalog } from './catalog-assembly.ts'
import { lookupShard, cityParts, nearbyTiles, nearbyFileNames, matchingCities, previewFromCard, unpackPlaces, type LocalDirectory, type SearchCard } from './local-catalog.ts'
import { placeRegion, REGIONS } from './regions.ts'
import { getCategories, getScope, locationWithDistrict, nearbyPlaces, normalizeSearch, placeRank } from './scenic.ts'

test('local packages reproduce the national catalog, including unknown cities and cross-border neighbors', async () => {
  const root = new URL('../../public/data/', import.meta.url)
  const read = async (name: string) => JSON.parse(await readFile(new URL(name + '.json', root), 'utf8'))
  const [base, extra, enrichments, metadata, index, additional, ratedOsm, grades, voyage, voyagePatches, world] =
    await Promise.all(['scenic-areas', 'open-places', 'enrichments', 'metadata', 'osm-index', 'additional-places',
      'rated-osm-places', 'grade-enrichments', 'wikivoyage-places', 'additional-enrichments', 'world-places'].map(read))
  const all = assembleCatalog({ base, extra, enrichments, metadata, world }, { index, additional, ratedOsm, grades, voyage, voyagePatches })
  const original = new Map(all.map(p => [p.slug, p]))
  const assets = await createLocalCatalogAssets(fileURLToPath(root))
  const directory: LocalDirectory = JSON.parse(assets.get('local/v2/directory.json')!.source)
  assert.deepEqual(Object.keys(directory.regions).sort(), [...REGIONS.map(r => r.id), 'world'].sort())
  const yuncheng = directory.regions.shanxi.find(row => row.city === '运城市')!
  assert.equal(yuncheng.file, 'local/v2/shanxi-7.json')
  const bySlug = new Map<string, string>()
  for (const [region, cities] of Object.entries(directory.regions)) {
    for (const city of cities) for (const item of cityParts(city)) {
      const compressed = assets.get(item.file)!.compressed
      const places = unpackPlaces(JSON.parse(gunzipSync(compressed).toString()))
      assert.equal(places.length, item.count)
      for (const place of places) {
        assert.equal(placeRegion(place)?.id, region)
        assert.equal(place.city_zh, city.city)
        assert.ok(!bySlug.has(place.slug))
        bySlug.set(place.slug, item.file)
        assert.deepEqual(place, JSON.parse(JSON.stringify(original.get(place.slug))))
      }
    }
  }
  assert.equal(bySlug.size, metadata.totalCount + world.length)
  const review = JSON.parse(await readFile(new URL('../../scripts/data/municipal-city-review.json', import.meta.url), 'utf8')) as {
    municipalities: Record<string, { zh: string; en: string }>
    records: { slug: string; region: string; decision: string }[]
  }
  for (const [region, city] of Object.entries(review.municipalities)) {
    const oldFile = 'local/v2/' + region + '-1.json'
    const oldPlaces = unpackPlaces(JSON.parse(assets.get(oldFile)!.source))
    const oldIds = oldPlaces.map(p => p.slug)
    const rows = review.records.filter(row => row.region === region)
    assert.deepEqual(oldIds.sort(), rows.map(row => row.slug).sort())
    for (const row of rows) {
      const place = original.get(row.slug)!
      const biancheng = row.slug === 'overture-50547d5f-5a30-4ad1-a4c1-b6ddf9ff79a7'
      if (biancheng) {
        assert.deepEqual([place.province_zh, place.city_zh, place.city_en, place.district_zh, place.coordinate_status],
          ['湖南省', '湘西土家族苗族自治州', 'Xiangxi', '花垣县', undefined])
        assert.deepEqual([place.longitude, place.latitude], [109.2747069, 28.5047819])
        assert.equal(place.coordinate_source_url, 'https://www.openstreetmap.org/node/2167042542')
        const prior = unpackPlaces(JSON.parse(assets.get('local/v2/chongqing-1-remaining.json')!.source))
        assert.equal(prior.length, 6)
        assert.equal(prior.find(p => p.slug === row.slug)?.province_zh, '重庆市')
        const legacy = unpackPlaces(JSON.parse(assets.get('local/v1/chongqing-1.json')!.source))
        for (const previous of [prior, oldPlaces, legacy])
          assert.equal(previous.find(p => p.slug === row.slug)?.coordinate_status, 'unverified')
      } else {
        assert.deepEqual([place.city_zh, place.city_en], row.decision === 'fill' ? [city.zh, city.en] : ['', ''], row.slug)
      }
      const file = bySlug.get(row.slug)
      assert.ok(cityParts(directory.regions[biancheng ? 'hunan' : region].find(group => group.city === place.city_zh)!).some(part => part.file === file))
    }
  }
  for (const [name,city] of [['南京路步行街','上海市'],['吉林省博物院','长春市']]) {
    const names = JSON.parse(assets.get('local/v2/names-'+lookupShard(name)+'.json')!.source)
    assert.ok(names[name].some((row:string[]) => row[4] === city || row[3] === 'shanghai' && city === '上海市'))
  }
  for (const id of ['osm-n5042033121','overture-3fbee04c-f9b6-49b4-bce7-2796c9f6253a']) {
    const ids = JSON.parse(assets.get('local/v2/ids-'+lookupShard(id)+'.json')!.source)
    assert.equal(ids[id],bySlug.get(id))
  }
  const legacy = JSON.parse(assets.get('local/v1/directory.json')!.source)
  const assignments = JSON.parse(await readFile(new URL('../../scripts/data/city-gaps.json', import.meta.url), 'utf8'))
  const older = new Map<string, Set<string>>()
  for (const row of assignments.records) {
    const place = original.get(row.slug)!
    assert.deepEqual([place.name_zh, place.longitude, place.latitude, place.city_zh, place.city_en],
      [row.name, ...row.coordinates, row.city, row.city_en], row.slug)
    assert.equal(placeRegion(place)?.id, row.region)
    assert.match(bySlug.get(row.slug)!, /-assigned(-[0-9]+)?\.json$/)
    if (!older.has(row.region)) {
      const old = legacy.regions[row.region].find((entry: {city: string}) => !entry.city)
      const stem = old.file.replace('/v1/', '/v2/').slice(0, -5)
      const ids = new Set<string>()
      for (let n = 0; ; n++) {
        const part = assets.get(stem + (n ? '-' + n : '') + '.json')
        if (!part) break
        for (const previous of unpackPlaces(JSON.parse(part.source))) ids.add(previous.slug)
      }
      assert.equal(ids.size, old.count, row.region)
      older.set(row.region, ids)
    }
    assert.ok(older.get(row.region)?.has(row.slug), row.slug)
  }
  const pointReview = JSON.parse(await readFile(new URL('../../scripts/data/coordinate-followup.json', import.meta.url), 'utf8'))
  const notes = JSON.parse(await readFile(new URL('../data/coordinate-notes.json', import.meta.url), 'utf8'))
  assert.deepEqual(Object.keys(notes).sort(), [...original.values()].filter(p => p.coordinate_status === 'unverified').map(p => p.slug).sort())
  const restored = new Set<string>()
  const prior = unpackPlaces(JSON.parse(assets.get('local/v2/taiwan-0-remaining.json')!.source))
  for (const row of pointReview.records) {
    const place = original.get(row.slug)!
    if (row.decision === 'hold') {
      assert.equal(place.coordinate_status, 'unverified', row.slug)
      assert.match(notes[row.slug].zh, /\p{Script=Han}/u)
      assert.match(notes[row.slug].en, /[a-z]/)
      for (const link of notes[row.slug].places ?? []) {
        const target = original.get(link.slug)!
        assert.equal(target.name_zh, link.zh)
        assert.equal(target.city_zh, place.city_zh)
        assert.equal(target.coordinate_status, undefined)
        assert.ok(!target.grade && !target.duplicate_of && link.en)
      }
      assert.deepEqual([place.latitude, place.longitude], row.previous)
      continue
    }
    assert.equal(place.coordinate_status, undefined, row.slug)
    assert.deepEqual([place.latitude, place.longitude], row.position, row.slug)
    assert.equal(place.coordinate_source_url, row.url)
    assert.equal(place.duplicate_of, row.target)
    if (!row.city) continue
    restored.add(row.slug)
    assert.equal(place.city_zh, row.city)
    assert.match(bySlug.get(row.slug)!, row.round === 2 ? /-restored-2\.json$/ : /-restored\.json$/)
    if (row.round === 2) {
      assert.equal(place.coordinate_review_url, row.identity)
      const former = unpackPlaces(JSON.parse(assets.get('local/v2/taiwan-0-remaining-2.json')!.source))
      const found = former.find(item => item.slug === row.slug)!
      assert.deepEqual([found.latitude, found.longitude], row.position)
      assert.equal(found.city_zh, '')
    }
    const old = prior.find(item => item.slug === row.slug)!
    assert.deepEqual([old.latitude, old.longitude], row.position)
    assert.equal(old.city_zh, '')
  }
  assert.equal(restored.size, 15)
  for (const row of assignments.conflicts) {
    if (restored.has(row.slug)) continue
    const place = original.get(row.slug)!
    assert.equal(place.city_zh, '', row.slug)
    assert.equal(place.coordinate_status, row.coordinate_status, row.slug)
  }
  assert.equal(original.get('overture-b493c9a3-e6ea-4196-a228-a6852468c252')?.city_zh, '台东县')
  assert.equal(original.get('geonames-1915714')?.city_zh, '')
  assert.equal(original.get('osm-w203122000')?.city_zh, '高雄市')
  assert.equal(original.get('wd-q716206')?.city_zh, '南投县')
  const changes = JSON.parse(await readFile(new URL('../../scripts/data/coverage-review-2026-12.json', import.meta.url), 'utf8'))
  for (const row of changes.ratings) {
    const place = original.get(row.slug)!
    assert.equal(place.grade, row.grade)
    if (row.decision === 'matched') {
      assert.equal(place.grade_snapshot, row.snapshot)
      assert.equal(place.grade_source_url, row.source_url)
      assert.equal(place.grade_official_name, row.name_zh)
    } else assert.equal(place.grade_snapshot, metadata.snapshot)
    if (row.pointSlug) {
      assert.ok(original.has(row.pointSlug))
      assert.ok(!original.get(row.pointSlug)?.grade)
    }
  }
  for (const row of changes.translations) {
    const place = original.get(row.slug)!
    const language = row.sourceLanguage === 'zh' ? 'en' : 'zh'
    assert.equal(language === 'zh' ? place.description_zh : place.description_en, row.text)
    const credit = place.description_sources?.[language]
    assert.equal(credit?.url, row.url)
    assert.equal(credit?.license, 'CC BY-SA 4.0')
    assert.equal(credit?.translation_by, 'Seekscape')
  }
  for (const row of [...changes.aliases, ...changes.themeAliases]) {
    for (const alias of row.aliases ?? [row.alias]) {
      const name = normalizeSearch(alias)
      const shard = JSON.parse(assets.get('local/v2/names-' + lookupShard(name) + '.json')!.source)
      assert.ok(shard[name].some((card: SearchCard) => card[0] === row.slug), alias)
    }
  }
  const legacyCity = legacy.regions.jiangsu.find((item: {city: string}) => item.city === '苏州市')
  const legacyRows = unpackPlaces(JSON.parse(assets.get(legacyCity.file)!.source))
  assert.equal(legacyRows.length, legacyCity.count)
  const legacyNames = JSON.parse(assets.get('local/v1/names-' + lookupShard('苏州博物馆',128) + '.json')!.source)
  assert.equal(legacyNames['苏州博物馆'].find((row:string[]) => row[0] === 'wd-q998042').length,6)
  const [suzhou] = matchingCities(directory, '苏州博物馆')
  assert.equal(suzhou.city, '苏州市')
  assert.equal(suzhou.count, all.filter(p => p.city_zh === suzhou.city && p.province_zh === '江苏省').length)
  assert.equal(matchingCities(directory, '布达拉宫').length, 0)
  assert.deepEqual(matchingCities(directory, 'hangzhouxihu').map(c => c.city), ['杭州市'])
  const lakes = JSON.parse(assets.get('local/v2/names-' + lookupShard('西湖') + '.json')!.source)['西湖'] as SearchCard[]
  for (const [slug, district] of [['osm-r2308774', '西湖区'], ['osm-w765145034', '建德市']]) {
    const card = lakes.find(row => row[0] === slug)!
    const lake = previewFromCard(card)
    assert.equal(locationWithDistrict(lake, 'zh'), '浙江 · 杭州市 · ' + district)
    assert.equal(locationWithDistrict(lake, 'en'), 'Zhejiang · Hangzhou')
    assert.equal(locationWithDistrict(previewFromCard(card.slice(0, 19) as SearchCard), 'zh'), '浙江 · 杭州市')
  }
  for (const [term, slug, location] of [
    ['台北探索馆', 'osm-n5162506699', 'Taiwan · Taipei · Xinyi District'],
    ['灵泉禅寺', 'osm-w337176567', 'Taiwan · Keelung · Xinyi'],
  ]) {
    const matches = JSON.parse(assets.get('local/v2/names-' + lookupShard(term) + '.json')!.source)[term] as SearchCard[]
    const card = matches.find(row => row[0] === slug)!
    assert.equal(locationWithDistrict(previewFromCard(card), 'en'), location)
    assert.equal(previewFromCard(card.slice(0, 21) as SearchCard).district_en, undefined)
  }
  assert.deepEqual(matchingCities(directory, "Xi'an").map(c => c.city), ['西安市'])
  assert.deepEqual(matchingCities(directory, 'xianyang').map(c => c.city), ['咸阳市'])
  assert.deepEqual(matchingCities(directory, 'Suzhou Museum').map(c => c.city).sort(), ['宿州市', '苏州市'].sort())
  for (const id of ['jinji-lake', 'potala-palace', 'west-lake', 'wd-q243', 'wd-q79961', 'wd-q44440', 'osm-r17918221', 'osm-n10542338836']) {
    const place = original.get(id)!
    const term = normalizeSearch(place.name_zh)
    const cards = JSON.parse(assets.get('local/v2/names-'+lookupShard(term)+'.json')!.source)[term] as SearchCard[]
    const quick = previewFromCard(cards.find(card => card[0] === id)!)
    assert.deepEqual([getCategories(quick), getScope(quick), placeRank(quick), quick.grade, quick.coordinate_status],
      [getCategories(place), getScope(place), placeRank(place), place.grade, place.coordinate_status])
    const tiles = nearbyTiles(directory.spatial, place).map(path => JSON.parse(assets.get(path)!.source))
    const files = nearbyFileNames(tiles, place)
    const expected = new Set([bySlug.get(id), ...nearbyPlaces(place, all, Infinity).map(p => bySlug.get(p.slug))])
    assert.deepEqual(files, expected)
    if (id === 'osm-n10542338836') {
      assert.ok([...files].some(file => file.includes('jiangsu')))
      assert.ok([...files].some(file => file.includes('zhejiang')))
    }
    assert.ok(nearbyPlaces(place, all, Infinity).every(row => files.has(bySlug.get(row.slug)!)))
  }
})
