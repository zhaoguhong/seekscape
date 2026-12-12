import { namesFacility } from '../../src/lib/rating-subject.ts'
import * as OpenCC from 'opencc-js'
const simplify = OpenCC.Converter({ from: 'tw', to: 'cn' })
const generic = new Set(['公园','博物馆','美术馆','动物园','景区','森林公园','古镇','古城','文化馆','梯田','茶园','农场','湿地'])
export const normalizeName = (s) => simplify(s || '').normalize('NFKC').replace(/[\s·•.，,（）()\-_]/g, '').toLowerCase()
export const adminName = (s) => normalizeName(s).replace(/市$/,'')

export function ratingNameVariants(name, admin) {
  let text = normalizeName(name).replace(/景区名称/g, '')
  const result = new Set([text])
  const add = (s) => {
    if (s.length >= 2 && !generic.has(s)) result.add(s)
    const core = s.replace(/(?:旅游)?(?:风景名胜区|风景区|旅游景区|景区|旅游区)$/, '')
    if (core.length >= 2 && !generic.has(core)) result.add(core)
    const repeatedType = core.replace(/([镇城村])(?:古镇|古城|古村)$/, '$1')
    if (repeatedType !== core && repeatedType.length >= 2 && !generic.has(repeatedType)) result.add(repeatedType)
  }
  add(text)
  const prefixes = [admin.province_zh, admin.city_zh, admin.city_zh?.replace(/市$/,''), admin.district_zh, admin.district_zh?.replace(/[市区县]$/,'')]
  for (const raw of prefixes) {
    const prefix = normalizeName(raw)
    if (prefix && text.startsWith(prefix)) {
      text = text.slice(prefix.length); add(text)
      if (raw === admin.district_zh && /[市区县]$/.test(raw)) add(normalizeName(raw).slice(0,-1)+text)
    }
  }
  const first = name.split(/[·•.]/)[0]
  if (first !== name && first.length >= 4) for(const value of ratingNameVariants(first,admin)) result.add(value)
  return [...result]
}

export function geographicDistance(a, b) {
  const rad = Math.PI / 180
  const v = Math.sin((a.latitude-b.latitude)*rad/2)**2 + Math.cos(a.latitude*rad)*Math.cos(b.latitude*rad)*Math.sin((a.longitude-b.longitude)*rad/2)**2
  return 12742 * Math.asin(Math.min(1,Math.sqrt(v)))
}

export function selectRatingMatch(record, candidates) {
  const cities = record.city_zh.split(/[、,，/]/).map(adminName).filter(Boolean)
  const usable = candidates.filter(p => {
    if (p.province_zh !== record.province_zh || p.scope === 'trail') return false
    if (['peak','mountain','range','hill','ridge','saddle','pavilion','viewpoint','spring','waterfall'].includes(p.subtype)) return false
    if (p.city_zh && cities.length && !cities.includes(adminName(p.city_zh))) return false
    if (p.district_zh && record.district_zh && !['市辖区','全市','市区'].includes(record.district_zh) && normalizeName(p.district_zh) !== normalizeName(record.district_zh)) return false
    // A city or district match is required; a province-wide same name is unsafe.
    return Boolean(p.city_zh && cities.includes(adminName(p.city_zh)) || p.district_zh && normalizeName(p.district_zh) === normalizeName(record.district_zh))
  })
  if (!usable.length) return { reason: 'no-verified-entity-match', candidates: [] }
  const partOfSite = p => ['lake', 'cave_entrance'].includes(p.subtype) || namesFacility(p)
  const certified=usable.filter(p=>p.grade && p.profile_url && !partOfSite(p))
  if(certified.length===1 && usable.every(p=>geographicDistance(p,certified[0])<5)) return {place:certified[0],reason:'certified-entity-with-nearby-source-points',candidates:usable.map(p=>p.slug)}
  // Identically named nodes/polygons near each other can represent one entity.
  // Distant or incompatible namesakes remain ambiguous for manual review.
  if (usable.length > 1 && usable.some(a => usable.some(b => geographicDistance(a,b) > .4))) return { reason: 'ambiguous-name', candidates: usable.map(p=>p.slug) }
  const order = p => (p.grade ? 20 : 0) + (p.scope==='site' ? 10 : 0) + (p.source_id==='lore-routes' || p.profile_url ? 8 : 0) + (p.city_zh ? 3 : 0) + (p.osm_id?.startsWith('relation/') ? 2 : p.osm_id?.startsWith('node/') ? 1 : 0)
  usable.sort((a,b)=>order(b)-order(a)||a.slug.localeCompare(b.slug))
  // A shoreline/water polygon or cave opening can share the attraction's
  // exact name and district while representing only part of the rated site.
  if (partOfSite(usable[0])) {
    return { reason: namesFacility(usable[0]) ? 'facility-name-conflict' : 'designation-scope-unverified', candidates: usable.map(p => p.slug) }
  }
  return { place:usable[0], reason: 'name-and-administrative-identity', candidates:usable.map(p=>p.slug) }
}

export function gradePatch(place, record, existingSnapshot) {
  // Older provincial snapshots cannot overwrite newer national designations.
  if (place.grade && (place.grade_snapshot || existingSnapshot || '') > record.snapshot) return undefined
  return { grade:record.grade, grade_snapshot:record.snapshot, grade_source_url:record.source_url, grade_official_name:record.name_zh }
}
