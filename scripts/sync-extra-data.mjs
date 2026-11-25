import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { unzipSync, strFromU8 } from 'fflate'
import * as OpenCC from 'opencc-js'
import { getRegion } from '../src/lib/regions.ts'
import { recorder } from './lib/provenance.mjs'
import { mergeWikidataEnrichment } from './lib/base-enrichment.mjs'

const destination = new URL('../public/data/', import.meta.url)
const cache = new URL('../.cache/data/', import.meta.url)
await mkdir(cache, { recursive: true })
const refresh = process.argv.includes('--refresh')
const simplify = OpenCC.Converter({ from: 'tw', to: 'cn' })
const base = JSON.parse(await readFile(new URL('scenic-areas.json', destination), 'utf8'))
const userAgent = 'Seekscape/0.2 (open travel-map data importer; https://github.com/tuansuwu/china-5a-scenic-areas)'
async function download(name, url, binary = false) {
  const hash = createHash('sha256').update(url).digest('hex').slice(0, 16)
  const path = new URL(`${hash}-${name}`, cache)
  const parse = data => binary ? data : JSON.parse(data.toString().replace(/^\uFEFF/, ''))
  const sourceId = binary ? 'taiwan-tourism' : url.includes('wikipedia.org') ? 'wikipedia' : 'wikidata'
  let lastError
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const result = await recorder.acquire({ path, url, sourceId, refresh, headers: { 'User-Agent': userAgent }, validate: parse })
      return parse(result.bytes)
    } catch (error) { lastError = error }
  }
  throw lastError
}
function apiUrl(host, params) { return `https://${host}/w/api.php?${new URLSearchParams({ format: 'json', formatversion: '2', ...params })}` }
function coords(value) { const match = value?.match(/^Point\((-?[\d.]+) (-?[\d.]+)\)$/); return match ? [Number(match[1]), Number(match[2])] : null }
function distance(a, b) { const rad = Math.PI / 180; return 6371 * 2 * Math.asin(Math.sqrt(Math.sin((b[1] - a[1]) * rad / 2) ** 2 + Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin((b[0] - a[0]) * rad / 2) ** 2)) }
function within(point, region) { return point && point[0] >= region.bounds[0][0] && point[0] <= region.bounds[1][0] && point[1] >= region.bounds[0][1] && point[1] <= region.bounds[1][1] }
function wikiLink(title, language) { return { url: `https://${language}.wikipedia.org/wiki/${encodeURIComponent(title.replaceAll(' ', '_'))}`, language, provider: 'Wikipedia', kind: 'encyclopedia' } }

// These seeds ensure well-known destinations are included; APIs verify identity and coordinates.
// Region/category choices describe the place and never imply an A rating or accessible hiking route.
const seeds = [
  ['太平山 (香港)', 'hong-kong', 'mountain'], ['獅子山 (香港)', 'hong-kong', 'mountain'], ['鳳凰山 (香港)', 'hong-kong', 'mountain'],
  ['香港歷史博物館', 'hong-kong', 'museum'], ['香港文化博物館', 'hong-kong', 'museum'], ['香港藝術館', 'hong-kong', 'museum'], ['香港科學館', 'hong-kong', 'museum'], ['香港太空館', 'hong-kong', 'museum'],
  ['香港濕地公園', 'hong-kong', 'park'], ['香港海洋公園', 'hong-kong', 'park'], ['香港迪士尼樂園', 'hong-kong', 'park'], ['南蓮園池', 'hong-kong', 'park'], ['天壇大佛', 'hong-kong', 'culture'], ['維多利亞港', 'hong-kong', 'water'],
  ['大三巴牌坊', 'macao', 'culture'], ['媽閣廟', 'macao', 'culture'], ['大炮台', 'macao', 'culture'], ['議事亭前地', 'macao', 'culture'], ['東望洋炮台', 'macao', 'culture'], ['澳門博物館', 'macao', 'museum'], ['澳門藝術博物館', 'macao', 'museum'],
  ['日月潭', 'taiwan', 'water'], ['台北101', 'taiwan', 'attraction'], ['國立故宮博物院', 'taiwan', 'museum'], ['國立臺灣博物館', 'taiwan', 'museum'], ['國立臺灣歷史博物館', 'taiwan', 'museum'],
  ['國立自然科學博物館', 'taiwan', 'museum'], ['國立海洋生物博物館', 'taiwan', 'museum'], ['阿里山國家森林遊樂區', 'taiwan', 'park'], ['陽明山國家公園', 'taiwan', 'park'], ['玉山', 'taiwan', 'mountain'], ['墾丁國家公園', 'taiwan', 'park'], ['野柳地質公園', 'taiwan', 'park'], ['九份', 'taiwan', 'culture'], ['赤崁樓', 'taiwan', 'culture'], ['安平古堡', 'taiwan', 'culture'], ['臺北市立動物園', 'taiwan', 'park'], ['七星潭', 'taiwan', 'water'], ['龍山寺 (臺北市)', 'taiwan', 'culture'],
  ['外滩', 'shanghai', 'culture'], ['上海博物馆', 'shanghai', 'museum'], ['上海自然博物馆', 'shanghai', 'museum'], ['上海天文馆', 'shanghai', 'museum'], ['豫园', 'shanghai', 'park'],
  ['中国国家博物馆', 'beijing', 'museum'], ['首都博物馆', 'beijing', 'museum'], ['北京动物园', 'beijing', 'park'], ['景山公园', 'beijing', 'park'], ['北海公园', 'beijing', 'park'], ['香山公园', 'beijing', 'park'], ['798艺术区', 'beijing', 'culture'],
  ['南京博物院', 'jiangsu', 'museum'], ['苏州博物馆', 'jiangsu', 'museum'], ['扬州博物馆', 'jiangsu', 'museum'], ['玄武湖', 'jiangsu', 'water'],
  ['浙江省博物馆', 'zhejiang', 'museum'], ['中国丝绸博物馆', 'zhejiang', 'museum'], ['中国茶叶博物馆', 'zhejiang', 'museum'], ['西溪国家湿地公园', 'zhejiang', 'park'],
  ['陕西历史博物馆', 'shaanxi', 'museum'], ['西安博物院', 'shaanxi', 'museum'], ['湖北省博物馆', 'hubei', 'museum'], ['东湖 (武汉)', 'hubei', 'water'], ['湖南博物院', 'hunan', 'museum'],
  ['广东省博物馆', 'guangdong', 'museum'], ['深圳博物馆', 'guangdong', 'museum'], ['四川博物院', 'sichuan', 'museum'], ['成都博物馆', 'sichuan', 'museum'], ['三星堆博物馆', 'sichuan', 'museum'], ['金沙遗址', 'sichuan', 'culture'],
  ['云南省博物馆', 'yunnan', 'museum'], ['翠湖', 'yunnan', 'water'], ['山东博物馆', 'shandong', 'museum'], ['河南博物院', 'henan', 'museum'], ['辽宁省博物馆', 'liaoning', 'museum'], ['山西博物院', 'shanxi', 'museum'], ['甘肃省博物馆', 'gansu', 'museum'], ['广西民族博物馆', 'guangxi', 'museum'], ['贵州省博物馆', 'guizhou', 'museum'], ['海南省博物馆', 'hainan', 'museum'], ['福建博物院', 'fujian', 'museum'], ['江西省博物馆', 'jiangxi', 'museum'], ['安徽博物院', 'anhui', 'museum'], ['河北博物院', 'hebei', 'museum'], ['天津博物馆', 'tianjin', 'museum'], ['重庆中国三峡博物馆', 'chongqing', 'museum'], ['内蒙古博物院', 'inner-mongolia', 'museum'], ['宁夏博物馆', 'ningxia', 'museum'], ['青海省博物馆', 'qinghai', 'museum'], ['西藏博物馆', 'tibet', 'museum'], ['新疆维吾尔自治区博物馆', 'xinjiang', 'museum'],
]
const overrides = {
  'forbidden-city-palace-museum': '故宫', 'huangshan-scenic-area': '黄山', 'jiuzhaigou-national-scenic-area': '九寨沟', 'west-lake-hangzhou': '西湖',
  'mount-jiuhua': '九华山', 'temple-of-heaven': '天坛', 'old-summer-palace': '圆明园', 'terracotta-army': '兵马俑',
}
function candidates(area) {
  const trimmed = area.name_zh.replace(/[（(].*$/, '').replace(/(?:国家|旅游)?(?:风景名胜区|风景区|旅游景区|景区|旅游区|文化旅游区)$/, '')
  const shorter = trimmed.replace(new RegExp(`^(${area.province_zh}|${area.city_zh}|${area.city_zh.replace(/市|自治州$/, '')})`), '')
  return [...new Set([overrides[area.slug], area.name_zh, trimmed, shorter, area.name_zh.includes('西湖') && area.city_zh.includes('杭州') ? '西湖' : null].filter(Boolean))]
}
const allTitles = [...new Set([...base.flatMap(candidates), ...seeds.map((seed) => seed[0])])]
const pagesByTitle = new Map()
const batches = []
for (let i = 0; i < allTitles.length; i += 25) batches.push(allTitles.slice(i, i + 25))
for (let i = 0; i < batches.length; i += 2) {
  const results = await Promise.all(batches.slice(i, i + 2).map(async (titles, index) => {
    const data = await download(`wiki-pages-${i + index}.json`, apiUrl('zh.wikipedia.org', { action: 'query', titles: titles.join('|'), redirects: '1', converttitles: '1', prop: 'pageprops|coordinates|langlinks', ppprop: 'wikibase_item|disambiguation', colimit: 'max', lllang: 'en', lllimit: 'max' }))
    const pages = new Map(data.query.pages.map((page) => [page.title, page]))
    const normalized = new Map([...(data.query.normalized ?? []), ...(data.query.converted ?? []), ...(data.query.redirects ?? [])].map((entry) => [entry.from, entry.to]))
    for (const title of titles) { let resolved = title; const visited = new Set(); while (normalized.has(resolved) && !visited.has(resolved)) { visited.add(resolved); resolved = normalized.get(resolved) } pagesByTitle.set(title, pages.get(resolved)) }
  }))
  if (results.length) console.log(`Verified Wikipedia titles ${Math.min((i + 2) * 25, allTitles.length)}/${allTitles.length}`)
}

const candidatesById = new Map()
const kindCategory = { Q33506: 'museum', Q8502: 'mountain', Q570116: 'attraction', Q22698: 'park' }
for (const [name, qid, regionId] of [['hk', 'Q8646', 'hong-kong'], ['macao', 'Q14773', 'macao'], ['taiwan', 'Q865', 'taiwan']]) {
  const query = `SELECT DISTINCT ?item ?zhLabel ?enLabel ?coord ?kind ?zhArticle ?enArticle WHERE { VALUES ?kind {wd:Q33506 wd:Q8502 wd:Q570116 wd:Q22698} ?item wdt:P131* wd:${qid}; wdt:P31/wdt:P279* ?kind; wdt:P625 ?coord. ?item rdfs:label ?zhLabel FILTER(LANG(?zhLabel)="zh") ?item rdfs:label ?enLabel FILTER(LANG(?enLabel)="en") OPTIONAL {?zhArticle schema:about ?item; schema:isPartOf <https://zh.wikipedia.org/>} OPTIONAL {?enArticle schema:about ?item; schema:isPartOf <https://en.wikipedia.org/>} } LIMIT 300`
  const data = await download(`${name}-query.json`, `https://query.wikidata.org/sparql?${new URLSearchParams({ query, format: 'json' })}`)
  for (const row of data.results.bindings) {
    const point = coords(row.coord.value)
    if (!within(point, getRegion(regionId)) || !row.zhArticle || !row.enArticle) continue
    const id = row.item.value.split('/').at(-1)
    const category = kindCategory[row.kind.value.split('/').at(-1)]
    const previous = candidatesById.get(id)
    candidatesById.set(id, { ...previous, id, regionId, categories: [...new Set([...(previous?.categories ?? []), category])] })
  }
}
for (const [title, regionId, category] of seeds) {
  const page = pagesByTitle.get(title)
  if (page?.pageprops?.wikibase_item && !('disambiguation' in page.pageprops)) { const id = page.pageprops.wikibase_item; candidatesById.set(id, { id, regionId, categories: [category], seedTitle: title }) }
}
const ids = [...new Set([...candidatesById.keys(), ...[...pagesByTitle.values()].map((page) => page?.pageprops?.wikibase_item).filter(Boolean)])]
const entities = new Map()
for (let i = 0; i < ids.length; i += 40) {
  const data = await download(`entities-${i}.json`, apiUrl('www.wikidata.org', { action: 'wbgetentities', ids: ids.slice(i, i + 40).join('|'), props: 'labels|sitelinks|claims', languages: 'zh|zh-hans|en' }))
  for (const [id, entity] of Object.entries(data.entities)) entities.set(id, entity)
  console.log(`Fetched Wikidata entities ${Math.min(i + 40, ids.length)}/${ids.length}`)
}
function entityPoint(entity) { const claim = entity?.claims?.P625?.find((item) => item.mainsnak?.datavalue?.value && item.rank !== 'deprecated'); const point = claim?.mainsnak.datavalue.value; return point ? [point.longitude, point.latitude] : null }
function links(entity) { const result = {}; if (entity.sitelinks?.zhwiki) result.zh = wikiLink(entity.sitelinks.zhwiki.title, 'zh'); if (entity.sitelinks?.enwiki) result.en = wikiLink(entity.sitelinks.enwiki.title, 'en'); return result }
const cityEnglish = { 北京市: 'Beijing', 上海市: 'Shanghai', 天津市: 'Tianjin', 重庆市: 'Chongqing', 杭州市: 'Hangzhou', 苏州市: 'Suzhou', 南京市: 'Nanjing', 扬州市: 'Yangzhou', 宁波市: 'Ningbo', 绍兴市: 'Shaoxing', 成都市: 'Chengdu', 绵阳市: 'Mianyang', 武汉市: 'Wuhan', 广州市: 'Guangzhou', 深圳市: 'Shenzhen', 西安市: "Xi’an", 昆明市: 'Kunming', 大理白族自治州: 'Dali', 丽江市: 'Lijiang', 黄山市: 'Huangshan', 厦门市: 'Xiamen', 泉州市: 'Quanzhou', 桂林市: 'Guilin', 青岛市: 'Qingdao', 济南市: 'Jinan', 长沙市: 'Changsha', 张家界市: 'Zhangjiajie', 洛阳市: 'Luoyang', 郑州市: 'Zhengzhou', 拉萨市: 'Lhasa', 承德市: 'Chengde', 泰安市: 'Tai’an', 乐山市: 'Leshan', 贵阳市: 'Guiyang', 福州市: 'Fuzhou', 南昌市: 'Nanchang', 合肥市: 'Hefei', 南宁市: 'Nanning', 海口市: 'Haikou', 三亚市: 'Sanya', 太原市: 'Taiyuan', 银川市: 'Yinchuan', 兰州市: 'Lanzhou', 西宁市: 'Xining', 乌鲁木齐市: 'Urumqi', 石家庄市: 'Shijiazhuang', 呼和浩特市: 'Hohhot', 哈尔滨市: 'Harbin', 长春市: 'Changchun', 沈阳市: 'Shenyang', 大连市: 'Dalian', 台北市: 'Taipei', 新北市: 'New Taipei', 台中市: 'Taichung', 台南市: 'Tainan', 高雄市: 'Kaohsiung', 南投县: 'Nantou', 嘉义县: 'Chiayi', 花莲县: 'Hualien', 宜兰县: 'Yilan', 屏东县: 'Pingtung', 基隆市: 'Keelung', 桃园市: 'Taoyuan', 新竹市: 'Hsinchu' }
const enrichments = await recorder.json('public/data/enrichments.json') ?? {}
const baseIds = new Set()
for (const area of base) {
  const enrichment = {}
  if (cityEnglish[area.city_zh]) enrichment.city_en = cityEnglish[area.city_zh]
  for (const title of candidates(area)) {
    const page = pagesByTitle.get(title)
    if (!page || page.missing || !page.pageprops?.wikibase_item || 'disambiguation' in page.pageprops) continue
    const entity = entities.get(page.pageprops.wikibase_item)
    const point = entityPoint(entity) ?? (page.coordinates?.[0] ? [page.coordinates[0].lon, page.coordinates[0].lat] : null)
    // Identity must be geographically plausible. Never attach a same-name page from another city.
    if (!point || distance([area.longitude, area.latitude], point) > 20) continue
    enrichment.guide_links = links(entity)
    enrichment.wikidata_id = entity.id
    enrichment.aliases = [page.title, entity.labels?.zh?.value].filter(Boolean)
    baseIds.add(entity.id)
    break
  }
  const current = mergeWikidataEnrichment(enrichments[area.slug], enrichment)
  if (Object.keys(current).length) enrichments[area.slug] = current
  else delete enrichments[area.slug]
}
const officialZip = await download('taiwan-official.zip', 'https://media.taiwan.net.tw/XMLReleaseAll_public/v2.0/Zh_tw/Attraction-json.zip', true)
const official = JSON.parse(strFromU8(unzipSync(officialZip)['AttractionList.json']).replace(/^\uFEFF/, ''))
const cleanName = (name) => simplify(name).replace(/台|臺/g, '台').replace(/[\s·—\-（）()]/g, '').replace(/风景区|国家森林游乐区|景区|公园$/g, '')
const extra = []
for (const candidate of candidatesById.values()) {
  if (baseIds.has(candidate.id)) continue
  const entity = entities.get(candidate.id)
  const region = getRegion(candidate.regionId)
  let point = entityPoint(entity)
  const zh = entity?.labels?.['zh-hans']?.value ?? entity?.labels?.zh?.value
  const en = entity?.labels?.en?.value
  if (!zh || !en || !within(point, region) || entity.claims?.P576?.length) continue
  const name = simplify(zh)
  const articleLinks = links(entity)
  if (!articleLinks.zh && !articleLinks.en) continue
  const row = { slug: `wd-${candidate.id.toLowerCase()}`, name_zh: name, name_en: en, pinyin: '', province_zh: region.name_zh, province_en: region.name_en, city_zh: '', city_en: '', grade: null, latitude: point[1], longitude: point[0], coordinate_source: 'wikidata', profile_url: '', guide_url: '', categories: candidate.categories.filter((item) => item !== 'attraction' || candidate.categories.length === 1), aliases: [...new Set([zh, candidate.seedTitle, entity.sitelinks?.zhwiki?.title].filter(Boolean))], guide_links: articleLinks, wikidata_id: candidate.id, source_id: 'wikidata', source_url: `https://www.wikidata.org/wiki/${candidate.id}`, importance: Object.keys(entity.sitelinks ?? {}).length }
  if (candidate.regionId === 'taiwan') {
    // Only merge an official record when both its name and nearby location agree.
    const match = official.Attractions.find((item) => cleanName(item.AttractionName) === cleanName(name) && distance(point, [item.PositionLon, item.PositionLat]) < 3)
    if (match && Number.isFinite(match.PositionLon) && Number.isFinite(match.PositionLat)) {
      row.longitude = match.PositionLon; row.latitude = match.PositionLat; row.coordinate_source = 'taiwan-tourism'; row.source_id = 'taiwan-tourism'; row.source_url = 'https://data.gov.tw/dataset/7777'; row.source_record_id = match.AttractionID
      row.city_zh = simplify(match.PostalAddress?.City ?? '')
      row.city_en = cityEnglish[row.city_zh] ?? ''
      // A short source description is optional; current hours/prices are intentionally not copied.
      row.description_zh = simplify(match.Description ?? '').replace(/<[^>]*>/g, '').slice(0, 220).replace(/[^。！？]*$/, '')
      row.aliases.push(match.AttractionName)
    }
  }
  extra.push(row)
}
if (!extra.length || ['hong-kong', 'macao', 'taiwan'].some((id) => !extra.some((row) => getRegion(row.province_zh)?.id === id))) throw new Error('Incomplete additional coverage')
const seen = new Set(base.map((area) => area.slug))
for (const row of extra) { if (seen.has(row.slug) || !Number.isFinite(row.latitude) || !Number.isFinite(row.longitude)) throw new Error(`Invalid extra record: ${row.slug}`); seen.add(row.slug) }
const metadata = JSON.parse(await readFile(new URL('metadata.json', destination), 'utf8'))
const otherSources = (metadata.sources ?? []).filter(source => !['lore-routes', 'wikidata', 'taiwan-tourism'].includes(source.id))
metadata.additionalCount = extra.length
metadata.retrievedAt = new Date().toISOString()
metadata.additionalSnapshot = official.UpdateTime
metadata.sources = [
  { id: 'lore-routes', name: 'Lore Routes', url: 'https://github.com/tuansuwu/china-5a-scenic-areas', license: 'CC BY-SA 4.0', count: base.length },
  { id: 'wikidata', name: 'Wikidata', url: 'https://www.wikidata.org/wiki/Wikidata:Data_access', license: 'CC0', count: extra.filter((row) => row.source_id === 'wikidata').length },
  { id: 'taiwan-tourism', name: 'Taiwan tourism open data', url: 'https://data.gov.tw/dataset/7777', license: 'Government Data Open License 1.0', licenseUrl: 'https://data.gov.tw/license', count: extra.filter((row) => row.source_id === 'taiwan-tourism').length },
  ...otherSources,
]
metadata.totalCount = base.length + extra.length + (metadata.osmCount ?? 0)
await writeFile(new URL('open-places.json', destination), JSON.stringify(extra))
await writeFile(new URL('enrichments.json', destination), JSON.stringify(enrichments))
await writeFile(new URL('metadata.json', destination), JSON.stringify(metadata, null, 2))
await writeFile(new URL('SOURCES-extra.txt', destination), `Additional place labels, coordinates and Wikipedia sitelinks: Wikidata, CC0. https://www.wikidata.org/wiki/Wikidata:Data_access\nTaiwan tourism names, coordinates and selected descriptions: Tourism Administration open data, Government Data Open License 1.0. https://data.gov.tw/dataset/7777 / https://data.gov.tw/license\nWikipedia article bodies are not bundled. Article links are resolved from existing pages and Wikidata sitelinks. No inferred A ratings or hiking accessibility. Regional navigation extents are not administrative boundary geometries.\nRetrieved: ${metadata.retrievedAt}\n`)
console.log(`Saved ${extra.length} additional places; ${Object.values(enrichments).filter((row) => row.guide_links?.zh).length} Chinese links for existing 5A places.`)
for (const id of ['hong-kong', 'macao', 'taiwan']) console.log(`${id}: ${extra.filter((row) => getRegion(row.province_zh)?.id === id).length}`)
console.log('Sources:', metadata.sources.map((source) => `${source.id}=${source.count}`).join(', '))
