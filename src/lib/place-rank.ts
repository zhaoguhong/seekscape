import { SCENIC_GRADES, type ScenicArea } from './place-types.ts'

export const featuredNames = ['西湖', '黄山', '九寨沟', '故宫', '张家界', '桂林漓江', '丽江古城', '鼓浪屿', '武夷山', '泰山', '峨眉山', '秦始皇兵马俑', '太平山', '大三巴', '日月潭', '台北101', '臺北101', '外滩', '外灘']
export const nameCollator = new Intl.Collator('zh-CN')

const cachedRanks = new WeakMap<ScenicArea, number>()
export function placeRank(area: ScenicArea): number {
  const previous = cachedRanks.get(area)
  if (previous !== undefined) return previous
  const curated = !area.source_id || ['wikidata', 'taiwan-tourism'].includes(area.source_id) || area.grade === '5A'
  const index = curated ? featuredNames.findIndex(name => area.grade === '5A' ? area.name_zh.startsWith(name) : area.name_zh === name) : -1
  const ratedRank = area.grade ? 100 + SCENIC_GRADES.indexOf(area.grade) * 15 : 200
  const rank = index < 0 ? ratedRank - Math.min(area.importance ?? (area.has_guide ? 15 : 0), 80) : index
  cachedRanks.set(area, rank)
  return rank
}

// Decorate once. Repeated Map lookups in a comparator cost millions of
// probes on the national catalog. Ties keep input order unless requested.
export function sortByRank(areas: ScenicArea[], rank: (area: ScenicArea) => number, tieById = false) {
  const rows = areas.map(area => ({ area, name: area.name_zh, rank: rank(area) }))
  rows.sort((a, b) => a.rank - b.rank || nameCollator.compare(a.name, b.name) ||
    (tieById ? a.area.slug.localeCompare(b.area.slug) : 0))
  return rows.map(row => row.area)
}

export function sortAreas(areas: ScenicArea[]): ScenicArea[] {
  return sortByRank(areas, placeRank)
}
