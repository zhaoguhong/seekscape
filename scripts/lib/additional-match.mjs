import { getCategories, getScope, shortProvince } from '../../src/lib/scenic.ts'
import { geographicDistance, normalizeName, ratingNameVariants } from './rating-match.mjs'

const natural = new Set(['mountain', 'water', 'hiking'])
const cultural = new Set(['culture', 'museum', 'religious'])
const generic = new Set(['attraction', 'viewpoint'])

export function cleanChinesePlaceName(raw) {
  // Trim separately written English translations, while retaining brand names
  // embedded in Chinese (for example Hello Kitty 乐园).
  return raw.trim().replace(/^[A-Za-z][A-Za-z\s.'’\-]+\s+(?=[\p{Script=Han}])/u, '')
    .replace(/\s+[A-Za-z][A-Za-z\s.'’\-]+$/, '').replace(/[，。！？,!?;；:：]+$/, '').trim()
}

export function classifyOverturePlace(kind, name) {
  if (/步道$|古道$|登山道$|径$|栈道$/.test(name)) return ['hiking','trail']
  if (/博物|美术馆|艺术馆|纪念馆|陈列馆|展览馆/.test(name)) return ['museum','museum']
  if (/寺|庙|教堂/.test(name)) return ['religious','religious']
  if (/塔$|遗址$|故居$|祠$/.test(name)) return ['culture','heritage']
  if (/喷泉|水舞/.test(name)) return ['water','fountain']
  const trail = /步道|古道|登山道|径$|栈道/.test(name)
  if (/登山口|步道入口|步道终点|吊桥|观景台|观景点|亭$/.test(name)) {
    if (/观景/.test(name)) return ['viewpoint','viewpoint']
    if (/亭$/.test(name)) return ['culture','pavilion']
    return ['attraction',/吊桥/.test(name)?'bridge':'trailhead']
  }
  if (trail && ['hiking','mountain','park','culture'].includes(kind[0])) return ['hiking','trail']
  if (kind[0] === 'hiking') {
    if (/峰$|山顶$|山$|岭$/.test(name)) return ['mountain', /峰$|山顶$/.test(name)?'peak':'mountain']
    return [getCategories({name_zh:name})[0],'landmark']
  }
  if (kind[0] === 'culture' && /山$|峰$|岭$/.test(name) && !/寺|庙|宫|遗址/.test(name)) return ['mountain',/峰$/.test(name)?'peak':'mountain']
  if (kind[0] === 'culture' && /湖$|水库$|瀑布$|温泉$|海滩$/.test(name)) return ['water',/瀑布$/.test(name)?'waterfall':/温泉$/.test(name)?'spring':/海滩$/.test(name)?'beach':'lake']
  if (kind[1] === 'nature_reserve' && !/国家公园|国家森林公园|自然保护|保护区/.test(name)) return ['park','park']
  return kind
}

export function overtureAdmissionReason(place, administrativeNames, provinceCities) {
  const name = normalizeName(place.name_zh)
  if (/(?:社区|小区|公寓|住宅|华府|大楼|车坊|车行|车厂|工厂|厂房|养生馆|按摩馆|美容馆|会馆|会所|山庄|宾馆|饭店|餐厅|餐馆|咖啡|酒吧|旅馆|酒店|民宿|露营场|汽车美容|车站|捷运站|地铁站|雷达站|污水处理厂|填埋场|物流中心|工业园|工业园区|科学园区|科技园|软件园|软件园区|港)$/.test(name) ||
      /大学|学院|中学|小学|校园|校区/.test(name) && !/博物|纪念馆|陈列馆|美术馆|艺术馆|展览馆/.test(name)) return 'non-travel-business-or-facility'
  if (administrativeNames.has(name) || /(?:共和国|自治区|特别行政区|自治州|省|县|乡|街道|开发区|盆地|高原|群岛|半岛|流域|战争|战役)$/.test(name) ||
      /市$/.test(name) && !/集市$/.test(name) || /区$/.test(name) && !/(?:景区|风景区|旅游区|名胜区|保护区|游乐区)$/.test(name)) return 'administrative-region-or-non-place-entity'
  if (!place.city_zh || ['mountain','water'].includes(getCategories(place)[0])) return undefined
  const prefix = normalizeName(shortProvince(place.province_zh))
  const local = name.startsWith(prefix) ? name.slice(prefix.length) : name
  const current = normalizeName(place.city_zh).replace(/市$/, '')
  const claimed = [...provinceCities].find(city => city !== current && city.length >= 2 && local.startsWith(city))
  return claimed ? 'name-city-coordinate-conflict' : undefined
}

export function matchAdditionalPlace(place, candidates, source) {
  const keys = new Set([place.name_zh, ...place.aliases || []]
    .filter(name => /[\p{Script=Han}]/u.test(name)).flatMap(name => ratingNameVariants(name,place)))
  const named = candidates.filter(candidate => [candidate.name_zh, ...candidate.aliases || []]
    .some(name => /[\p{Script=Han}]/u.test(name) && ratingNameVariants(name,candidate).some(key => keys.has(key))))
  const category = getCategories(place)[0]
  const compatible = named.filter(candidate => getCategories(candidate).includes(category) &&
    (getScope(candidate) === getScope(place) || !natural.has(category)))
  const match = compatible.find(candidate => geographicDistance(candidate, place) < (source === 'geonames' ? .8 : .35))
  if (match) return { place: match, reason: 'same-name-type-nearby' }
  const certified = named.find(candidate => candidate.grade && !natural.has(category) &&
    !getCategories(candidate).some(value => natural.has(value)) && geographicDistance(candidate, place) < .5)
  if (certified) return { place: certified, reason: 'same-named-certified-entity' }
  const offset = compatible.find(candidate => geographicDistance(candidate, place) < 3)
  if (offset) return { rejected: offset, reason: 'possible-duplicate-with-offset' }
  if (source === 'overture') {
    const misplaced = named.find(candidate => candidate.source_id !== 'overture' &&
      (candidate.grade && geographicDistance(candidate, place) > 5 ||
       candidate.name_zh.length >= 4 && ['museum','culture','religious','park'].includes(category) &&
       geographicDistance(candidate, place) > 3))
    if (misplaced) return { rejected: misplaced, reason: 'named-entity-coordinate-conflict' }
  }
  // Close cultural names and generic attraction labels can describe the same
  // object with conflicting classifications. Keep the established record and
  // quarantine the newcomer rather than silently changing either category.
  const conflict = named.find(candidate => {
    const other = getCategories(candidate)[0]
    return getScope(candidate) === getScope(place) && category !== 'hiking' && other !== 'hiking' &&
      ((cultural.has(category) && cultural.has(other)) || generic.has(category) || generic.has(other)) &&
      geographicDistance(candidate, place) < .2
  })
  if (conflict) return { rejected: conflict, reason: 'same-name-nearby-classification-conflict' }
  return {}
}
