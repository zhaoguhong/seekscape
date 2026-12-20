import { validatePlace } from './catalog-validation.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { gunzipSync } from 'node:zlib'
import { applyGradeEnrichments, decodeOsmIndex, seedPlaces } from './datasets.ts'
import { getRegion, REGIONS } from './regions.ts'
import { chooseGuide, getCategories, matchesGrade, placeRank, ratingSourceUrl, SCENIC_GRADES, type ScenicArea } from './scenic.ts'

const read = async (name: string) => JSON.parse((await readFile(new URL(`../../public/data/${name}`,import.meta.url))).toString())
const base: ScenicArea[] = await read('scenic-areas.json')
const added: ScenicArea[] = [...await read('additional-places.json'),...await read('wikivoyage-places.json'),...await read('rated-osm-places.json')]
const patches = await read('grade-enrichments.json')
const meta = await read('metadata.json')
const catalog = await read('ratings-catalog.json')
const all = applyGradeEnrichments([...seedPlaces({base,extra:await read('open-places.json'),enrichments:await read('enrichments.json'),metadata:meta}),...decodeOsmIndex(await read('osm-index.json')),...added],patches)
const byId = new Map(all.map(p=>[p.slug,p]))
const exclusions = JSON.parse((await readFile(new URL('../../scripts/data/place-exclusions.json',import.meta.url))).toString())

test('expanded catalog preserves identities, counts and all 34 regional entries',()=>{
  assert.equal(byId.size,all.length)
  assert.equal(all.length,meta.totalCount)
  assert.ok(added.length>1000)
  for(const region of REGIONS)assert.equal(all.filter(p=>getRegion(p.province_zh)?.id===region.id).length,meta.regionCounts[region.id])
  assert.equal(meta.sources.filter((s:{role?:string})=>s.role!=='ratings').reduce((n:number,s:{count:number})=>n+s.count,0),all.length)
  for(const p of added) {
    assert.ok(getRegion(p.province_zh),p.slug)
    assert.ok(Number.isFinite(p.latitude)&&p.latitude>=18&&p.latitude<=54,p.slug)
    assert.ok(Number.isFinite(p.longitude)&&p.longitude>=73&&p.longitude<=136,p.slug)
    assert.ok(p.name_zh&&p.name_en&&p.source_url,p.slug)
    assert.ok(p.source_id)
    assert.equal(p.grade,null,'Raw coordinates never imply an A designation')
  }
  for(const excluded of exclusions)assert.equal(byId.has(excluded.slug),false,excluded.name_zh)
  for(const source of meta.sources.filter((s:{role?:string})=>s.role==='ratings')) {
    assert.equal(source.count,catalog.filter((r:{source_url:string})=>r.source_url===source.url).length)
    assert.equal(source.matchedCount,catalog.filter((r:{source_url:string;status:string})=>r.source_url===source.url&&r.status!=='unresolved').length)
  }
})

test('all recorded grades trace to a named, dated official entity and distinguish a later proposal from a confirmed designation',()=>{
  const resolved=catalog.filter((r:{status:string})=>r.status!=='unresolved')
  assert.equal(resolved.length,meta.ratingMatchCount)
  assert.equal(catalog.length,meta.ratingCatalogCount)
  for(const [slug,patch] of Object.entries(patches) as [string,Partial<ScenicArea>][]) {
    const p=byId.get(slug)!
    assert.ok(p,slug)
    assert.ok(SCENIC_GRADES.includes(p.grade!),slug)
    assert.equal(p.scope,'site',slug)
    assert.ok(ratingSourceUrl(p),slug)
    assert.match(p.grade_snapshot!,/^\d{4}-(0[1-9]|1[0-2])(?:-\d{2})?$/)
    assert.ok(resolved.some((r:{slug:string;grade:string;name_zh:string})=>r.slug===slug&&r.grade===patch.grade&&r.name_zh===patch.grade_official_name),slug)
    assert.equal(getCategories(p).includes('hiking'),false,slug)
  }
  for(const p of base) {
    const published = byId.get(p.slug)!
    if (p.slug === 'guan-gong-hometown-cultural-tourism-scenic-area') {
      assert.equal(published.grade, null)
      assert.equal(published.grade_proposal?.date, '2026-11-05')
      assert.equal(matchesGrade(published, '5A'), false)
    } else assert.equal(published.grade, '5A', p.slug)
  }
  for(const g of SCENIC_GRADES)assert.equal(all.filter(p=>matchesGrade(p,g)).length,meta.gradeCounts[g])
  assert.equal(all.filter(p=>matchesGrade(p,'rated')).length,all.filter(p=>p.grade).length)
  assert.equal(all.filter(p=>matchesGrade(p,'unrated')).length,all.filter(p=>!p.grade).length)
})

test('unresolved official names remain unlocated and public download files match their compressed versions',async()=>{
  for(const r of catalog.filter((r:{status:string})=>r.status==='unresolved')) {
    assert.equal(r.latitude,undefined)
    assert.equal(r.longitude,undefined)
    assert.ok(r.reason&&r.source_url)
  }
  for(const name of ['additional-places.json','wikivoyage-places.json','rated-osm-places.json','grade-enrichments.json','additional-enrichments.json']) {
    const bytes=await readFile(new URL(`../../public/data/${name}.gz`,import.meta.url))
    assert.deepEqual(JSON.parse(gunzipSync(bytes).toString()),await read(name))
  }
})

test('natural namesakes do not displace famous scenic entities and source links are labelled accurately',()=>{
  const huangshan=base.find(p=>p.slug==='huangshan-scenic-area')!
  const namesake=added.find(p=>p.name_zh==='黄山'&&p.province_zh!=='安徽省')!
  assert.ok(namesake)
  assert.ok(placeRank(huangshan)<placeRank(namesake))
  const geographic=added.find(p=>p.geonames_id)!
  assert.equal(chooseGuide(geographic,'zh')?.kind,'sourceInfo')
  assert.equal(chooseGuide(geographic,'zh')?.isFallback,true)
  assert.equal(ratingSourceUrl({...geographic,grade_source_url:'https://ct.zj.gov.cn.evil.example/list'}),undefined)
  assert.deepEqual(getCategories({...geographic,categories:undefined,name_zh:'吴山广场'}),['culture'])
  assert.deepEqual(getCategories({...geographic,categories:undefined,name_zh:'台州海洋世界'}),['park'])
  assert.deepEqual(getCategories({...geographic,categories:undefined,name_zh:'吴子熊玻璃艺术馆'}),['museum'])
  assert.deepEqual(getCategories({...geographic,categories:undefined,name_zh:'保俶塔'}),['culture'])
})

test('city guide additions, date precision and verified trail aliases survive catalog assembly', async () => {
  const { visibleInDiscovery } = await import('./discovery.ts')
  const extraInfo = await read('additional-enrichments.json') as Record<string, Partial<ScenicArea>>
  const seedInfo = await read('enrichments.json') as Record<string, Partial<ScenicArea>>
  for (const [slug, patch] of Object.entries(extraInfo)) {
    assert.ok(byId.has(slug), 'Unresolved enrichment '+slug)
    if (patch.duplicate_of) {
      const segment = {...byId.get(slug)!, ...patch}
      const canonical = byId.get(patch.duplicate_of)!
      const route = { ...canonical, ...seedInfo[canonical.slug] }
      if (patch.duplicate_kind === 'location') {
        assert.equal(segment.city_zh, route.city_zh)
        assert.equal(segment.grade, null)
        assert.ok(extraInfo[route.slug].aliases?.includes(byId.get(slug)!.name_zh))
        assert.equal(segment.coordinate_source, route.coordinate_source)
      } else if (patch.duplicate_kind === 'scenic-area') {
        assert.equal(segment.city_zh, route.city_zh)
        assert.equal(route.coordinate_source_url, 'https://www.openstreetmap.org/' + segment.osm_id)
      } else {
        assert.equal(segment.name_zh, route.name_zh)
      }
      if (patch.duplicate_kind === 'garden') {
        assert.equal(segment.city_zh, '苏州市')
        assert.ok(Math.abs(segment.latitude - route.latitude) < .001 && Math.abs(segment.longitude - route.longitude) < .001)
      } else {
        assert.equal(segment.latitude, route.latitude)
        assert.equal(segment.longitude, route.longitude)
      }
      assert.equal(visibleInDiscovery(segment, 'travel', segment.name_zh), false)
      assert.equal(visibleInDiscovery(segment, 'travel', segment.name_zh, true), true)
      assert.equal(visibleInDiscovery(segment, 'all'), true)
    }
    for (const lang of ['zh','en'] as const) {
      if (patch.description_sources?.[lang]) {
        assert.ok(patch['description_'+lang as 'description_zh' | 'description_en'])
        assert.match(patch.description_sources[lang].url, /^https:\/\//)
      }
    }
  }
  const museum = byId.get('wikivoyage-tibet-natural-science')!
  assert.equal(museum.province_zh,'西藏自治区')
  assert.equal(museum.grade_snapshot,'2026-08')
  assert.equal(museum.grade,'4A')
  assert.ok(byId.get('wikivoyage-longping-rice')?.guide_links?.en)
})

test('municipal grades require a matching site and retain publication date and scope', () => {
  const city = catalog.filter((row: { source_id: string }) => row.source_id === 'official-a-shijiazhuang')
  const temple = city.find((row: { name_zh: string }) => row.name_zh === '隆兴寺')
  assert.equal(temple.source_scope, 'city')
  assert.equal(temple.source_date_kind, 'list-publication')
  assert.equal(temple.snapshot, '2026-01-19')
  assert.equal(byId.get(temple.slug)?.grade, '4A')
  const memorial = city.find((row: { name_zh: string }) => row.name_zh === '华北军区烈士陵园')
  assert.equal(memorial.status, 'unresolved')
  assert.ok(memorial.reason)
})

test('ordinary place descriptions carry language-specific evidence in both local and national records', async () => {
  const info = await read('additional-enrichments.json') as Record<string, Partial<ScenicArea>>
  const museum = info['overture-3fbee04c-f9b6-49b4-bce7-2796c9f6253a']
  assert.match(museum.description_zh!, /元明航海文物/)
  assert.match(museum.description_en!, /Maritime artefacts/)
  assert.equal(museum.description_sources?.en?.source_language, 'zh')
  const scholar = info['osm-n8061470030']
  assert.equal(scholar.description_sources?.en?.source_language, 'en')
  assert.equal(new URL(scholar.description_sources!.en!.url).hostname, 'english.suzhou.gov.cn')
  const sources = Object.values(info).flatMap(p => Object.values(p.description_sources ?? {}))
  const excerpts = sources.filter(s => s.license === 'CC BY-SA 4.0')
  assert.ok(excerpts.length > 100)
  for (const s of excerpts) {
    assert.equal(s.license, 'CC BY-SA 4.0')
    assert.match(s.url, /^https:\/\/(?:zh|en)\.(?:wikipedia|wikivoyage)\.org\/w\/index\.php\?oldid=\d+$/)
  }
  const officialTranslations = sources.filter(s => s.license === 'Government Data Open License 1.0')
  assert.ok(officialTranslations.length >= 25)
  for (const s of officialTranslations) {
    assert.equal(s.source_language, 'zh')
    assert.equal(s.url, 'https://data.gov.tw/dataset/7777')
    assert.equal(s.license_url, 'https://data.gov.tw/license')
  }
  for (const s of sources.filter(s => s.license)) {
    assert.ok(s.license === 'CC BY-SA 4.0' || s.license === 'Government Data Open License 1.0')
  }
  const register = Object.entries(info).filter(([,p]) => p.description_sources?.en?.provider === 'State Council')
  assert.ok(register.length > 0)
  for (const [,p] of register) assert.equal(p.grade, undefined)
})

test('the Jinan mountain profile credits its specific travel listing in both languages without adding a city guide link', async () => {
  const entry = (await read('additional-enrichments.json'))['osm-w39517928']
  assert.equal(byId.get('osm-w39517928')?.name_zh, '千佛山景区')
  assert.match(entry.description_zh, /石窟/)
  assert.match(entry.description_en, /grottoes/)
  assert.equal(entry.guide_links, undefined)
  for (const lang of ['zh', 'en']) {
    const credit = entry.description_sources[lang]
    assert.equal(credit.url, 'https://en.wikivoyage.org/w/index.php?oldid=5405851')
    assert.equal(credit.source_language, 'en')
    assert.equal(credit.license, 'CC BY-SA 4.0')
    assert.equal(credit.translation_by, lang === 'zh' ? 'Seekscape' : undefined)
  }
})

test('Daming Mountain keeps the roster and ID separate until its map subject is verified', async () => {
  const slug = 'osm-n4171015213'
  const place = byId.get(slug)!
  assert.equal(place.name_en, 'Daming Mountain Scenic Area Ticket Office')
  assert.equal(place.grade, null)
  assert.equal(patches[slug], undefined)
  assert.equal((await read('additional-enrichments.json'))[slug].coordinate_status, 'unverified')
  const row = catalog.find((entry: {candidates?: string[]}) => entry.candidates?.includes(slug))
  assert.equal(row.status, 'unresolved')
  assert.equal(row.reason, 'facility-name-conflict')
  assert.equal(row.slug, undefined)
  assert.equal(row.grade, '4A')
  assert.equal(row.snapshot, '2024-12-31')
  const rated = { ...place, grade: row.grade, grade_source_url: row.source_url, grade_snapshot: row.snapshot }
  assert.doesNotThrow(() => validatePlace({ ...rated, name_en: 'Daming Mountain Scenic Area' }))
  assert.throws(() => validatePlace(rated), /grade scope/)
})
