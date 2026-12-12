// Run from the repository root. An optional code directory lets the old
// and new implementations share the exact same restored public/data bytes.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const queries = [
  '杭州西湖', '蘇州博物館西館', 'Hangzhou West Lake', '苏州博物馆西馆',
  'hangzhouxihu', 'suzhoubowuguanxiguan', 'Paris', '法国', '伊瓜苏',
  'Eiffel Tower', '公园', 'unknown-no-such-location',
]

function median(values) {
  const sorted = [...values].sort((a, b) => a - b)
  const half = Math.floor(sorted.length / 2)
  return ((sorted[half] + sorted[sorted.length - 1 - half]) / 2).toFixed(2)
}

function summarize(file) {
  const runs = readFileSync(file, 'utf8').trim().split('\n').map(line => JSON.parse(line))
  const metrics = ['prepareMs', 'prepareMiB', 'warmMiB', 'firstMs', 'warmMs']
  const totals = Object.fromEntries(metrics.map(key => [key, median(runs.map(run => run[key]))]))
  console.log(file, runs.length, totals)
  for (const [index, term] of queries.entries()) {
    const samples = runs.map(run => run.warm[index])
    for (const row of samples) {
      assert.equal(row.term, term)
      assert.equal(row.count, samples[0].count)
      assert.equal(row.top, samples[0].top)
    }
    console.log(term, median(samples.map(row => row.cpuMs)), samples[0].count, samples[0].top ?? '—')
  }
}

if (process.argv[2] === '--summary') {
  for (const file of process.argv.slice(3)) summarize(file)
  process.exit(0)
}

assert(global.gc, 'Use node --expose-gc')
const project = process.argv[2] || process.cwd()
const load = path => import(pathToFileURL(resolve(project, path + '.ts')).href)
const { readCatalogInputs } = await load('scripts/lib/startup-assets')
const { matchesSearch, sortSearchResults, prepareSearchIndex, searchPlaces } = await load('src/lib/scenic')
const { visibleInDiscovery } = await load('src/lib/discovery')
const { createCatalogLookup } = await load('src/lib/catalog-lookup')
const { places } = await readCatalogInputs('public/data')
const lookup = createCatalogLookup(places)

function cpu(start) {
  const { user, system } = process.threadCpuUsage(start)
  return (user + system) / 1000
}

function heap() {
  global.gc()
  return process.memoryUsage().heapUsed / (1024 * 1024)
}

const initial = heap()
const start = process.threadCpuUsage()
for (let offset = 0; offset < places.length; offset += 750) prepareSearchIndex(places.slice(offset, offset + 750))
const prepareMs = cpu(start)
const prepareMiB = heap() - initial

function run(term) {
  const started = process.threadCpuUsage()
  const matched = searchPlaces ? searchPlaces(places, term) : places.filter(p => matchesSearch(p, term))
  const sorted = sortSearchResults(matched.filter(p => visibleInDiscovery(p, 'travel', term)), term)
  return { term, cpuMs: cpu(started), count: sorted.length, top: sorted[0]?.slug }
}

const first = queries.map(run)
const warmMiB = heap() - initial
const warm = queries.map(run)
assert.equal(lookup.byId.size, places.length)
const total = rows => rows.reduce((sum, row) => sum + row.cpuMs, 0)
console.log(JSON.stringify({
  node: process.version, count: places.length, prepareMs, prepareMiB, warmMiB,
  firstMs: total(first), warmMs: total(warm), first, warm,
}))
