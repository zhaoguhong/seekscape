import { countryLabels, placeRegion } from './regions.ts'
import { normalizeSearch, type ScenicArea } from './scenic.ts'
import type { Language } from './i18n.ts'

type Text = Record<Language, string>
export const TOPICS = {
  hiking: { zh: '远足步道', en: 'Hiking trails' },
  town: { zh: '古镇古城', en: 'Historic towns' },
  mountain: { zh: '山岳峡谷', en: 'Mountains & gorges' },
  water: { zh: '江河湖泊', en: 'Rivers & lakes' },
  garden: { zh: '园林庭院', en: 'Gardens' },
  faith: { zh: '寺观与信仰', en: 'Sacred places' },
  architecture: { zh: '古建与地标', en: 'Architecture' },
  archaeology: { zh: '考古遗址', en: 'Archaeology' },
  museum: { zh: '博物馆', en: 'Museums' },
  literature: { zh: '文学与书院', en: 'Literature & learning' },
  art: { zh: '艺术与戏曲', en: 'Art & performance' },
  craft: { zh: '传统工艺', en: 'Craft traditions' },
  engineering: { zh: '工程与交通', en: 'Engineering & transport' },
  trade: { zh: '商贸与丝路', en: 'Trade & Silk Roads' },
  science: { zh: '天文与科技', en: 'Science & astronomy' },
  industry: { zh: '工业遗产', en: 'Industrial heritage' },
  farming: { zh: '农田与茶乡', en: 'Agricultural landscapes' },
  geology: { zh: '地质奇观', en: 'Geology' },
  ecology: { zh: '生态与湿地', en: 'Ecology & wetlands' },
  coast: { zh: '海岸与岛屿', en: 'Coasts & islands' },
} as const
export type Topic = keyof typeof TOPICS
export interface Theme {
  id: string
  name: Text
  description: Text
  scope: 'world' | 'national' | 'region' | 'city'
  kind: 'documented' | 'editorial'
  topics: Topic[]
  aliases?: string[]
  members: string[]
  source?: string
}
export type ThemeMembership = Pick<Theme, 'id' | 'name' | 'members' | 'source'>
export type ThemeMemberNote = Pick<ScenicArea, 'name_zh' | 'name_en' | 'description_zh' | 'description_en' | 'guide_links'>

export interface ThemeAtlas {
  discoveryMembers?: string[]
  themes: Theme[]
  places: Record<string, ScenicArea>
}

export function themeRoute(url: URL) {
  return { themeId: url.searchParams.get('theme') ?? '', member: url.searchParams.get('member') ?? '' }
}

export function usesExplorer(url: URL) {
  return !url.searchParams.has('theme') && ['view', 'q', 'place', 'region', 'city', 'type', 'grade', 'scope'].some(key => url.searchParams.has(key))
}

export function regionIds(theme: Theme, atlas: ThemeAtlas) {
  return [...new Set(theme.members.map(id => placeRegion(atlas.places[id])!.id))]
}

const searchCache = new WeakMap<ThemeAtlas, Map<Theme, string[]>>()

function searchableWords(theme: Theme, atlas: ThemeAtlas) {
  let cache = searchCache.get(atlas)
  if (!cache) { cache = new Map(); searchCache.set(atlas, cache) }
  const previous = cache.get(theme)
  if (previous) return previous
  const labels = [...Object.values(theme.name), ...(theme.aliases ?? []),
    ...theme.topics.flatMap(key => Object.values(TOPICS[key]))].map(normalizeSearch)
  const words = new Set(labels)
  for (const id of theme.members) {
    const p = atlas.places[id]
    for (const name of [p.name_zh, p.name_en, p.pinyin, p.city_zh, p.city_en ?? '', p.province_zh, p.province_en, ...(p.aliases ?? []), ...countryLabels(p.country_codes, 'zh'), ...countryLabels(p.country_codes, 'en')]) words.add(normalizeSearch(name))
    for (const location of [p.city_zh.replace(/市$/, ''), p.province_zh.replace(/特别行政区|维吾尔自治区|壮族自治区|回族自治区|自治区|省|市|特别行政區/g, '')]) {
      if (location) for (const label of labels) words.add(normalizeSearch(location) + label)
    }
  }
  const entries = [...words]
  cache.set(theme, entries)
  return entries
}

export function isWideTheme(theme: Theme) { return theme.scope === 'world' || theme.scope === 'national' }

export function findThemes(atlas: ThemeAtlas, query: string, region: string, scope: string, topic = '') {
  const terms = query.trim().split(/\s+/).map(normalizeSearch).filter(Boolean)
  const results = atlas.themes.filter(theme => {
    if (scope && scope !== theme.scope) return false
    if (topic && !theme.topics.some(key => key === topic)) return false
    if (region && !regionIds(theme, atlas).includes(region)) return false
    if (!terms.length) return true
    const words = searchableWords(theme, atlas)
    return terms.every(term => words.some(word => word.includes(term)))
  })
  if (region) results.sort((a, b) => Number(isWideTheme(a)) - Number(isWideTheme(b)))
  return results
}
