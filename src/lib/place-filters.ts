import { PLACE_CATEGORIES, SCENIC_GRADES, type PlaceCategory, type PlaceScope, type ScenicArea } from './place-types.ts'

export interface PlaceFilters { category: PlaceCategory | ''; scope: PlaceScope | ''; grade: string }

export function getCategories(area: ScenicArea): PlaceCategory[] {
  if (area.categories?.length) return area.categories
  const name = area.name_zh
  if (/博物|博览|博覽|美术馆|美術館|艺术馆|藝術館|纪念馆|紀念館|陈列馆|陳列館|展馆|展館|展览馆|展覽館|科技馆|科技館|科学馆|科學館/.test(name)) return ['museum']
  if (/园林|園林|庭园|庭園|公园|公園|湿地|濕地|乐园|樂園|动物园|動物園|水族馆|水族館|海洋世界/.test(name)) return ['park']
  if (/观景|觀景/.test(name)) return ['viewpoint']
  if (/寺|庙|廟|教堂/.test(name)) return ['religious']
  if (/古|宫|宮|陵|城|故居|遗址|遺址|塔|阁|閣|碑|祠|印社|广场|廣場/.test(name)) return ['culture']
  if (/湖|江|河|溪|涧|澗|潭|海|岛|島|泉|瀑/.test(name)) return ['water']
  if (/山|峰|岭|嶺|峡|峽|森林|草原|沟|溝/.test(name)) return ['mountain']
  return ['attraction']
}

export function getScope(area: ScenicArea): PlaceScope {
  return area.scope ?? (area.grade || getCategories(area).includes('park') ? 'site' : getCategories(area).includes('hiking') ? 'trail' : 'spot')
}

export function matchesGrade(area: ScenicArea, filter: string): boolean {
  return !filter || (filter === 'rated' ? Boolean(area.grade) : filter === 'unrated' ? !area.grade && !area.country_codes?.length : area.grade === filter)
}

// A place can have several categories, one scope and a grade. Encode each
// independently so one check can apply all three while scanning a search batch.
const bits = new Map<string, number>(
  [...PLACE_CATEGORIES, 'site', 'spot', 'trail', ...SCENIC_GRADES, 'rated', 'unrated'].map((key, i) => [key, 1 << i])
)

export function placeFilterMask(area: ScenicArea): number {
  let mask = bits.get(getScope(area))!
  for (const category of getCategories(area)) mask |= bits.get(category)!
  if (area.grade) mask |= bits.get(area.grade)! | bits.get('rated')!
  else if (matchesGrade(area, 'unrated')) mask |= bits.get('unrated')!
  return mask
}

export function selectedFilterMask({ category, scope, grade }: PlaceFilters): number {
  const bit = (value: string) => value ? bits.get(value) ?? -1 : 0
  return bit(category) | bit(scope) | bit(grade)
}
