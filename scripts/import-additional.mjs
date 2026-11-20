import { enrichCoverage } from './lib/coverage-enrichment.mjs'
import { mkdir, readFile, writeFile, rename } from 'node:fs/promises'
import { gunzipSync, gzipSync } from 'node:zlib'
import * as OpenCC from 'opencc-js'
import { pinyin } from 'pinyin-pro'
import { REGIONS, getRegion } from '../src/lib/regions.ts'
import { getCategories, shortProvince } from '../src/lib/scenic.ts'
import { normalizeName, ratingNameVariants, selectRatingMatch, gradePatch, geographicDistance } from './lib/rating-match.mjs'
import { classifyOverturePlace, cleanChinesePlaceName, matchAdditionalPlace, overtureAdmissionReason } from './lib/additional-match.mjs'

const root = new URL('../', import.meta.url)
const dest = new URL('public/data/', root)
const cache = new URL('.cache/additional/', root)
await mkdir(cache, { recursive: true })
const read = async (name, dir=dest) => JSON.parse(await readFile(new URL(name,dir),'utf8'))
const simplify = OpenCC.Converter({from:'tw',to:'cn'})
const transliterate = name => pinyin(name,{toneType:'none',nonZh:'consecutive'})
const base = await read('scenic-areas.json')
const extra = await read('open-places.json')
const enrichments = await read('enrichments.json')
const osm = JSON.parse(gunzipSync(await readFile(new URL('osm-places.json.gz',dest))))
const metadata = await read('metadata.json')
const known = [...base,...extra].map(p=>({...p,...enrichments[p.slug],grade_snapshot:p.grade ? metadata.snapshot : undefined})).concat(osm)
const byName = new Map()
function indexPlace(p) {
  const identityNames=[p.name_zh,...p.aliases||[]].filter(name=>/[\p{Script=Han}]/u.test(name)).flatMap(name=>ratingNameVariants(name,p))
  for (const name of [p.name_zh,p.name_en,p.pinyin,...p.aliases||[],...identityNames]) {
    const k = `${p.province_zh}:${normalizeName(name)}`
    const rows = byName.get(k) || []
    if (!rows.includes(p)) rows.push(p)
    byName.set(k,rows)
  }
}
known.forEach(indexPlace)
const administrativeNames=new Set(['中国','中华人民共和国','中华民国',...REGIONS.flatMap(region=>[region.name_zh,shortProvince(region.name_zh)]),...known.flatMap(place=>[place.city_zh,place.city_zh?.replace(/市$/,''),place.district_zh])].filter(Boolean).map(normalizeName))
const provinceCities=new Map(REGIONS.map(region=>[region.name_zh,new Set(known.filter(place=>place.province_zh===region.name_zh&&place.city_zh).map(place=>normalizeName(place.city_zh).replace(/市$/,'')))]))
const supplemental = [], duplicates = [], rejected = [], voyagePlaces = [], voyagePatches = {}
const byWiki=new Map(known.filter(p=>p.wikidata_id).map(p=>[p.wikidata_id,p]))
const reviewedExclusions=new Map((await read('place-exclusions.json',new URL('scripts/data/',root))).map(record=>[record.slug,record]))
const subtype = {
  MT:['mountain','mountain'],MTS:['mountain','range'],PK:['mountain','peak'],HLL:['mountain','hill'],RDGE:['mountain','ridge'],PASS:['mountain','saddle'],VAL:['mountain','valley'],CAVE:['mountain','cave'],VLC:['mountain','volcano'],
  LK:['water','lake'],LKS:['water','lake'],SPNG:['water','spring'],WLL:['water','waterfall'],BCH:['water','beach'],PRK:['park','park'],RESN:['park','nature_reserve'],GDN:['park','garden'],MUS:['museum','museum'],TMPL:['religious','religious'],MNMT:['culture','heritage'],HSTS:['culture','heritage'],RUIN:['culture','heritage'],
  mountain:['mountain','mountain'],lake:['water','lake'],waterfall:['water','waterfall'],beach:['water','beach'],cave:['mountain','cave'],park:['park','park'],garden:['park','garden'],national_park:['park','nature_reserve'],nature_reserve:['park','nature_reserve'],museum:['museum','museum'],art_gallery:['museum','gallery'],historic_site:['culture','heritage'],monument:['culture','heritage'],landmark:['culture','landmark'],tourist_attraction:['attraction','attraction'],scenic_lookout:['viewpoint','viewpoint'],temple:['religious','religious'],buddhist_temple:['religious','religious'],taoist_temple:['religious','religious'],religious_site:['religious','religious'],amusement_park:['park','theme_park'],zoo:['park','zoo'],aquarium:['park','aquarium'],recreational_trail_or_path:['hiking','trail'],
}
const named = name => /[\p{Script=Han}]/u.test(name) && name.length>=2 && name.length<=70 && !/^(?:公园|公園|山|山峰|寺庙|寺廟|景区|景區|博物馆|博物館|观景台|觀景台)$/.test(name) && !/\(.*(?:i Kina|berg|sjö)|(?:https?:|www\.)|^\d{4}年.*(?:落石|塌方|滑坡)/i.test(name)
for (const r of await read('wikivoyage-listings.json',cache)) {
  const name=simplify(r.name_zh).trim()
  if(!named(name))continue
  const py=transliterate(name)
  const sourceEnglish=r.name_en&&/[a-z]/i.test(r.name_en)?r.name_en:undefined
  const guide={url:`https://${r.language}.wikivoyage.org/wiki/${encodeURIComponent(r.article.replaceAll(' ','_'))}`,language:r.language,provider:'Wikivoyage',kind:'travelGuide'}
  const p={slug:`wikivoyage-${r.id}`,name_zh:name,name_en:sourceEnglish||py.replace(/\b[a-z]/g,c=>c.toUpperCase()),pinyin:py,name_en_source:sourceEnglish?'source':'transliteration',province_zh:r.province_zh,province_en:r.province_en,city_zh:simplify(r.city_zh),city_en:r.city_en,district_zh:simplify(r.district_zh),latitude:r.latitude,longitude:r.longitude,grade:null,coordinate_source:'wikivoyage',source_id:'wikivoyage',source_url:guide.url,profile_url:'',guide_url:'',scope:'spot',guide_links:{[r.language]:guide},source_snapshot:r.snapshot?.slice(0,10),source_revision:r.revision}
  p.categories=getCategories(p);p.scope=p.categories.includes('park')||/景区|风景区/.test(name)?'site':p.categories.includes('hiking')?'trail':'spot'
  if(r.wikidata_id)p.wikidata_id=r.wikidata_id
  const identity=r.wikidata_id&&byWiki.get(r.wikidata_id)
  if(identity&&(identity.province_zh!==p.province_zh||geographicDistance(identity,p)>2)) {rejected.push({source:'wikivoyage',id:r.id,reason:'wikidata-coordinate-conflict'});continue}
  const neighbors=[...new Set(ratingNameVariants(name,p).flatMap(n=>(byName.get(p.province_zh+':'+n)||[]).filter(q=>ratingNameVariants(q.name_zh,q).includes(n))))]
  const match=identity||neighbors.find(q=>q.scope!=='trail'&&q.city_zh===p.city_zh&&geographicDistance(q,p)<(p.scope==='site'&&q.grade==='5A'?5:.5))
  if(match) {
    voyagePatches[match.slug] ??= {}
    voyagePatches[match.slug].guide_links={...voyagePatches[match.slug].guide_links,[r.language]:guide}
    if(sourceEnglish&&match.name_en_source!=='source')Object.assign(voyagePatches[match.slug],{name_en:sourceEnglish,name_en_source:'source'})
    duplicates.push({source:'wikivoyage',id:r.id,into:match.slug,reason:'same-name-and-coordinate'})
  } else {voyagePlaces.push(p);indexPlace(p);if(p.wikidata_id)byWiki.set(p.wikidata_id,p)}
}
for (const entry of await read('assigned-additional.json',cache)) {
  const r=entry.raw
  const names=entry.source==='geonames'?[r.name,...r.aliases]:[r.names?.common?.['zh-Hans'],r.names?.common?.zh,r.names?.common?.['zh-Hant'],r.names?.primary,...(r.names?.rules||[]).filter(v=>/^zh/.test(v.language||'')).map(v=>v.value)].filter(Boolean)
  const zh=names.find(named)
  let kind=subtype[entry.source==='geonames'?r.feature:r.basic_category]
  if (!zh || !kind) { rejected.push({source:entry.source,id:r.id,reason:!zh?'no-usable-chinese-name':'unsupported-category'}); continue }
  const name=cleanChinesePlaceName(simplify(zh))
  const inferred=getCategories({name_zh:name})[0]
  if(['culture','attraction'].includes(kind[0]) && inferred==='museum')kind=['museum','museum']
  else if(entry.source==='overture' && ['culture','attraction'].includes(kind[0]) && inferred==='religious')kind=['religious','religious']
  if(entry.source==='overture')kind=classifyOverturePlace(kind,name)
  if(entry.source==='overture' && /(?:酒店|宾馆|餐厅|餐馆|饭店|咖啡店|酒吧|面馆|烧烤|私房菜|小学|中学|学校|医院|有限公司|房地产|旅行社|停车场|地铁站)$/.test(name) && !/景区|景點|景点|博物|陈列|纪念|展览|公园/.test(name)) {rejected.push({source:'overture',id:r.id,reason:'non-travel-business-or-facility'});continue}
  const py=transliterate(name)
  const english=entry.source==='geonames'?(r.ascii||r.name):r.names?.common?.en
  const p={slug:`${entry.source}-${r.id}`,name_zh:name,name_en:english && !/[\p{Script=Han}]/u.test(english)?english:py.replace(/\b[a-z]/g,c=>c.toUpperCase()),pinyin:py,name_en_source:entry.source==='overture'&&english&&!/[\p{Script=Han}]/u.test(english)?'source':'transliteration',province_zh:entry.province_zh,province_en:entry.province_en,city_zh:simplify(entry.city_zh),city_en:entry.city_en,district_zh:simplify(entry.district_zh),latitude:Number(r.latitude.toFixed(7)),longitude:Number(r.longitude.toFixed(7)),grade:null,categories:[kind[0]],subtype:kind[1],scope:kind[0]==='hiking'?'trail':kind[0]==='park'||/景区|风景区|旅游区|古镇|古城/.test(name)?'site':'spot',coordinate_source:entry.source,source_id:entry.source,profile_url:'',guide_url:'',aliases:[...new Set(names.filter(n=>n!==name&&n!==english))],source_snapshot:entry.source==='overture'?'2026-09-23.1':r.modified}
  if(entry.source==='overture') {
    const exclusion=reviewedExclusions.get(p.slug)
    if(exclusion) {rejected.push({source:'overture',id:r.id,...exclusion});continue}
    const reason=overtureAdmissionReason(p,administrativeNames,provinceCities.get(p.province_zh)||new Set())
    if(reason) {rejected.push({source:'overture',id:r.id,name:name,reason});continue}
  }
  if(entry.source==='geonames') {p.geonames_id=r.id;p.source_url=`https://www.geonames.org/${r.id}/`;const e=Number(r.elevation);if(r.elevation&&Number.isFinite(e)&&e>=-500&&e<9000)p.elevation_m=e}
  else {p.overture_id=r.id;p.source_url='https://docs.overturemaps.org/guides/places/';p.upstream_sources=r.sources;p.source_confidence=r.confidence;p.source_category=r.basic_category;}
  const neighbors=[...new Set([name,py,p.name_en,...p.aliases,...ratingNameVariants(name,p)].flatMap(n=>byName.get(`${p.province_zh}:${normalizeName(n)}`)||[]))]
  const match=matchAdditionalPlace(p,neighbors,entry.source)
  if(match.place) {duplicates.push({source:entry.source,id:r.id,into:match.place.slug,reason:match.reason});continue}
  if(match.rejected) {rejected.push({source:entry.source,id:r.id,reason:match.reason,candidate:match.rejected.slug});continue}
  // Overture supplies a point for a trail identity, not segment geometry.
  supplemental.push(p);indexPlace(p)
}

// Named village geometry only enters the site if it matches an official entity.
const ratedCandidates=[]
for(const r of await read('rated-osm-candidates.json',cache)) {
  const slug=`osm-${r.id[0]}${r.id.split('/')[1]}`
  if(known.some(p=>p.slug===slug))continue
  const name=simplify(r.tags['name:zh-Hans']||r.tags['name:zh']||r.tags.name||'').trim()
  if(!named(name))continue
  const py=transliterate(name)
  const p={slug,name_zh:name,name_en:r.tags['name:en']||py.replace(/\b[a-z]/g,c=>c.toUpperCase()),pinyin:py,name_en_source:r.tags['name:en']?'source':'transliteration',province_zh:r.province_zh,province_en:r.province_en,city_zh:simplify(r.city_zh),city_en:r.city_en,district_zh:simplify(r.district_zh),latitude:r.latitude,longitude:r.longitude,grade:null,coordinate_source:'openstreetmap',source_id:'openstreetmap-rated',source_url:`https://www.openstreetmap.org/${r.id}`,osm_id:r.id,profile_url:'',guide_url:'',scope:'site',aliases:(r.tags.alt_name||'').split(';').filter(Boolean),categories:[],subtype:r.tags.place?'village':'scenic_area'}
  p.categories=getCategories(p)
  ratedCandidates.push(p)
}
const nationalAdditions = await enrichCoverage([...known,...voyagePlaces,...supplemental], voyagePatches, simplify, transliterate)
voyagePlaces.push(...nationalAdditions)
const all=[...known,...voyagePlaces,...supplemental,...ratedCandidates]
const matchingIndex=new Map()
const certifiedPlaces=known.filter(p=>p.grade && p.profile_url)
for(const p of all) {
  for(const n of [p.name_zh,...p.aliases||[]])for(const key of ratingNameVariants(n,p)) {
    const full=`${p.province_zh}:${key}`;const arr=matchingIndex.get(full)||[];if(!arr.includes(p))arr.push(p);matchingIndex.set(full,arr)
  }
}
const official=[...await read('official-ratings.json',new URL('scripts/data/',root)), ...await read('tibet-a-list.json',cache), ...await read('shijiazhuang-a-list.json',cache)]
const patches={},catalog=[],ratingDuplicates=[]
const currentTargets=new Map(),canonicalDuplicates=new Map()
for (const r of official) {
  const keys=ratingNameVariants(r.name_zh,r)
  const contextual=certifiedPlaces.filter(p=>p.province_zh===r.province_zh && ratingNameVariants(p.name_zh,r).some(n=>keys.includes(n)))
  const candidates=[...new Set([...contextual,...keys.flatMap(n=>matchingIndex.get(`${r.province_zh}:${n}`)||[])])]
  // Municipal lists use short names. Withhold a grade based only on an alias.
  const eligible = r.source_scope === 'city'
    ? candidates.filter(p=>ratingNameVariants(p.name_zh,r).some(key=>keys.includes(key)))
    : candidates
  const match=selectRatingMatch(r,eligible)
  if (!match.place && !eligible.length && candidates.length) {
    match.reason = 'only-alias-matched-municipal-short-name'
    match.candidates = candidates.map(p=>p.slug)
  }
  if(!match.place) {catalog.push({...r,status:'unresolved',reason:match.reason,candidates:match.candidates});continue}
  const p=match.place
  const previous=currentTargets.get(p.slug)
  if(previous && previous.name_zh!==r.name_zh) {
    catalog.push({...r,status:'unresolved',reason:'multiple-official-entities-for-one-place',candidates:[p.slug]});continue
  }
  currentTargets.set(p.slug,r)
  const patch=gradePatch(p,r,p.source_id==='lore-routes'||p.profile_url?metadata.snapshot:undefined)
  if(patch)patches[p.slug]=patch
  catalog.push({...r,status:patch?'matched':'matched-newer-rating-preserved',slug:p.slug,latitude:p.latitude,longitude:p.longitude,coordinate_source:p.coordinate_source,match:match.reason})
  if(!r.source_scope && r.province_zh!=='西藏自治区' && p.grade && p.profile_url && match.reason==='certified-entity-with-nearby-source-points') {
    for(const slug of match.candidates) {
      const other=supplemental.find(place=>place.slug===slug)
      if(other && !getCategories(other).some(category=>['mountain','water','hiking'].includes(category)))canonicalDuplicates.set(slug,p.slug)
    }
  }
  if(match.candidates.length>1)ratingDuplicates.push({name:r.name_zh,canonical:p.slug,candidates:match.candidates})
}
const ratedOsm=ratedCandidates.filter(p=>patches[p.slug])
for(const p of supplemental.filter(place=>canonicalDuplicates.has(place.slug)))duplicates.push({source:p.source_id,id:p.overture_id||p.geonames_id,into:canonicalDuplicates.get(p.slug),reason:'official-entity-canonical-existing-record'})
const unmatchedSupplemental=supplemental.filter(p=>!canonicalDuplicates.has(p.slug)&&!ratedCandidates.some(q=>patches[q.slug]&&normalizeName(q.name_zh)===normalizeName(p.name_zh)&&geographicDistance(q,p)<.4))
const matchedRows=catalog.filter(r=>r.status!=='unresolved')
const listSources = new Map(official.map(row => [row.source_url, row]))
const snapshotGroups = [...listSources].map(([url,row]) => ({
  province: row.province_zh, ...(row.source_scope==='city' ? {city:row.city_zh} : {}), date:row.snapshot,
  total:official.filter(r=>r.source_url===url).length, matched:matchedRows.filter(r=>r.source_url===url).length,
}))
async function atomic(name,bytes) {const temp=new URL(`${name}.tmp`,dest);await writeFile(temp,bytes);await rename(temp,new URL(name,dest))}
async function save(name,value) {const b=Buffer.from(JSON.stringify(value));const zipped=gzipSync(b,{level:9});await atomic(name,b);await atomic(`${name}.gz`,zipped);return {bytes:b.length,gzipBytes:zipped.length}}
const datasetSizes={}
for(const [name,value] of [['additional-places.json',unmatchedSupplemental],['rated-osm-places.json',ratedOsm],['wikivoyage-places.json',voyagePlaces],['additional-enrichments.json',voyagePatches],['grade-enrichments.json',patches],['ratings-catalog.json',catalog]])datasetSizes[name]=await save(name,value)
const places=[...known,...voyagePlaces,...unmatchedSupplemental,...ratedOsm]
metadata.retrievedAt=new Date().toISOString()
metadata.expansionCount=unmatchedSupplemental.length+voyagePlaces.length
metadata.ratedOsmCount=ratedOsm.length
metadata.ratingMatchCount=matchedRows.length
metadata.ratingCatalogCount=catalog.length
metadata.ratingSnapshots=snapshotGroups
metadata.totalCount=places.length
metadata.regionCounts=Object.fromEntries(REGIONS.map(r=>[r.id,places.filter(p=>getRegion(p.province_zh)?.id===r.id).length]))
metadata.gradeCounts=Object.fromEntries(['5A','4A','3A','2A','1A'].map(g=>[g,places.filter(p=>(patches[p.slug]?.grade||p.grade)===g).length]))
metadata.sources=metadata.sources.filter(s=>!['overture','geonames','wikivoyage','openstreetmap-rated'].includes(s.id)&&!s.id.startsWith('official-a-'))
metadata.sources.push({id:'overture',name:'Overture Maps Places',url:'https://docs.overturemaps.org/guides/places/',license:'CDLA-Permissive-2.0 / Apache-2.0 / CC0 by source',count:unmatchedSupplemental.filter(p=>p.source_id==='overture').length,snapshot:'2026-09-23.1'}, {id:'geonames',name:'GeoNames',url:'https://www.geonames.org/',license:'CC BY 4.0',count:unmatchedSupplemental.filter(p=>p.source_id==='geonames').length}, {id:'openstreetmap-rated',name:'村镇景区坐标 · OpenStreetMap',name_en:'Village scenic coordinates · OpenStreetMap',url:'https://www.openstreetmap.org/copyright',license:'ODbL 1.0',count:ratedOsm.length})
metadata.sources.push({id:'wikivoyage',name:'Wikivoyage / 维基导游',url:'https://www.wikivoyage.org/',license:'CC BY-SA 4.0',count:voyagePlaces.length})
for(const [i,[url,row]] of [...listSources].entries()) {
  const snapshot = snapshotGroups[i]
  const region = getRegion(snapshot.province)
  const municipal = row.source_scope === 'city'
  metadata.sources.push({id:row.source_id ?? `official-a-${region.id}`,
    name:`${municipal ? row.city_zh : region.name_zh}文旅部门 · A 级名录`,
    name_en:municipal ? 'Shijiazhuang municipal tourism authority · A scenic list' : `${region.name_en} tourism authority · A scenic list`,
    url,license:'Public factual designations; source rights retained',count:snapshot.total,matchedCount:snapshot.matched,role:'ratings',snapshot:snapshot.date})
}
await atomic('metadata.json',JSON.stringify(metadata,null,2))
const report={retrievedAt:metadata.retrievedAt,officialRecords:official.length,matchedRatings:matchedRows.length,ratingPatches:Object.keys(patches).length,unresolvedRatings:catalog.length-matchedRows.length,ratingSnapshots:snapshotGroups,addedPlaces:unmatchedSupplemental.length+ratedOsm.length+voyagePlaces.length,addedBySource:Object.fromEntries(['geonames','overture','wikivoyage','openstreetmap-rated'].map(s=>[s,places.filter(p=>p.source_id===s).length])),guideEnrichmentCount:Object.values(voyagePatches).filter(p=>p.guide_links).length,totalPlaces:places.length,zhejiang:metadata.regionCounts.zhejiang,gradeCounts:metadata.gradeCounts,duplicateCount:duplicates.length,rejectedCount:rejected.length,rejectionReasons:Object.fromEntries([...new Set(rejected.map(r=>r.reason))].map(reason=>[reason,rejected.filter(r=>r.reason===reason).length])),matchingRules:['Exact normalized name or recorded alias','Province and city or district verification','No ratings on trail segments, peaks, pavilions or viewpoints','No older designation overwrites a newer rating','No invented coordinates for unresolved names'],rounds:[{round:1,status:'complete',work:'Public source extraction, polygon assignment and official A entity matching'}],pending:['Classification and matching sample review','Bilingual / mobile interface validation']}
const counts=values=>Object.fromEntries([...new Set(values)].sort().map(key=>[key,values.filter(value=>value===key).length]))
const zhejiangPlaces=places.filter(p=>getRegion(p.province_zh)?.id==='zhejiang')
Object.assign(report,{datasetSizes,datasetSizeNote:'Static UTF-8 JSON / gzip bytes, not runtime RAM usage',categories:counts(places.map(p=>getCategories(p)[0])),zhejiangCategories:counts(zhejiangPlaces.map(p=>getCategories(p)[0])),zhejiangCities:counts(zhejiangPlaces.map(p=>p.city_zh||'City not provided')),zhejiangAddedBySource:counts([...voyagePlaces,...unmatchedSupplemental,...ratedOsm].filter(p=>getRegion(p.province_zh)?.id==='zhejiang').map(p=>p.source_id)),administrativeAssignment:await read('assignment-audit.json',cache),wikivoyageExtraction:await read('wikivoyage-audit.json',cache)})
// Full quarantine details stay in the local cache; the public report includes
// counts and representative examples, while the rating ledger is complete.
report.administrativeAssignment.rejected=report.administrativeAssignment.rejected.slice(0,8)
report.wikivoyageExtraction.rejected=report.wikivoyageExtraction.rejected.slice(0,8)
await writeFile(new URL('expansion-audit.json',dest),JSON.stringify(report,null,2))
await writeFile(new URL('additional-deduplication.json',dest),JSON.stringify(duplicates))
await writeFile(new URL('additional-rejected.json',cache),JSON.stringify(rejected))
await writeFile(new URL('rating-ambiguities.json',cache),JSON.stringify(ratingDuplicates))
await writeFile(new URL('SOURCES-additional.txt',dest),`GeoNames names and WGS84 coordinates: CC BY 4.0, https://download.geonames.org/export/dump/readme.txt\nOverture Maps Places release 2026-09-23.1: CDLA-Permissive-2.0 / Apache-2.0 / CC0 by upstream source. Per-record upstream_sources retained. https://docs.overturemaps.org/guides/places/\nAdditional OSM named scenic/village geometry: © OpenStreetMap contributors, ODbL 1.0. https://www.openstreetmap.org/copyright . The derived database is provided separately in rated-osm-places.json.gz.\nOfficial A designations: Zhejiang (2024-12-31), Liaoning, Shandong and Fujian (2025-12-31), Tibet (2026-08, month precision) and the Shijiazhuang municipal directory (published 2026-01-19). Public factual name/grade/date records with citation; no open-license claim is made for original government attachments. Source rights retained. Full government texts and original attachments are not redistributed.\nAdministrative polygons: same OSM/Wikidata/geoBoundaries fallback as SOURCES-osm.txt; no official boundary claim.\nNo visitor scores, walking accessibility, current admission fees or rating inheritance inferred.\nWikivoyage listing names, coordinates and actual language-specific guide links: CC BY-SA 4.0. Newly added records retain article revision IDs. Article bodies, images, prices and opening hours are not bundled. https://en.wikivoyage.org/wiki/Wikivoyage:Copyleft\nSeekscape modifications: selected travel categories, simplified Chinese names, generated pinyin, rounded coordinates, verified polygon administration and deduplication. Original provider IDs and Overture upstream source records are retained.\nHong Kong country park route start/finish names: Agriculture, Fisheries and Conservation Department, HKSAR Government, via CSDI / https://data.gov.hk/en-data/dataset/hk-afcd-afcdlist-hikingtrailscp . Names converted to simplified Chinese. Official route links retained.
Wikipedia article leads: excerpts from the linked language edition and revision, by its Wikipedia contributors under CC BY-SA 4.0, https://creativecommons.org/licenses/by-sa/4.0/. Excerpts are shortened; Chinese is converted to simplified script. License applies to those passages.
The 2019 national heritage register: State Council, Guo Fa [2019] No. 22. Factual categories and periods; no scenic grade inferred.
Suzhou museums, parks and monuments: factual summaries and translations by Seekscape from the individual municipal sources linked in each record. No source articles are redistributed.
Additional descriptions and article links: Wikidata (CC0; entity revisions retained in the review ledger). Selected official Taiwan tourism descriptions: Tourism Administration, Government Data Open License 1.0, https://data.gov.tw/dataset/7777 and https://data.gov.tw/license. Chinese excerpts were shortened and converted to simplified script.
License texts accompany the shared data: LICENSE-CDLA-Permissive-2.0.txt, LICENSE-Apache-2.0.txt, LICENSE-CC-BY-4.0.txt and LICENSE-CC-BY-SA-4.0.txt.\nRetrieved: ${metadata.retrievedAt}\n`)
console.log(JSON.stringify(report,null,2))
