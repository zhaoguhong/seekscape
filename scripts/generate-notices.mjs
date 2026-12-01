import assert from 'node:assert/strict'
import { readFile, readdir, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = fileURLToPath(new URL('../', import.meta.url))
const lock = JSON.parse(await readFile(path.join(root, 'package-lock.json'), 'utf8'))
const output = path.join(root, 'public/THIRD-PARTY-NOTICES.txt')
const entries = Object.entries(lock.packages).filter(([directory, metadata]) => directory && !metadata.dev)
entries.sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0)
const sections = [
  'Seekscape third-party software notices',
  'Generated from package-lock.json and installed production dependency packages.\nIncludes their transitive packages and type declarations. Data licenses are listed separately in data/ and NOTICE.md.\nRegenerate offline with: npm run licenses:generate\n',
]

for (const [directory, locked] of entries) {
  const folder = path.join(root, directory)
  const pkg = JSON.parse(await readFile(path.join(folder, 'package.json'), 'utf8'))
  assert.equal(pkg.version, locked.version, `Run npm ci: ${directory} differs from the lockfile`)
  const names = (await readdir(folder)).filter(name => /^(licen[cs]e|copying|notice)(?:$|[.-])/i.test(name)).sort()
  const texts = []
  for (const name of names) texts.push(`${name}\n\n${(await readFile(path.join(folder, name), 'utf8')).trim()}`)
  if (pkg.name === 'opencc-js') {
    texts.push(await readFile(path.join(folder, 'THIRD_PARTY_LICENSES.md'), 'utf8'))
  }
  // murmurhash-js 1.0.0 publishes its complete MIT grant in its README.
  if (!texts.length && pkg.name === 'murmurhash-js' && pkg.version === '1.0.0') {
    const readme = await readFile(path.join(folder, 'README.md'), 'utf8')
    const start = readme.indexOf('## License (MIT)')
    assert(start >= 0, 'Missing murmurhash-js license section')
    texts.push(`README.md (license section)\n\n${readme.slice(start).trim()}`)
  }
  assert(texts.length, `No full license text found for ${pkg.name}; review before distributing`)
  const license = typeof pkg.license === 'string' ? pkg.license : JSON.stringify(pkg.license ?? 'See included text')
  sections.push(`================================================================================\n${pkg.name}@${pkg.version}\nDeclared license: ${license}\nPackage: ${directory}\n\n${texts.join('\n\n')}`)
}

const result = `${sections.join('\n\n')}\n`
if (process.argv.includes('--check')) {
  assert.equal(await readFile(output, 'utf8'), result, 'Dependency notices are stale; run npm run licenses:generate')
  console.log(`依赖许可声明检查通过（${entries.length} 个软件包）。`)
} else {
  await writeFile(output, result)
  console.log(`已生成依赖许可声明（${entries.length} 个软件包）。`)
}
