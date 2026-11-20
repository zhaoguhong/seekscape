import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { gunzipSync } from 'node:zlib'
import { recorder } from './lib/provenance.mjs'
import { assembleCatalog } from '../src/lib/catalog-assembly.ts'
import { REGIONS, getRegion } from '../src/lib/regions.ts'
import { getCategories } from '../src/lib/scenic.ts'

const read = name => recorder.json('public/data/' + name + '.json')
const [base, extra, enrichments, metadata, index, additional, ratedOsm, grades, voyage, voyagePatches, atlas] =
  await Promise.all(['scenic-areas','open-places','enrichments','metadata','osm-index','additional-places','rated-osm-places','grade-enrichments','wikivoyage-places','additional-enrichments','theme-atlas'].map(read))
const places = assembleCatalog({base,extra,enrichments,metadata},{index,additional,ratedOsm,grades,voyage,voyagePatches})
const osm = new Map(JSON.parse(gunzipSync(await readFile('public/data/osm-places.json.gz'))).map(p => [p.slug,p]))
const blank = () => ({places:0, withCity:0, withChineseDescription:0, withEnglishDescription:0, withGuide:0, withGrade:0, themePlaces:0})
const overall = blank()
const regions = Object.fromEntries(REGIONS.map(r => [r.id, blank()]))
const categories = {}, scopes = {}, topics = {}, coincidences = new Map(), memberships = new Map()
const increment = (object,key) => {object[key]=(object[key]??0)+1}
assert.equal(new Set(places.map(p=>p.slug)).size,places.length)
assert.equal(places.length,metadata.totalCount)
for (const p of places) {
  const region = getRegion(p.province_zh).id
  assert(Number.isFinite(p.latitude) && Number.isFinite(p.longitude),p.slug)
  const detail = osm.get(p.slug)
  for (const stats of [regions[region],overall]) {
    stats.places++
    if (p.city_zh) stats.withCity++
    if (p.description_zh || detail?.description_zh) stats.withChineseDescription++
    if (p.description_en || detail?.description_en) stats.withEnglishDescription++
    if (p.guide_url || p.profile_url || Object.keys({...detail?.guide_links,...p.guide_links}).length) stats.withGuide++
    if (p.grade) stats.withGrade++
    if (atlas.places[p.slug]) stats.themePlaces++
  }
  increment(categories,getCategories(p)[0])
  increment(scopes,p.scope||'unspecified')
  const key = [region,p.name_zh.normalize('NFKC').trim(),p.latitude,p.longitude].join('|')
  if (!coincidences.has(key)) coincidences.set(key,[])
  coincidences.get(key).push(p.slug)
}
for (const t of atlas.themes) {
  for (const topic of t.topics) increment(topics,topic)
  const key=[...t.members].sort().join('|')
  if (!memberships.has(key)) memberships.set(key,[])
  memberships.get(key).push(t.id)
}
const report = {overall,regions,categories,scopes,themes:atlas.themes.length,topics,
  sameNameAndCoordinates:[...coincidences].filter(([,ids])=>ids.length>1),
  sameThemeMembers:[...memberships.values()].filter(ids=>ids.length>1)}
await recorder.atomic('.cache/additional/coverage-audit.json',JSON.stringify(report,null,2))
console.log(JSON.stringify({...overall,themes:report.themes,coincidentGroups:report.sameNameAndCoordinates.length,identicalMemberSets:report.sameThemeMembers.length}))
