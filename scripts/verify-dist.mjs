import { verifyPublishedIds } from './lib/published-ids.ts'
import { gunzipSync } from 'node:zlib'
import { REGIONS } from '../src/lib/regions.ts'
import { lstat, readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { lookupShardCount, cityParts, unpackPlaces } from '../src/lib/local-catalog.ts'
import assert from 'node:assert/strict'

const root = path.resolve(process.argv[2] ?? 'dist')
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
const base = process.env.SEEKSCAPE_BASE || '/'
assert(base.startsWith('/') && base.endsWith('/'))
for (const match of html.matchAll(/(?:src|href)="(\/[^"?#]+)(?:[?#][^"]*)?"/g)) {
  const pathname = match[1]
  assert(pathname.startsWith(base), `Link outside base: ${pathname}`)
  const target = path.join(root, pathname.slice(base.length), pathname.endsWith('/') ? 'index.html' : '')
  assert((await lstat(target)).isFile(), `Missing target: ${pathname}`)
}
const directory = JSON.parse(await readFile(path.join(root, 'data/theme-directory.json'), 'utf8'))
assert(directory.themes.length > 0, 'Empty theme directory')
assert(html.indexOf('charset=') >= 0 && html.indexOf('charset=') < html.indexOf('modulepreload'))
for (const theme of directory.themes) {
  const target = 'themes/' + theme.id + '/'
  const page = await readFile(path.join(root, target, 'index.html'), 'utf8')
  assert(page.includes('property="og:title"') && page.includes('<noscript>') && html.includes('href="' + base + target + '"'), target)
  if (process.env.SEEKSCAPE_PUBLIC_ORIGIN) {
    const url = new URL(base + target, process.env.SEEKSCAPE_PUBLIC_ORIGIN).href
    assert(page.includes('rel="canonical" href="' + url + '"'), url)
  }
}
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
// A stale lookup may still address any of the original four empty-city files.
const municipalReview = JSON.parse(await readFile('scripts/data/municipal-city-review.json', 'utf8'))
for (const region of Object.keys(municipalReview.municipalities)) {
  const previous = municipalReview.records.filter(row => row.region === region).map(row => row.slug)
  const file = path.join(root, 'data/local/v2', region + '-1.json')
  const plain = await readFile(file)
  assert.deepEqual(gunzipSync(await readFile(file + '.gz')), plain)
  const available = new Set(unpackPlaces(JSON.parse(plain)).map(row => row.slug))
  assert(previous.every(slug => available.has(slug)), 'Missing former city-shard member in ' + region)
}
const publishedIds = []
for (let n = 0; n < lookupShardCount; n++) {
  const shard = JSON.parse(await readFile(path.join(root, 'data/local/v2/ids-' + n + '.json'), 'utf8'))
  publishedIds.push(...Object.keys(shard))
}
assert.equal(publishedIds.length, local.metadata.totalCount)
await verifyPublishedIds(publishedIds)
for (const name of await readdir('data-snapshot/static')) {
  if (name.endsWith('.txt')) assert.deepEqual(await readFile(path.join(root, 'data', name)), await readFile(path.join('data-snapshot/static', name)))
}
assert.equal(await readFile(path.join(root, 'THIRD-PARTY-NOTICES.txt'), 'utf8'), await readFile('public/THIRD-PARTY-NOTICES.txt', 'utf8'))
for (const name of ['osm-places.json.gz', 'ratings-catalog.json', ...REGIONS.map(r => 'osm-details/' + r.id + '.json.gz')])
  assert((await lstat(path.join(root, 'data', name))).size > 0, name)
for (const name of await readdir(path.join(root, 'assets'))) {
  if (!/\.(css|js)$/.test(name)) continue
  const file = path.join(root, 'assets', name)
  assert.deepEqual(gunzipSync(await readFile(file + '.gz')), await readFile(file), name)
}
const legacy = JSON.parse(await readFile(path.join(root,'data/local/v1/directory.json'),'utf8'))
for (const city of Object.values(legacy.regions).flat()) {
  assert((await lstat(path.join(root, 'data', city.file + '.gz'))).size > 0)
}
for(let n = 0; n < 128; n++) for(const kind of ['ids','names']) {
  assert((await lstat(path.join(root, 'data', `local/v1/${kind}-${n}.json.gz`))).size > 0)
}
console.log('构建目录与首页资源检查通过。')
