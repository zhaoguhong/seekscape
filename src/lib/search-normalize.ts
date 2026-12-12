import type { ScenicArea } from './place-types.ts'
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

export function normalizedPlaceNames(area: ScenicArea) {
  // Separators prevent accidental matches across independent names/fields.
  // Most English transliterations are the same ASCII pinyin with title
  // casing. Avoid storing a second copy without dropping distinct spellings.
  const duplicate = area.name_en.length === area.pinyin.length && /^[a-zA-Z ]*$/.test(area.name_en) &&
    area.name_en.toLocaleLowerCase() === area.pinyin
  const extra = area.aliases?.length ? area.aliases.join('\0') + '\0' : ''
  return normalizeSearch(`\0${area.name_zh}\0${area.name_en}\0${duplicate ? '' : area.pinyin + '\0'}${extra}`)
}
