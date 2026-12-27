import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'

// Hash published bytes, including compressed alternatives and regional details.
// Names are part of the identity; timestamps and directory ordering are not.
// Streaming avoids loading the national catalog into the build process at once.
const derivedRules = [
  '../../src/lib/rating-subject.ts', '../../src/lib/catalog-validation.ts', '../data/rating-subject-holds.json',
  '../../src/lib/search-normalize.ts', '../data/published-city-slots.json', '../data/municipal-city-review.json', '../data/municipal-city-followup.json',
  '../../src/lib/suggest-index.ts', '../../src/lib/city-coverage.ts', '../../src/lib/place-activity.ts',
  '../../src/lib/beaches.ts', '../../data-snapshot/static/coast-search-audit.json',
  './guide-results.ts', '../../src/lib/theme-choice-search.ts', '../../src/lib/theme-choices.ts', '../../src/lib/themes.ts',
  './interest-examples.ts', '../../src/lib/nearby-discovery.ts', '../../src/data/outing-groups.json',
  '../data/city-gaps.json', '../data/coordinate-followup.json', './startup-assets.ts', '../../src/lib/catalog-assembly.ts', '../../src/lib/local-catalog.ts',
  '../../src/lib/place-types.ts', '../../src/lib/place-filters.ts', '../../src/lib/place-rank.ts', '../../src/lib/geo.ts', '../../src/lib/scenic.ts', '../../src/lib/discovery.ts', '../../src/lib/regions.ts',
]
export function dictionaryVersions(packages: Record<string, {version?: string}>) {
  return ['opencc-js', 'pinyin-pro'].map(name => {
    const version = packages['node_modules/' + name]?.version
    if (!version) throw Error('Missing data dependency ' + name)
    return name + '@' + version
  }).join('|')
}
export async function dataVersion(directory: string, rules = derivedRules.map(file => new URL(file, import.meta.url))): Promise<string> {
  const version = createHash('sha256')
  const lock = JSON.parse(await readFile(new URL('../../package-lock.json', import.meta.url), 'utf8'))
  version.update(dictionaryVersions(lock.packages)).update('\0')
  async function visit(relative = ''): Promise<void> {
    const entries = await readdir(join(directory, relative), { withFileTypes: true })
    entries.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)
    for (const entry of entries) {
      const name = relative ? `${relative}/${entry.name}` : entry.name
      if (/(?:-audit|-deduplication|^ratings-catalog)\.json(?:\.gz)?$/.test(entry.name)) continue
      if (entry.isDirectory()) await visit(name)
      else if (entry.isFile() && /\.json(?:\.gz)?$/.test(entry.name)) {
        const file = createHash('sha256')
        for await (const chunk of createReadStream(join(directory, name))) file.update(chunk)
        version.update(JSON.stringify(name)).update('\0').update(file.digest('hex')).update('\0')
      }
    }
  }
  for (const file of rules) version.update(await readFile(file)).update('\0')
  await visit()
  return version.digest('hex')
}
