import assert from 'node:assert/strict'
import { recorder } from './lib/provenance.mjs'
import { getRegion } from '../src/lib/regions.ts'
import { assembleCatalog } from '../src/lib/datasets.ts'

const landmarks = [
  ['Q97352575', '阮公墩', '阮公墩', 'zhejiang', '杭州市', 'Hangzhou', 'water'],
  ['Q11174014', '鶴咀燈塔', '鹤咀灯塔', 'hong-kong', '', '', 'culture'],
  ['Q11122301', '橫瀾燈塔', '横澜灯塔', 'hong-kong', '', '', 'culture'],
  ['Q15936439', '燈籠洲燈塔', '灯笼洲灯塔', 'hong-kong', '', '', 'culture'],
]
const url = 'https://www.wikidata.org/w/api.php?' + new URLSearchParams({
  action: 'wbgetentities', format: 'json', sites: 'zhwiki', titles: landmarks.map(row => row[1]).join('|'),
  props: 'info|labels|sitelinks|claims', languages: 'en|zh|zh-hans',
})
function validate(bytes) {
  const { entities } = JSON.parse(bytes)
  for (const [id, title] of landmarks) {
    assert.equal(entities[id]?.sitelinks?.zhwiki?.title, title)
    assert.ok(Number.isInteger(entities[id].lastrevid), id)
  }
}
const { bytes, downloadedAt } = await recorder.acquire({ path: '.cache/data/theme-landmarks-v2.json', sourceId: 'wikidata', sourceVersion: 'Wikibase API response with entity revision IDs',
  url, refresh: process.argv.includes('--refresh'), validate, headers: { 'User-Agent': 'Seekscape travel map editorial research' } })
const { entities } = JSON.parse(bytes)
const read = name => recorder.json('public/data/' + name + '.json')
const [base, extra, metadata, enrichments, index, additional, ratedOsm, grades, voyage, voyagePatches] = await Promise.all(
  ['scenic-areas', 'open-places', 'metadata', 'enrichments', 'osm-index', 'additional-places', 'rated-osm-places', 'grade-enrichments', 'wikivoyage-places', 'additional-enrichments'].map(read))
const rows = new Map(extra.map(place => [place.slug, place]))
for (const [id, title, name, regionId, city, cityEn, category] of landmarks) {
  const entity = entities[id]
  const region = getRegion(regionId)
  const coordinate = entity.claims.P625.find(statement => statement.rank !== 'deprecated' && statement.mainsnak?.datavalue?.value?.globe?.endsWith('/Q2')).mainsnak.datavalue.value
  const { latitude, longitude } = coordinate
  assert(latitude >= region.bounds[0][1] && latitude <= region.bounds[1][1] && longitude >= region.bounds[0][0] && longitude <= region.bounds[1][0], id)
  const guideLinks = {}
  for (const language of ['zh', 'en']) {
    const article = entity.sitelinks[language + 'wiki']?.title
    if (article) guideLinks[language] = { url: 'https://' + language + '.wikipedia.org/wiki/' + encodeURIComponent(article.replaceAll(' ', '_')), language, provider: 'Wikipedia', kind: 'encyclopedia' }
  }
  const slug = 'wd-' + id.toLowerCase()
  rows.set(slug, { ...rows.get(slug), slug, name_zh: name, name_en: entity.labels.en.value, pinyin: '',
    province_zh: region.name_zh, province_en: region.name_en, city_zh: city, city_en: cityEn,
    grade: null, latitude, longitude, coordinate_source: 'wikidata', profile_url: '', guide_url: '',
    categories: [category], aliases: [...new Set([name, title])], guide_links: guideLinks,
    source_id: 'wikidata', source_url: 'https://www.wikidata.org/wiki/' + id, wikidata_id: id, importance: Object.keys(entity.sitelinks).length })
}
const places = [...rows.values()]
const catalog = assembleCatalog({base, extra: places, metadata, enrichments}, {index, additional, ratedOsm, grades, voyage, voyagePatches})
assert.equal(new Set(catalog.map(place => place.slug)).size, catalog.length)
metadata.additionalCount = places.length
metadata.sources.find(source => source.id === 'wikidata').count = places.filter(place => place.source_id === 'wikidata').length
metadata.totalCount = catalog.length
metadata.regionCounts = {}
for (const place of catalog) {
  const id = getRegion(place.province_zh).id
  metadata.regionCounts[id] = (metadata.regionCounts[id] ?? 0) + 1
}
const revisions = landmarks.map(([id]) => ({ id, revision: entities[id].lastrevid, modifiedAt: entities[id].modified }))
await recorder.atomic('.cache/data/theme-landmark-revisions.json', JSON.stringify({ url, downloadedAt, revisions }, null, 2))
await recorder.atomic('public/data/open-places.json', JSON.stringify(places))
await recorder.atomic('public/data/metadata.json', JSON.stringify(metadata, null, 2) + '\n')
console.log('Verified ' + landmarks.length + ' Wikidata landmarks in the catalog.')
