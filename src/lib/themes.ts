import { countryLabels, placeRegion, shortProvince } from './regions.ts'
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

export interface ThemeGuide {
  themeId: string
  name: Text
  terms: string[]
}
// The published notes stay bilingual pairs. Search can attach a planner's
// labels to individual notes without changing the directory or visible prose.
export type ThemeText = Record<string, [string, string, guides?: ThemeGuide[]]>
export function isWideTheme(theme: Theme) { return theme.scope === 'world' || theme.scope === 'national' }

const interests: Partial<Record<Topic, string[]>> = {
  museum: ['看展', '逛展', '逛博物馆', 'museum'],
  mountain: ['爬山', '登山', 'mountains'],
  hiking: ['徒步', '远足', 'hiking'],
  coast: ['看海', '海边', '海岛', 'seaside'],
  garden: ['逛园林', '园林', 'garden'],
  town: ['逛古镇', '古镇', '古城'],
  water: ['看水', '湖泊', '江河'],
}
const topicNames = new Map((Object.keys(TOPICS) as Topic[]).flatMap(topic =>
  [...Object.values(TOPICS[topic]), ...(interests[topic] ?? [])].map(name => [normalizeSearch(name), topic] as const)))

export function searchInterest(query: string) {
  return topicNames.get(normalizeSearch(query))
}

interface ThemeWords {
  titles: string[]
  aliases: string[]
  words: string[]
  local: Set<string>
  places: { id: string; names: string[]; locations: string[] }[]
}
const searchCache = new WeakMap<Theme, ThemeWords>()
const descriptionCache = new WeakMap<ThemeText, Map<string, string>>()

export function themeLocations(p: ScenicArea) {
  return [...new Set([p.city_zh, p.city_zh.replace(/市$/, ''), p.city_en ?? '', p.province_zh,
    shortProvince(p.province_zh), p.province_en, ...countryLabels(p.country_codes, 'zh'),
    ...countryLabels(p.country_codes, 'en')].map(normalizeSearch).filter(Boolean))]
}

function searchableWords(theme: Theme, atlas: ThemeAtlas) {
  const previous = searchCache.get(theme)
  if (previous) return previous
  const titles = Object.values(theme.name).map(normalizeSearch)
  const aliases = (theme.aliases ?? []).map(normalizeSearch)
  const labels = [...titles, ...aliases, ...theme.topics.flatMap(key =>
    [...Object.values(TOPICS[key]), ...(interests[key] ?? [])].map(normalizeSearch))]
  const words = new Set(labels)
  const local = new Set<string>()
  const places = theme.members.map(id => {
    const p = atlas.places[id]
    const names = [p.name_zh, p.name_en, p.pinyin, ...(p.aliases ?? [])].map(normalizeSearch).filter(Boolean)
    const locations = themeLocations(p)
    for (const name of names) words.add(name)
    for (const location of locations) {
      words.add(location)
      if (!local.has(location)) for (const label of labels) words.add(location + label)
      local.add(location)
    }
    return { id, names, locations }
  })
  const data = { titles, aliases, words: [...words], local, places }
  searchCache.set(theme, data)
  return data
}

function normalizedNotes(text: ThemeText, slug: string) {
  let cache = descriptionCache.get(text)
  if (!cache) { cache = new Map(); descriptionCache.set(text, cache) }
  let value = cache.get(slug)
  if (value === undefined) {
    const note = text[slug]
    value = note ? normalizeSearch(note[0] + '\0' + note[1]) : ''
    cache.set(slug, value)
  }
  return value
}

export interface ThemeHit {
  theme: Theme
  kind: 'title' | 'alias' | 'interest' | 'member' | 'related' | 'text'
  members: string[]
  guide?: Text
}

// A location qualifier and its match must belong to the same member. A
// cross-province theme can mention many cities with different things to see.
function matchingMembers(data: ThemeWords, themeId: string, term: string, text?: ThemeText) {
  const names: string[] = [], notes: string[] = [], choices: string[] = []
  let guide: Text | undefined
  for (const place of data.places) {
    const terms = [term]
    for (const location of place.locations) {
      if (term.startsWith(location) && term.length > location.length) terms.push(term.slice(location.length))
      if (term.endsWith(location) && term.length > location.length) terms.push(term.slice(0, -location.length))
    }
    if (terms.some(word => place.names.includes(word))) names.push(place.id)
    else if (text) {
      const match = text[place.id]?.[2]?.find(item => item.themeId === themeId && (
        terms.some(word => item.terms.includes(word)) ||
        place.locations.some(location => term.endsWith('in' + location) && item.terms.includes(term.slice(0, -location.length - 2)))
      ))
      if (match) {
        choices.push(place.id)
        guide = match.name
      } else if (terms.some(word => word.length >= 2 && normalizedNotes(text, place.id).includes(word))) notes.push(place.id)
    }
  }
  return { names, notes, choices, guide }
}

export function searchThemes(atlas: ThemeAtlas, query: string, region: string, scope: string, topic = '', text?: ThemeText) {
  const terms = query.trim().split(/\s+/).map(normalizeSearch).filter(Boolean)
  const term = terms.join('')
  const interest = topicNames.get(term)
  const hits: (ThemeHit & { rank: number })[] = []
  for (const theme of atlas.themes) {
    if (scope && scope !== theme.scope) continue
    if (topic && !theme.topics.some(key => key === topic)) continue
    if (region && !regionIds(theme, atlas).includes(region)) continue
    const wide = Number(isWideTheme(theme))
    if (!term) {
      hits.push({ theme, kind: 'related', members: [], rank: region ? wide : 0 })
      continue
    }
    const data = searchableWords(theme, atlas)
    if (data.titles.includes(term)) hits.push({ theme, kind: 'title', members: [], rank: 0 })
    else if (data.aliases.includes(term)) hits.push({ theme, kind: 'alias', members: [], rank: 1 })
    else if (interest && theme.topics.includes(interest)) hits.push({ theme, kind: 'interest', members: [], rank: 2 })
    else {
      const local = data.local.has(term)
      const { names, notes, choices, guide } = matchingMembers(data, theme.id, term, !local && !interest ? text : undefined)
      if (names.length) hits.push({ theme, kind: 'member', members: names, rank: 3 })
      else if (choices.length) {
        const members = region ? choices.filter(id => placeRegion(atlas.places[id])?.id === region) : choices
        if (members.length) hits.push({ theme, kind: 'text', members, guide, rank: 4 })
      } else if (terms.every(word => data.words.some(value => value.includes(word)))) {
        const rank = local ? (theme.scope === 'city' ? 4 : 5) + wide :
          data.titles.some(name => name.includes(term)) ? 4 : 6
        hits.push({ theme, kind: 'related', members: [], rank })
      } else if (notes.length) hits.push({ theme, kind: 'text', members: notes, rank: 7 })
    }
  }
  return hits.sort((a, b) => a.rank - b.rank ||
    (region ? Number(isWideTheme(a.theme)) - Number(isWideTheme(b.theme)) : 0))
}

export function findThemes(atlas: ThemeAtlas, query: string, region: string, scope: string, topic = '') {
  return searchThemes(atlas, query, region, scope, topic).map(hit => hit.theme)
}
