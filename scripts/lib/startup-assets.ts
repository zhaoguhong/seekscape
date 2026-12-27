import { cachedCatalog, catalogBuildKey } from './catalog-build-cache.ts'
import { verifyPublishedIds } from './published-ids.ts'
import { validatePlace } from '../../src/lib/catalog-validation.ts'
import { writeThemePages } from './theme-pages.ts'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import cityReview from '../data/municipal-city-review.json' with { type: 'json' }
import cityFollowup from '../data/municipal-city-followup.json' with { type: 'json' }
import points from '../data/coordinate-followup.json' with { type: 'json' }
import publishedSlots from '../data/published-city-slots.json' with { type: 'json' }
import { gzipSync } from 'node:zlib'
import type { ThemeAtlas } from '../../src/lib/themes.ts'
import { assembleCatalog, withWorldCounts } from '../../src/lib/catalog-assembly.ts'
import { countTravelPlaces } from '../../src/lib/city-coverage.ts'
import { guideResults } from './guide-results.ts'
import { interestExamples } from './interest-examples.ts'
import { lookupShard, lookupShardCount, packPlaces, searchCard, spatialTile, type PlaceFile, type SpatialTile, type ExactNames, type LocalDirectory } from '../../src/lib/local-catalog.ts'
import { countryLabels, placeRegion, REGIONS, shortCity, shortProvince } from '../../src/lib/regions.ts'
import { regionalNameForms } from '../../src/lib/search-normalize.ts'
import { suggestionFile, suggestionNames, suggestionShard, suggestionShardCount } from '../../src/lib/suggest-index.ts'
import { getCategories, hasVerifiedPosition, normalizeSearchSpelling, normalizeSearch, type ScenicArea } from '../../src/lib/scenic.ts'
import type { Plugin } from 'vite'

const seedFiles = ['scenic-areas.json', 'open-places.json', 'enrichments.json', 'metadata.json', 'theme-atlas.json', 'world-places.json']
export async function createCatalogSeedAsset(directory: string) {
  const [base, extra, enrichments, metadata, atlas, world] = await Promise.all(seedFiles.map(async file => JSON.parse(await readFile(join(directory, file), 'utf8'))))
  // Plain place descriptions arrive with the city or national catalog. Theme introductions
  // have their own per-theme notes, so preloading ordinary prose here duplicates both paths.
  const preview = atlas.preview.map((place: ScenicArea) => {
    const { description_zh, description_en, description_sources, ...summary } = place
    return summary
  })
  const source = JSON.stringify({ base, extra, enrichments, world, metadata: withWorldCounts(metadata, world.length), preview })
  return { source, compressed: gzipSync(source, { level: 9 }) }
}

function packJson(value: unknown, previous?: {source: string; compressed: Buffer}) {
  const source = JSON.stringify(value)
  // Most unsplit cities have identical v1 and v2 bytes. Reuse only exact matches.
  if (previous?.source === source) return previous
  return { source, compressed: gzipSync(source, { level: 9 }) }
}

export async function createThemeAssets(directory: string) {
  const atlas: ThemeAtlas & { preview: ScenicArea[] } = JSON.parse(await readFile(join(directory, 'theme-atlas.json'), 'utf8'))
  // Short theme names do not necessarily reveal the type. For instance,
  // Hong Kong Trail has “island” in its Chinese name. Reuse the catalog
  // classification for the exact ID without copying any site designation.
  const records = await Promise.all(['scenic-areas', 'open-places', 'world-places'].map(async file =>
    JSON.parse(await readFile(join(directory, file + '.json'), 'utf8')) as ScenicArea[]))
  const catalog = new Map([...records.flat(), ...atlas.preview].map(row => [row.slug, row]))
  const summaries = Object.fromEntries(Object.entries(atlas.places).map(([id, place]) => {
    const { description_en, description_zh, guide_links, ...summary } = place
    const row = catalog.get(id)
    if (!row) throw Error('Missing catalog record for theme member ' + id)
    return [id, { ...summary, categories: getCategories(row) }]
  }))
  const discoveryMembers = Object.values(atlas.places).filter(p => p.description_zh && p.description_en && hasVerifiedPosition(p)).map(p => p.slug)
  const assets = new Map([['theme-directory.json', packJson({ themes: atlas.themes, places: summaries, discoveryMembers })]])
  // Text is shared by the search index and the region cards. Keep it off the
  // home page's critical path and leave source links in the per-theme files.
  assets.set('theme-text.json', packJson(Object.fromEntries(Object.entries(atlas.places).map(([id, place]) =>
    [id, [place.description_zh, place.description_en]]))))
  assets.set('theme-memberships.json', packJson(atlas.themes.map(({ id, name, members, source }) => ({ id, name, members, source }))))
  for (const theme of atlas.themes) {
    const notes = Object.fromEntries(theme.members.map(id => {
      const { name_zh, name_en, description_en, description_zh, guide_links } = atlas.places[id]
      return [id, { name_zh, name_en, description_en, description_zh, guide_links }]
    }))
    assets.set('theme-notes/' + theme.id + '.json', packJson(notes))
  }
  return assets
}

const localInputs = ['scenic-areas', 'open-places', 'enrichments', 'metadata', 'osm-index', 'additional-places',
  'rated-osm-places', 'grade-enrichments', 'wikivoyage-places', 'additional-enrichments', 'world-places']

function placeBounds(rows: ScenicArea[]): PlaceFile['bounds'] {
  return rows.reduce<PlaceFile['bounds']>(([w, s, e, n], p) => [
    Math.min(w, p.longitude), Math.min(s, p.latitude), Math.max(e, p.longitude), Math.max(n, p.latitude),
  ], [180, 90, -180, -90])
}
const oldPoints = new Map(points.records.filter(row => row.position).map(row => [row.slug, row.previous]))
const restoredCities = new Set(points.records.filter(row => row.city).map(row => row.slug))
const laterRestorations = new Set(points.records.filter(row => row.city && row.round === 2).map(row => row.slug))

// Preserve geographic split membership for tabs that cached a previous ID
// index. Only the sort keys use the old location, never the published data.
function stableParts(rows: ScenicArea[]): ScenicArea[][] {
  if (rows.length <= 1600 || !rows.some(p => oldPoints.has(p.slug))) return partitionCity(rows)
  const current = new Map(rows.map(p => [p.slug, p]))
  const keys = rows.map(p => {
    const original = oldPoints.get(p.slug)
    return original ? { ...p, latitude: original[0], longitude: original[1] } : p
  })
  return partitionCity(keys).map(group => group.map(p => current.get(p.slug)!))
}

function partitionCity(rows: ScenicArea[]): ScenicArea[][] {
  if (rows.length <= 1600) return [rows]
  const [west, south, east, north] = placeBounds(rows)
  const axis = (east - west) * Math.cos((south + north) * Math.PI / 360) > north - south ? 'longitude' : 'latitude'
  const sorted = [...rows].sort((a, b) => a[axis] - b[axis])
  const mid = Math.floor(sorted.length / 2)
  return [...partitionCity(sorted.slice(0, mid)), ...partitionCity(sorted.slice(mid))]
}

// Old ID shards and browser history can refer to a file across releases.
// Keep the assigned filenames even when a rating changes the city sort order.
function cityFileSlot(region: string, city: string) {
  const slots: Record<string, string[]> = publishedSlots
  const index = slots[region]?.indexOf(city) ?? -1
  return index >= 0 ? String(index) : 'c-' + [...city].map(char => char.codePointAt(0)!.toString(16)).join('-')
}

// Existing v1 clients address an entire city by its file and hash names/IDs
// into 128 buckets. Keep their published format available through the rollout.
function legacyLocalAssets(groups: Map<string, Map<string, ScenicArea[]>>, metadata: LocalDirectory['metadata']) {
  const names: Record<string, (string[])[]>[] = Array.from({ length: 128 }, () => Object.create(null))
  const ids: Record<string, string>[] = Array.from({ length: 128 }, () => Object.create(null))
  const regions: LocalDirectory['regions'] = {}
  const assets = new Map<string, ReturnType<typeof packJson>>()
  for (const [region, cities] of groups) {
    regions[region] = [...cities].map(([city, rows]) => {
      const file = `local/v1/${region}-${cityFileSlot(region, city)}.json`
      assets.set(file, packJson(packPlaces(rows)))
      for (const place of rows) {
        ids[lookupShard(place.slug, 128)][place.slug] = file
        if (place.duplicate_of) continue
        const card = [place.slug, place.name_zh, place.name_en, region, city, place.city_en || city]
        const keys = new Set([place.name_zh, place.name_en, place.pinyin, ...(place.aliases ?? [])].filter(Boolean).map(normalizeSearchSpelling))
        for (const key of keys) if (key) (names[lookupShard(key, 128)][key] ??= []).push(card)
      }
      return {city, en: rows.find(p => p.city_en)?.city_en || city, file, count: rows.length, bounds: placeBounds(rows)}
    })
  }
  for (let i = 0; i < 128; i++) {
    assets.set('local/v1/names-' + i + '.json', packJson(names[i]))
    assets.set('local/v1/ids-' + i + '.json', packJson(ids[i]))
  }
  assets.set('local/v1/directory.json', packJson({ metadata, regions }))
  return assets
}

export async function readCatalogInputs(directory: string) {
  const [base, extra, enrichments, metadata, index, additional, ratedOsm, grades, voyage, voyagePatches, world] =
    await Promise.all(localInputs.map(async name => JSON.parse(await readFile(join(directory, name + '.json'), 'utf8'))))
  const places = assembleCatalog({ base, extra, enrichments, metadata, world }, { index, additional, ratedOsm, grades, voyage, voyagePatches })
  for (const place of places) validatePlace(place)
  return { places, metadata, worldCount: world.length }
}

type CityGroups = Map<string, Map<string, ScenicArea[]>>

function addToCity(groups: CityGroups, region: string, place: ScenicArea) {
  let cities = groups.get(region)
  if (!cities) groups.set(region, cities = new Map())
  let rows = cities.get(place.city_zh)
  if (!rows) cities.set(place.city_zh, rows = [])
  rows.push(place)
}

const formerEmptyCity = new Set(cityReview.records.map(row => row.slug))
const formerHolds = new Set(cityFollowup.records.map(row => row.slug))
const movedFrom = new Map(cityFollowup.records.filter(row => row.before).map(row => [row.slug, row.before!]))

export async function createLocalCatalogAssets(directory: string) {
  const { places, metadata, worldCount } = await readCatalogInputs(directory)
  await verifyPublishedIds(places.map(p => p.slug))
  const gaps: { records: {slug: string; region: string}[] } =
    JSON.parse(await readFile(new URL('../data/city-gaps.json', import.meta.url), 'utf8'))
  const assigned = new Set(gaps.records.map(row => row.slug))
  const reassignedRegions = new Set(gaps.records.map(row => row.region))
  const groups: CityGroups = new Map()
  const legacy: CityGroups = new Map()
  for (const place of places) {
    const region = placeRegion(place)!.id
    addToCity(groups, region, place)
    if (region === 'world') continue
    const before = movedFrom.get(place.slug)
    let previous = place
    if (before) {
      // Retain former shard membership without reviving a disputed position.
      previous = { ...place, ...before, coordinate_status: 'unverified' }
    } else if ((formerEmptyCity.has(place.slug) || assigned.has(place.slug) || restoredCities.has(place.slug)) && place.city_zh) {
      previous = { ...place, city_zh: '', city_en: '' }
    }
    addToCity(legacy, placeRegion(previous)!.id, previous)
  }
  const manifest: LocalDirectory = { metadata: withWorldCounts(metadata, worldCount), regions: {}, spatial: [] }
  // A complete park name can also look like a city followed by 公园.
  // Keep names backed by a local record or a guide, and common names
  // shared across several catalog entries. A space still means a filter.
  const locationNames = new Set([...REGIONS.map(r => shortProvince(r.name_zh)),
    ...[...groups.values()].flatMap(cities => [...cities.keys()].filter(Boolean).flatMap(city => [city, shortCity(city)]))]
    .map(normalizeSearch))
  const venueNames = new Set<string>()
  const counts = new Map<string, number>()
  for (const place of places) {
    if (place.duplicate_of || !/公[园園]$/.test(place.name_zh)) continue
    const name = normalizeSearch(place.name_zh)
    const prefix = name.slice(0, -2)
    if (!locationNames.has(prefix)) continue
    const local = [place.city_zh, shortCity(place.city_zh), shortProvince(place.province_zh)]
      .some(s => normalizeSearch(s) === prefix)
    const count = (counts.get(name) ?? 0) + 1
    counts.set(name, count)
    if (local || place.has_guide || place.grade || Object.values(place.guide_links ?? {}).some(link => link?.kind !== 'sourceInfo') ||
        count >= 5) venueNames.add(name)
  }
  manifest.venueNames = [...venueNames].sort()
  const spatial = new Map<string, SpatialTile>()
  const legacyCounts = Object.fromEntries([...legacy].map(([id, cities]) => [id, [...cities.values()].reduce((n, rows) => n + rows.length, 0)]))
  const assets = legacyLocalAssets(legacy, { ...metadata, regionCounts: legacyCounts })
  // Positive rating filters can use a small subset of the final catalog.
  // Include complete reviewed rows, never proposals or inherited grades.
  const rated = places.filter(place => place.grade)
  if (rated.length) {
    manifest.rated = { file: 'local/v2/rated.json', count: rated.length, bounds: placeBounds(rated) }
    assets.set(manifest.rated.file, packJson(packPlaces(rated)))
  }
  manifest.samples = {}
  for (const [key, rows] of interestExamples(places)) {
    if (!rows.length) continue
    const file = 'local/v2/examples-' + key + '.json'
    manifest.samples[key] = { file, count: rows.length, bounds: placeBounds(rows) }
    assets.set(file, packJson(packPlaces(rows)))
  }
  // A tab with a cached ID lookup can still request any old part of an
  // unassigned city. Recreate its original geographic partitions, including
  // the four Taiwan shards, and give today's remaining rows a new stem.
  for (const region of reassignedRegions) {
    const stem = region + '-' + cityFileSlot(region, '')
    const previous = legacy.get(region)?.get('')
    if (!previous || Object.hasOwn(cityReview.municipalities, region)) throw Error('Check old city paths: ' + region)
    for (const [i, rows] of stableParts(previous).entries()) {
      const file = stem + (i ? '-' + i : '') + '.json'
      assets.set('local/v2/' + file, packJson(packPlaces(rows), assets.get('local/v1/' + file)))
    }
  }
  const changedEmptyRegions = new Set<string>()
  for (const [region, cities] of legacy) {
    const previous = cities.get('') ?? []
    if (!previous.some(p => restoredCities.has(p.slug))) continue
    const stem = 'local/v2/' + region + '-' + cityFileSlot(region, '') + '-remaining'
    const first = previous.filter(p => !assigned.has(p.slug))
    assets.set(stem + '.json', packJson(packPlaces(first)))
    // Cached lookups from the first restoration still point to this part.
    if (previous.some(p => laterRestorations.has(p.slug))) {
      assets.set(stem + '-2.json', packJson(packPlaces(first.filter(p => !restoredCities.has(p.slug) || laterRestorations.has(p.slug)))))
    }
    changedEmptyRegions.add(region)
  }
  // Old ID/name lookups cached in v2 tabs still point into the original
  // empty-city file. Keep that file, and keep existing populated city parts
  // stable by publishing the moved rows in a supplemental part.
  for (const region of Object.keys(cityReview.municipalities)) {
    const slot = cityFileSlot(region, '')
    const previous = assets.get(`local/v1/${region}-${slot}.json`)
    if (previous) assets.set(`local/v2/${region}-${slot}.json`, previous)
    const held = legacy.get(region)?.get('')?.filter(p => formerHolds.has(p.slug)) ?? []
    if (held.some(p => movedFrom.has(p.slug))) {
      assets.set(`local/v2/${region}-${slot}-remaining.json`, packJson(packPlaces(held)))
      changedEmptyRegions.add(region)
    }
  }
  const names: ExactNames[] = Array.from({ length: lookupShardCount }, () => Object.create(null))
  const suggestions: ExactNames[] = Array.from({ length: suggestionShardCount }, () => Object.create(null))
  const locations: Record<string,string>[] = Array.from({ length: lookupShardCount }, () => Object.create(null))
  for (const [region, cities] of groups) {
    manifest.regions[region] = [...cities].map(([city, rows]) => {
      const stem = `local/v2/${region}-${cityFileSlot(region, city)}`
      const reviewedRegion = Object.hasOwn(cityReview.municipalities, region)
      const regular = city ? rows.filter(p => !formerEmptyCity.has(p.slug) && !assigned.has(p.slug) && !restoredCities.has(p.slug)) : rows
      const migrated = city ? rows.filter(p => formerEmptyCity.has(p.slug)) : []
      const additions = city ? rows.filter(p => assigned.has(p.slug)) : []
      const remainingSuffix = assets.has(stem + '-remaining-2.json') ? '-remaining-3'
        : changedEmptyRegions.has(region) ? '-remaining-2' : '-remaining'
      const batches = [
        { rows: regular, stem: (reviewedRegion || reassignedRegions.has(region)) && !city ? stem + remainingSuffix : stem },
        { rows: migrated, stem: stem + '-municipal' },
        { rows: additions, stem: stem + '-assigned' },
        { rows: city ? rows.filter(p => restoredCities.has(p.slug) && !laterRestorations.has(p.slug)) : [], stem: stem + '-restored' },
        { rows: city ? rows.filter(p => laterRestorations.has(p.slug)) : [], stem: stem + '-restored-2' },
      ]
      const parts: PlaceFile[] = []
      // Group geographically before splitting larger cities, so a single ID or
      // a 10 km search can decode fewer records. City order is restored at read.
      for (const batch of batches.filter(batch => batch.rows.length)) {
        for (const [n, group] of stableParts(batch.rows).entries()) {
          const file = batch.stem + (n ? '-' + n : '') + '.json'
          assets.set(file, packJson(packPlaces(group), assets.get(file.replace('local/v2/', 'local/v1/'))))
          parts.push({ file, count: group.length, bounds: placeBounds(group) })
          for (const p of group) {
            locations[lookupShard(p.slug)][p.slug] = file
            if (p.duplicate_of) continue
            if (p.coordinate_status !== 'unverified') {
              const tile = spatialTile(Math.floor(p.longitude), Math.floor(p.latitude))
              let entries = spatial.get(tile)
              if (!entries) spatial.set(tile, entries = {})
              ;(entries[file] ??= []).push([p.longitude, p.latitude])
            }
            const card = searchCard(p, file)
            const countries = p.country_codes ? [...countryLabels(p.country_codes, 'zh'), ...countryLabels(p.country_codes, 'en')] : []
            const namesForSearch = [p.name_zh, p.name_en, p.pinyin, ...(p.aliases ?? []), ...countries, ...(regionalNameForms(p) ?? [])]
            const keys = new Set(namesForSearch.filter(Boolean).flatMap(name => [normalizeSearchSpelling(name), normalizeSearch(name)]))
            for (const key of keys) if (key) (names[lookupShard(key)][key] ??= []).push(card)
            for (const key of suggestionNames(p)) (suggestions[suggestionShard(key)!][key] ??= []).push(card)
          }
        }
      }
      // Only list recorded districts. An unassigned point remains unassigned.
      const labels = new Map<string, string | undefined>()
      if (city && region !== 'world') for (const p of rows) {
        if (!p.duplicate_of && p.district_zh && p.district_zh !== city)
          labels.set(p.district_zh, labels.get(p.district_zh) || p.district_en)
      }
      const districts = Array.from(labels, ([name, en]): [string, string?] => en ? [name, en] : [name])
      return { city, en: rows.find(p => p.city_en)?.city_en || city, file: parts[0].file, count: rows.length,
        travel: region === 'world' ? undefined : countTravelPlaces(rows),
        bounds: placeBounds(rows), ...(districts.length ? { districts } : {}), ...(parts.length > 1 ? { parts } : {}) }
    })
  }
  for (let i = 0; i < lookupShardCount; i++) {
    assets.set('local/v2/names-' + i + '.json', packJson(names[i]))
    assets.set('local/v2/ids-' + i + '.json', packJson(locations[i]))
  }
  for (const [index, shard] of suggestions.entries()) assets.set(suggestionFile(index), packJson(shard))
  for (const [file, entries] of spatial) assets.set(file, packJson(entries))
  const atlas: ThemeAtlas = JSON.parse(await readFile(join(directory, 'theme-atlas.json'), 'utf8'))
  manifest.guides = guideResults(atlas, names)
  manifest.spatial = [...spatial.keys()].sort()
  assets.set('local/v2/directory.json', packJson(manifest))
  return assets
}

// Packaging existing published bytes only: builds never acquire source data.
export function startupAssets(directory: string, version: string): Plugin {
  let base = '/'
  return {
    name: 'seekscape-startup-assets',
    configResolved(config) { base = config.base },
    configureServer(server) {
      let seed: ReturnType<typeof createCatalogSeedAsset> | undefined
      let themes: ReturnType<typeof createThemeAssets> | undefined
      let local: ReturnType<typeof createLocalCatalogAssets> | undefined
      const localFiles = new Set(localInputs.map(name => join(directory, name + '.json')))
      server.watcher.on('all', (_event, file) => { if (localFiles.has(file)) local = undefined })
      const inputs = new Set(seedFiles.map(file => join(directory, file)))
      server.watcher.on('all', (_event, file) => { if (inputs.has(file)) { seed = undefined; themes = undefined } })
      server.middlewares.use((request, response, next) => {
        const path = new URL(request.url ?? '/', 'http://localhost').pathname
        const match = path.match(/\/data\/(catalog-seed\.json|theme-(?:directory|memberships|text)\.json|theme-notes\/[a-z0-9-]+\.json|local\/v[12]\/[a-z0-9-]+\.json)(?:\.gz)?$/)
        if (!match) { next(); return }
        const name = match[1]
        const assetRequest = name.startsWith('local/')
          ? (local ??= createLocalCatalogAssets(directory).catch(error => { local = undefined; throw error })).then(assets => assets.get(name))
          : name === 'catalog-seed.json'
          ? (seed ??= createCatalogSeedAsset(directory).catch(error => { seed = undefined; throw error }))
          : (themes ??= createThemeAssets(directory).catch(error => { themes = undefined; throw error })).then(assets => assets.get(name))
        void assetRequest.then(asset => {
          if (!asset) { response.statusCode = 404; response.end(); return }
          const compressed = path.endsWith('.gz')
          response.setHeader('Content-Type', compressed ? 'application/gzip' : 'application/json; charset=utf-8')
          response.setHeader('Cache-Control', 'no-cache')
          response.end(compressed ? asset.compressed : asset.source)
        }).catch(next)
      })
    },
    async generateBundle() {
      const assets = await createThemeAssets(directory)
      const generate = () => createLocalCatalogAssets(directory)
      const local = version && process.env.SEEKSCAPE_BUILD_CACHE !== '0'
        ? await cachedCatalog('.cache/seekscape-build/catalog.bin', await catalogBuildKey(version), generate)
        : await generate()
      for (const [file, asset] of local) assets.set(file, asset)
      assets.set('catalog-seed.json', await createCatalogSeedAsset(directory))
      for (const [name, { source, compressed }] of assets) {
        this.emitFile({ type: 'asset', fileName: 'data/' + name, source })
        this.emitFile({ type: 'asset', fileName: 'data/' + name + '.gz', source: compressed })
      }
    },
    async writeBundle(options) {
      // Compress the emitted JS/CSS, including worker bundles, once at build
      // time. Nginx gzip_static serves these bytes without runtime compression.
      if (options.dir) await Promise.all([
        compressStaticAssets(join(options.dir, 'assets')),
        writeThemePages(options.dir, directory, base, process.env.SEEKSCAPE_PUBLIC_ORIGIN),
      ])
    },
    transformIndexHtml: {
      order: 'post',
      handler(_html, context) {
        const map = Object.values(context.bundle ?? {}).find(item => item.type === 'chunk' && item.facadeModuleId?.endsWith('/components/TravelMap.tsx'))
        return [
          ...(map ? [{ tag: 'link', injectTo: 'head' as const, attrs: { rel: 'modulepreload', href: `${base}${map.fileName}`, crossorigin: '', fetchpriority: 'low' } }] : []),
        ]
      },
    },
  }
}

export async function compressStaticAssets(directory: string): Promise<void> {
  const { readdir, writeFile } = await import('node:fs/promises')
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name)
    if (entry.isDirectory()) await compressStaticAssets(path)
    else if (/\.(js|css)$/.test(entry.name)) {
      const bytes = await readFile(path)
      await writeFile(`${path}.gz`, gzipSync(bytes, { level: 9 }))
    }
  }
}
