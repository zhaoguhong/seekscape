import type { ScenicArea } from './place-types.ts'
import { shortCity, shortProvince } from './regions.ts'
import traditionalCharacters from 'opencc-js/dict/TSCharacters'

function createFolder() {
  const simplified = new Map(traditionalCharacters.split('|').map(pair => {
    const [from, to] = pair.split(' ')
    return [from, to] as const
  }))
  const traditional = new RegExp('[' + [...simplified.keys()].join('') + ']', 'gu')
  return (value: string) => value.replace(traditional, char => simplified.get(char)!)
}
let fold: ReturnType<typeof createFolder> | undefined

export function normalizeSearchSpelling(value: string): string {
  return value.normalize('NFKC').toLocaleLowerCase().replace(/[\s·—\-_'’]/g, '')
}

export function normalizeSearch(value: string): string {
  const spelling = normalizeSearchSpelling(value)
  if (!/[^\x00-\x7f]/.test(spelling)) return spelling
  return (fold ??= createFolder())(spelling)
}

// A literal continuation of the title after a recorded location, e.g.
// 迪士尼乐园 in 上海迪士尼乐园. A prefix match here is never an exact alias.
export function titleAfterLocation(area: ScenicArea) {
  if (area.country_codes?.length || area.name_zh.length < 5) return
  const name = normalizeSearch(area.name_zh)
  for (const raw of [area.city_zh, area.province_zh, shortCity(area.city_zh), shortProvince(area.province_zh)]) {
    if (raw.length < 2 || raw.length + 3 > name.length) continue
    const prefix = normalizeSearch(raw)
    if (name.startsWith(prefix)) return name.slice(prefix.length)
  }
}

// A rated entry may carry the larger designation in parentheses. Index the
// title preceding it, never the other places listed inside the parentheses.
// These forms are for lookup only and leave names, IDs and ratings intact.
export function getSiteSearchNames(area: ScenicArea): string[] {
  const forms: string[] = []
  const name = area.name_zh
  if (area.grade) {
    const title = name.replace(/[（(].*[）)]$/, '')
    if (title !== name && title.length >= 2) {
      forms.push(title)
      // Two entries can share an English title (Badaling and Mutianyu
      // Great Wall). Only index the section confirmed by this row's pinyin.
      const joint = area.name_en.match(/^(\w+) and (\w+) (.+)$/)
      const section = joint?.slice(1, 3).find(part => normalizeSearch(area.pinyin).startsWith(normalizeSearch(part)))
      if (section && joint) forms.push(section, section + ' ' + joint[3])
    }
    const stem = title.replace(/(?:旅游风景|旅游景|风景名胜|风景|旅游|景)区$/, '')
    if (stem !== title && stem.length >= 2) {
      forms.push(stem)
      if (stem + '景区' !== title) forms.push(stem + '景区')
      if (title.endsWith('风景名胜区')) forms.push(stem + '风景区')
    }
  }
  // Accept only an explicit abbreviation immediately following the venue's
  // own name. Later sentences can describe a different branch or institution.
  if (area.description_sources?.zh && area.description_zh?.startsWith(name)) {
    const short = area.description_zh.slice(name.length).match(/^[（，]简称([\u4e00-\u9fff、]{2,12})[），]/)?.[1]
    if (short) {
      forms.push(...short.split(/[、或]/).filter(s => s.length >= 2))
      // Allow 大熊猫基地 as well as the recorded shorter form 熊猫基地.
      const compact = name.replace(/繁育研究基地$/, '基地')
      if (compact !== name && compact.endsWith(short)) forms.push(compact)
    }
  }
  return forms.filter(form => form !== name && !area.aliases?.includes(form))
}

// A regional name can sit just after the institutional prefix, as in
// National Taiwan Museum. Index only the literal, location-qualified
// remainder. Never change the displayed name or the source's aliases.
export function regionalNameForms(area: ScenicArea) {
  const zh = area.name_zh.match(/^[国國省市县縣]立(.{3,})$/)?.[1]
  const en = area.name_en.match(/^National (.+)$/i)?.[1]
  if ((!zh && !en && !area.grade && !area.description_zh) || area.country_codes?.length) return
  const forms = getSiteSearchNames(area)
  if (zh && [shortProvince(area.province_zh), area.city_zh.replace(/市$/, '')].some(name =>
    name && normalizeSearch(zh).startsWith(normalizeSearch(name)))) forms.push(zh)
  if (en && [area.province_en, area.city_en].some(name =>
    name && en.toLowerCase().startsWith(name.toLowerCase() + ' '))) forms.push(en)
  return forms.length ? forms : undefined
}

export function normalizedPlaceNames(area: ScenicArea) {
  // Separators prevent accidental matches across independent names/fields.
  // Most English transliterations are the same ASCII pinyin with title
  // casing. Avoid storing a second copy without dropping distinct spellings.
  const duplicate = area.name_en.length === area.pinyin.length && /^[a-zA-Z ]*$/.test(area.name_en) &&
    area.name_en.toLocaleLowerCase() === area.pinyin
  const extra = area.aliases?.length ? area.aliases.join('\0') + '\0' : ''
  const regional = regionalNameForms(area)
  return normalizeSearch(`\0${area.name_zh}\0${area.name_en}\0${duplicate ? '' : area.pinyin + '\0'}${extra}${regional ? regional.join('\0') + '\0' : ''}`)
}
