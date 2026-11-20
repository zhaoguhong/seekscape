import { matchTrailEndpoints } from './hk-trail-endpoints.mjs'
import { unzipSync, strFromU8 } from 'fflate'
import { geographicDistance, normalizeName } from './rating-match.mjs'
import { recorder } from './provenance.mjs'

const chronicles = ['苏州市地方志工作办公室','Suzhou Local Chronicles Office']
const government = ['苏州市政府','Suzhou Municipal Government']
const authorities = {
  scenic:chronicles, changmen:chronicles, pingmen:chronicles, panmen:government, metro:government,
  'jinji-en':government, 'zhouzhuang-en':government, 'tongli-en':government,
  wuzhong:['苏州市文旅局','Suzhou Municipal Bureau of Culture and Tourism'],
  lakes:['苏州市水务局','Suzhou Water Authority'], shishan:['苏州市委统战部','Suzhou United Front Work Department'],
  'national-heritage':['国务院','State Council'],
  heritage:['苏州市文旅局','Suzhou Municipal Bureau of Culture and Tourism'],
  museums:['苏州市政府','Suzhou Municipal Government'],
  gardens:['苏州市园林局','Suzhou Gardens and Landscaping Administration'],
}
const key = value => normalizeName(value).replaceAll('臺','台')
const local = name => recorder.json('.cache/additional/'+name+'.json')
const append = (map,k,p) => { if (!map.has(k)) map.set(k,[]); map.get(k).push(p) }
const guide = (language, article, project) => ({language,provider:project,kind:project==='Wikipedia'?'encyclopedia':'travelGuide',
  url:'https://'+language+'.'+project.toLowerCase()+'.org/wiki/'+encodeURIComponent(article.replaceAll(' ','_'))})

// Add information only after the legacy sources have established canonical IDs.
// New markers need a separately reviewed identity. Other unmatched listings stay in the ledger.
export async function enrichCoverage(places, patches, simplify, transliterate) {
  const reviewed = await recorder.json('scripts/data/reviewed-city-places.json')
  const ids = new Map(places.map(p=>[p.slug,p])), names = new Map(), wiki = new Map()
  const ledger = {cityGuides:[],profiles:[],taiwan:[]}, added=[]
  const index = p => {
    for(const n of new Set([p.name_zh,...p.aliases||[]].filter(n=>/\p{Script=Han}/u.test(n)).map(key))) append(names,p.province_zh+'|'+n,p)
    if(p.wikidata_id) append(wiki,p.wikidata_id,p)
  }
  places.forEach(index)
  const {patches:trailEndpoints,audit} = matchTrailEndpoints(places,(await local('hk-afcd-trails-query')).features,simplify)
  ledger.trailEndpoints = audit
  for (const [slug,endpoints] of Object.entries(trailEndpoints)) {
    const patch = patches[slug] ??= {}
    patch.trail_endpoints = endpoints
  }
  for (const [member,route] of Object.entries(await local('verified-trail-members'))) {
    if (!ids.has(member) || !ids.has(route)) throw Error('Unresolved trail member '+member)
    ;(patches[member] ??= {}).duplicate_of = route
  }
  ledger.suzhouGardens = []
  for (const [name,slug,canonical] of await recorder.json('scripts/data/suzhou-garden-duplicates.json')) {
    const place = ids.get(slug), target = ids.get(canonical)
    if (place?.name_zh !== name || target?.name_zh !== name || place.city_zh !== '苏州市' ||
        place.city_zh !== target.city_zh || geographicDistance(place,target) > 0.1) throw Error('Changed garden match: ' + slug)
    Object.assign(patches[slug] ??= {}, {duplicate_of:canonical, duplicate_kind:'garden'})
    ledger.suzhouGardens.push({slug,canonical,name,status:'same named garden within 100m'})
  }
  const station = 'overture-59ccbd95-5aee-41fe-858b-1a618c3d2e70'
  if (ids.get(station)?.name_zh !== '桐泾公园站') throw Error('Changed station identity')
  Object.assign(patches[station] ??= {}, {categories:['transport'], subtype:'station'})
  function setGuide(p, link) {
    if (p.guide_links?.[link.language] || patches[p.slug]?.guide_links?.[link.language]) return false
    const patch = patches[p.slug] ??= {}
    ;(patch.guide_links ??= {})[link.language]=link
    return true
  }
  function describe(p,lang,value,source) {
    if(!value || p['description_'+lang] || patches[p.slug]?.['description_'+lang]) return false
    const patch=patches[p.slug] ??= {}
    patch['description_'+lang]=value
    ;(patch.description_sources ??= {})[lang]=source
    return true
  }
  for(const {slug,entity:e} of await local('selected-place-profiles')) {
    const p=ids.get(slug), log={slug,id:e?.id,revision:e?.lastrevid}
    const sourceNames = new Set([p?.name_zh,p?.name_en,...p?.aliases||[]].filter(Boolean).map(key))
    const sameName=Object.values(e?.labels||{}).some(v=>sourceNames.has(key(v.value)))
    if(!p || !e?.lastrevid || p.wikidata_id!==e.id || !sameName || wiki.get(e.id)?.length!==1) {
      ledger.profiles.push({...log,status:'identity-or-name-not-confirmed'}); continue
    }
    const credit={provider:'Wikidata',url:'https://www.wikidata.org/wiki/Special:PermanentLink/'+e.lastrevid}
    const fields=[]
    const english = e.labels?.en?.value
    if (p.name_en_source === 'transliteration' && !patches[slug]?.name_en &&
        english && /[a-z]/i.test(english) && english !== p.name_en && !/^Q\d+$/.test(english)) {
      const patch = patches[slug] ??= {}
      patch.name_en = english
      patch.name_en_source = 'source'
      patch.aliases = [...new Set([...(p.aliases ?? []), p.name_en].filter(Boolean))]
      fields.push('name_en')
    }
    for(const lang of ['zh','en']) {
      const desc=(lang==='zh' ? e.descriptions?.['zh-hans']||e.descriptions?.zh||e.descriptions?.['zh-hant'] : e.descriptions?.en)?.value
      if(desc && !/disambiguation|消歧|维基媒体|維基媒體|Wikimedia/i.test(desc) && describe(p,lang,lang==='zh'?simplify(desc):desc,credit)) fields.push('description_'+lang)
      const title=e.sitelinks?.[lang+'wiki']?.title
      if(title && setGuide(p,guide(lang,title,'Wikipedia'))) fields.push('guide_'+lang)
    }
    ledger.profiles.push({...log,status:fields.length?'enriched':'no-new-fields',fields})
  }
  for(const r of await local('city-guide-listings')) {
    const name=simplify(r.name_zh)
    const candidates=names.get(r.province_zh+'|'+key(name))||[]
    const byId=r.wikidata_id ? wiki.get(r.wikidata_id)||[] : []
    const near=candidates.filter(p=>p.scope!=='trail' && (!r.wikidata_id || !p.wikidata_id || p.wikidata_id===r.wikidata_id) && geographicDistance(r,p)<=0.35)
    const identity=byId.length===1 && near.includes(byId[0]) ? byId[0] : undefined
    const p=identity || (!byId.length && near.length===1 ? near[0] : undefined)
    const log={name,language:r.language,page:r.pageid,revision:r.revision,region:r.region_id}
    const link=guide(r.language,r.article,'Wikivoyage')
    if(p) {
      const changed=setGuide(p,link)
      ledger.cityGuides.push({...log,slug:p.slug,status:changed?'guide-added':'already-covered'}); continue
    }
    const approved=reviewed.find(v=>v.name===name && v.language===r.language && v.page===r.pageid && v.region===r.region_id)
    if(!approved || candidates.length || byId.length || geographicDistance(r,approved)>0.2) {
      ledger.cityGuides.push({...log,status:'review',candidates:[...new Set([...candidates,...byId].map(p=>p.slug))]}); continue
    }
    const py=transliterate(name)
    const place={slug:approved.slug,name_zh:name,name_en:r.name_en||py,pinyin:py,name_en_source:r.name_en?'source':'transliteration',
      province_zh:r.province_zh,province_en:r.province_en,city_zh:simplify(r.city_zh),city_en:r.city_en,district_zh:simplify(r.district_zh),
      latitude:r.latitude,longitude:r.longitude,categories:['museum'],scope:'spot',grade:null,
      coordinate_source:'wikivoyage',source_id:'wikivoyage',source_url:link.url,profile_url:'',guide_url:'',
      guide_links:{[r.language]:link},source_snapshot:r.snapshot.slice(0,10),source_revision:r.revision}
    if(approved.aliases) place.aliases=approved.aliases
    if(r.wikidata_id) place.wikidata_id=r.wikidata_id
    if(ids.has(place.slug)) throw Error('Duplicate reviewed ID '+place.slug)
    ids.set(place.slug,place);index(place);added.push(place)
    ledger.cityGuides.push({...log,slug:place.slug,status:'added'})
  }
  // The official zip was acquired by the base importer. Verify/reuse that same response.
  const zip=await recorder.acquire({path:'.cache/data/taiwan-official.zip',url:'https://media.taiwan.net.tw/XMLReleaseAll_public/v2.0/Zh_tw/Attraction-json.zip',sourceId:'taiwan-tourism',
    validate:b=>{if(!unzipSync(b,{filter:f=>f.name==='AttractionList.json'})['AttractionList.json']) throw Error('Missing attraction list')}})
  const official=JSON.parse(strFromU8(unzipSync(zip.bytes,{filter:f=>f.name==='AttractionList.json'})['AttractionList.json']).replace(/^\uFEFF/,''))
  const pending=new Map()
  for(const r of official.Attractions) {
    const log={id:r.AttractionID,name:r.AttractionName}
    const candidates=(names.get('台湾省|'+key(r.AttractionName))||[]).filter(p=> geographicDistance(p,{latitude:r.PositionLat,longitude:r.PositionLon})<=0.25 && p.scope!=='trail' && (!p.source_record_id || p.source_record_id===r.AttractionID))
    if(candidates.length!==1){ledger.taiwan.push({...log,status:candidates.length?'ambiguous':'unmatched'});continue}
    append(pending,candidates[0],r)
  }
  for(const [p,rows] of pending) for(const r of rows) {
    const log={id:r.AttractionID,name:r.AttractionName,slug:p.slug}
    if(rows.length!==1){ledger.taiwan.push({...log,status:'multiple-official-records'});continue}
    const sentence=simplify(r.Description||'').replace(/<[^>]*>/g,'').trim().match(/^[^。！？\n]{12,150}。/)?.[0]
    const stable=sentence && !/开放|时间|门票|交通|营业|预约|免费|收费|限制|游客|游览|公车|电话|施工|目前|即将|今年|去年|现今|欢迎|您|体验|必游|推荐|https?:|\d{1,2}:\d{2}/.test(sentence)
    const changed=stable && describe(p,'zh',sentence,{provider:'交通部观光署',url:'https://data.gov.tw/dataset/7777',record:r.AttractionID,snapshot:official.UpdateTime})
    ledger.taiwan.push({...log,status:changed?'description-added':'no-new-stable-description'})
  }
  const suzhou = await local('suzhou-intros')
  const articles = await local('article-intros')
  const articleBySlug = new Map(articles.map(r => [r.slug+'|'+r.lang,r]))
  const translations = []
  ledger.translations = []
  for (const note of await recorder.json('scripts/data/reviewed-profile-translations.json')) {
    const sourceLang = note.lang === 'en' ? 'zh' : 'en'
    const original = articleBySlug.get(note.slug+'|'+sourceLang)
    const verified = original?.revision === note.revision
    ledger.translations.push({slug:note.slug,revision:note.revision,status:verified?'source-verified':'needs-recheck'})
    if (verified) translations.push({...original,...note,sourceLanguage:sourceLang})
  }
  const nationalHeritage = await local('national-heritage-intros')
  ledger.ordinaryProfiles = []
  // Prefer a site-specific municipal account, then native-language prose, then register facts.
  for (const row of [...suzhou.filter(r=>r.kind!=='heritage'), ...articles, ...suzhou.filter(r=>r.kind==='heritage'), ...nationalHeritage, ...translations]) {
    const p = ids.get(row.slug)
    if (!p || p.name_zh !== row.name) throw Error('Changed place identity for '+row.slug)
    const field = 'description_'+row.lang
    const previous = patches[row.slug]?.[field] || p[field]
    const previousSource = patches[row.slug]?.description_sources?.[row.lang] || p.description_sources?.[row.lang]
    const upgrade = previousSource?.provider === 'Wikidata' && row.text.length > previous.length
    const log = {slug:row.slug, language:row.lang, source:row.kind ?? 'wikipedia', revision:row.revision, record:row.record}
    if (previous && !upgrade) {
      ledger.ordinaryProfiles.push({...log,status:'existing-description-kept'})
      continue
    }
    const patch = patches[row.slug] ??= {}
    patch[field] = row.lang === 'zh' ? simplify(row.text) : row.text
    const authority = authorities[row.kind] ?? (row.kind?.endsWith('-en') ? authorities.museums : authorities.gardens)
    const credit = row.provider === 'Wikipedia'
      ? {provider:row.sourceLanguage ? (row.lang==='zh'?'维基百科编者（译写）':'Wikipedia contributors (adapted translation)') : row.lang==='zh'?'维基百科编者':'Wikipedia contributors',source_language:row.sourceLanguage,url:row.url,license:'CC BY-SA 4.0',revision:row.revision}
      : {provider:authority[row.lang==='zh'?0:1],url:row.url,source_language:row.sourceLanguage,record:row.record}
    ;(patch.description_sources ??= {})[row.lang]=credit
    ledger.ordinaryProfiles.push({...log,status:upgrade?'expanded-wikidata-label':'added'})
  }
  await recorder.atomic('.cache/additional/coverage-matches.json',JSON.stringify(ledger))
  return added
}
