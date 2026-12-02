import { REGIONS } from '../src/lib/regions.ts'
import { lstat, readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { lookupShardCount, cityParts } from '../src/lib/local-catalog.ts'
import assert from 'node:assert/strict'

const root = path.resolve('dist')
async function walk(directory) {
  for (const name of await readdir(directory)) {
    const file = path.join(directory, name)
    const stat = await lstat(file)
    assert(!stat.isSymbolicLink(), `Symlink: ${file}`)
    assert(!name.startsWith('.') && !['src', 'node_modules', 'data-records'].includes(name), `Private path: ${file}`)
    assert(!/\.(?:pem|key|sh|map|zip)$/i.test(name), `Unexpected public file: ${file}`)
    if (stat.isDirectory()) await walk(file)
  }
}
await walk(root)
const html = await readFile(path.join(root, 'index.html'), 'utf8')
for (const match of html.matchAll(/(?:src|href)="(\/[^"?#]+)(?:[?#][^"]*)?"/g)) {
  assert((await lstat(path.join(root, match[1]))).isFile(), `Missing asset: ${match[1]}`)
}
const directory = JSON.parse(await readFile(path.join(root, 'data/theme-directory.json'), 'utf8'))
assert(directory.themes.length > 0, 'Empty theme directory')
for (const file of ['catalog-seed', 'theme-directory', 'theme-memberships', ...directory.themes.map(theme => 'theme-notes/' + theme.id)]) {
  for (const ext of ['.json', '.json.gz']) {
    const asset = path.join(root, 'data', file + ext)
    assert((await lstat(asset)).size > 0, `Empty asset: ${asset}`)
  }
}
const local = JSON.parse(await readFile(path.join(root, 'data/local/v2/directory.json'), 'utf8'))
const cities = Object.values(local.regions).flat()
assert.deepEqual(Object.keys(local.regions).sort(), [...REGIONS.map(r => r.id), 'world'].sort())
assert.equal(cities.reduce((n, item) => n + item.count, 0), local.metadata.totalCount)
const lookupFiles = Array.from({length:lookupShardCount}, (_,i) => ['ids','names'].map(kind => ({file:'local/v2/'+kind+'-'+i+'.json'}))).flat()
for (const { file } of [...cities.flatMap(cityParts), ...local.spatial.map(file => ({file})), ...lookupFiles]) {
  for (const suffix of ['', '.gz']) assert((await lstat(path.join(root, 'data', file + suffix))).size > 0)
}
const legacy = JSON.parse(await readFile(path.join(root,'data/local/v1/directory.json'),'utf8'))
for (const city of Object.values(legacy.regions).flat()) {
  assert((await lstat(path.join(root, 'data', city.file + '.gz'))).size > 0)
}
for(let n = 0; n < 128; n++) for(const kind of ['ids','names']) {
  assert((await lstat(path.join(root, 'data', `local/v1/${kind}-${n}.json.gz`))).size > 0)
}
console.log('构建目录与首页资源检查通过。')
