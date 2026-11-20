import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { gunzipSync } from 'node:zlib'
import { recorder } from './lib/provenance.mjs'
import { getRegion } from '../src/lib/regions.ts'

const read = name => recorder.json('public/data/'+name+'.json')
const [base,extra,enrichments,atlas] = await Promise.all([read('scenic-areas'),read('open-places'),read('enrichments'),recorder.json('scripts/data/theme-guide.json')])
const osm = JSON.parse(gunzipSync(await readFile('public/data/osm-places.json.gz')))
const seen = new Set(), shared = new Set(), groups = new Map()
for (const place of [...base.map(p=>({...p,...enrichments[p.slug]})), ...extra, ...osm]) {
  const id=place.wikidata_id
  if (!/^Q\d+$/.test(id)) continue
  if (seen.has(id)) shared.add(id)
  seen.add(id)
  const key=getRegion(place.province_zh).id
  if (!groups.has(key)) groups.set(key,[])
  groups.get(key).push(place)
}
// Select by region so that areas with the most OSM edits do not dominate the batch.
const selected = []
const extended = []
const priority = p => atlas.places[p.slug] ? 0 : p.grade ? 1 : p.categories?.includes('museum') ? 2 : p.scope==='site' ? 3 : 4
for (const group of groups.values()) {
  group.sort((a,b)=>priority(a)-priority(b)||a.slug.localeCompare(b.slug,'en'))
  const unique = group.filter(p=>!shared.has(p.wikidata_id))
  selected.push(...unique.slice(0,45))
  extended.push(...unique.slice(45,90))
}
const cohorts = [selected, extended].map(group=>group.map(p=>p.wikidata_id).sort())
const ids = new Set(cohorts.flat())
const entities = {}
// Reuse locally validated entity responses if they already contain all requested fields.
for (const file of await recorder.files(['.cache/data/entities-*.json','.cache/data/theme-landmarks-v2.json'])) {
  const data = await recorder.json(file.path)
  for (const [id,e] of Object.entries(data.entities ?? {})) {
    if (ids.has(id) && e.labels && e.descriptions && e.sitelinks && e.lastrevid) entities[id]=e
  }
}
// Keep the two cohorts in separate requests to reuse the first round's snapshots.
const batches = cohorts.flatMap(cohort => {
  const needed = cohort.filter(id => !entities[id])
  return Array.from({length: Math.ceil(needed.length/40)}, (_,i)=>needed.slice(i*40,(i+1)*40))
})
for (const batch of batches) {
  const url='https://www.wikidata.org/w/api.php?'+new URLSearchParams({action:'wbgetentities',format:'json',ids:batch.join('|'),props:'info|labels|descriptions|sitelinks',languages:'zh-hans|zh|zh-hant|en',sitefilter:'zhwiki|enwiki'})
  const key=createHash('sha256').update(url).digest('hex').slice(0,16)
  const {bytes,cacheHit} = await recorder.acquire({url,path:'.cache/data/wd-coverage-'+key+'.json',sourceId:'wikidata',sourceVersion:'Wikidata entity revisions in response',refresh:process.argv.includes('--refresh'), headers:{'User-Agent':'Seekscape/1.0 (travel directory; Wikidata entity enrichment)'},validate:raw=>{
    const d=JSON.parse(raw)
    if (!d.entities || !batch.every(id=>Object.hasOwn(d.entities,id))) throw Error('Incomplete Wikidata response')
  }})
  Object.assign(entities,JSON.parse(bytes).entities)
  if(!cacheHit) await new Promise(resolve=>setTimeout(resolve,6000))
}
const rows=[...selected,...extended].map(p=>({slug:p.slug,entity:entities[p.wikidata_id]}))
await recorder.atomic('.cache/additional/selected-place-profiles.json',JSON.stringify(rows))
console.log('Selected',rows.length,'unique Wikidata identities across',groups.size,'regions')
