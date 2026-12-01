import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'

// Hash published bytes, including compressed alternatives and regional details.
// Names are part of the identity; timestamps and directory ordering are not.
// Streaming avoids loading the national catalog into the build process at once.
const derivedRules = [
  '../../package-lock.json', '../data/published-city-slots.json', './startup-assets.ts', '../../src/lib/catalog-assembly.ts', '../../src/lib/local-catalog.ts',
  '../../src/lib/scenic.ts', '../../src/lib/discovery.ts', '../../src/lib/regions.ts',
]
export async function dataVersion(directory: string, rules = derivedRules.map(file => new URL(file, import.meta.url))): Promise<string> {
  const version = createHash('sha256')
  async function visit(relative = ''): Promise<void> {
    const entries = await readdir(join(directory, relative), { withFileTypes: true })
    entries.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)
    for (const entry of entries) {
      const name = relative ? `${relative}/${entry.name}` : entry.name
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
