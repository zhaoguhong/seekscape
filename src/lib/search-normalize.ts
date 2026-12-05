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
