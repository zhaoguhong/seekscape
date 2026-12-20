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
const project = process.argv[2] === '--filters' ? process.cwd() : process.argv[2] || process.cwd()
const load = path => import(pathToFileURL(resolve(project, path + '.ts')).href)
const { readCatalogInputs } = await load('scripts/lib/startup-assets')
const { appendSearchBatch, matchesSearch, sortSearchResults, prepareSearchIndex, searchPlaces } = await load('src/lib/scenic')
const { visibleInDiscovery } = await load('src/lib/discovery')
const { createCatalogLookup } = await load('src/lib/catalog-lookup')
const { places: source } = await readCatalogInputs('public/data')
const lookup = createCatalogLookup(source)
const places = appendSearchBatch ? [] : source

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
for (let offset = 0; offset < source.length; offset += 750) {
  const rows = source.slice(offset, offset + 750)
  if (appendSearchBatch) appendSearchBatch(places, rows)
  else prepareSearchIndex(rows)
}
const prepareMs = cpu(start)
const prepareMiB = heap() - initial

if (process.argv[2] === '--filters') {
  const { matchesExplorerFilters, filterExplorerAreas } = await load('src/lib/explorer-results')
  const { emptyExplorerSnapshot } = await load('src/lib/navigation')
  const { emptySavedPlans } = await load('src/lib/saved-plans')
  const base = { ...emptyExplorerSnapshot('explore'), favorites: new Set(), plans: emptySavedPlans() }
  const terms = ['', '杭州西湖', '北京', '公园', 'hangzhouxihu', '山', '西湖 杭州', '法国', 'unknown search']
  const cases = [{ category: 'park' }, { scope: 'spot' }, { grade: 'rated' }, { grade: 'unrated' },
    { category: 'museum', scope: 'site' }, { category: 'water', grade: '5A' }]
  const methods = {
    scan: (filters, term) => places.filter(place => matchesExplorerFilters(place, filters, term)),
    indexed: (filters, term) => filterExplorerAreas(places, filters, term),
  }
  function sample(method, filters) {
    return terms.map(term => {
      const started = process.threadCpuUsage()
      const result = methods[method](filters, term)
      return { ms: cpu(started), ids: result.map(place => place.slug) }
    })
  }
  for (const options of cases) {
    const filters = { ...base, ...options }
    const samples = { scan: [], indexed: [] }
    for (let round = 0; round < 3; round++) {
      const order = round % 2 ? ['indexed', 'scan'] : ['scan', 'indexed']
      const runs = order.map(method => {
        const rows = sample(method, filters)
        samples[method].push([rows[0].ms, rows.slice(1).reduce((sum, row) => sum + row.ms, 0)])
        return rows.map(row => row.ids)
      })
      assert.deepEqual(runs[1], runs[0], 'Returned order changed for ' + JSON.stringify(options))
    }
    const result = Object.fromEntries(Object.entries(samples).map(([method, rows]) => [method, {
      emptyMs: median(rows.map(row => row[0])), queriesMs: median(rows.map(row => row[1])),
    }]))
    console.log(JSON.stringify({ count: places.length, terms: terms.length - 1, filters: options, ...result }))
  }
} else {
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
}
