import { fileCache } from './file-cache.ts'
import { validateCatalogBatch } from './catalog-assembly.ts'
import { loadDataset } from './datasets.ts'
import { BROWSE_REGIONS } from './regions.ts'
import { COORDINATE_SOURCES, PLACE_CATEGORIES, SCENIC_GRADES } from './place-types.ts'
import { cityParts, lookupShard, nearbyFileNames, nearbyTiles, unpackPlaces,
  type Center, type ExactNames, type LocalDirectory, type PlaceFile, type PlaceTable, type SearchCard, type SpatialTile } from './local-catalog.ts'
import type { ScenicArea } from './scenic.ts'

export function checkActive(signal: AbortSignal) {
  if (signal.aborted) throw new DOMException('Catalog request cancelled', 'AbortError')
}

const production = Boolean(import.meta.env?.PROD)
const placesCache = fileCache<ScenicArea[]>(96, production)
const tileCache = fileCache<SpatialTile>(12, production)
const namesCache = fileCache<ExactNames>(8, production)
const idsCache = fileCache<Record<string, string>>(32, production)

function checkedIndex<T>(index: Record<string, T>, valid: (value: T) => boolean) {
  if (!index || typeof index !== 'object' || Array.isArray(index) || !Object.values(index).every(valid))
    throw Error('Invalid local index')
  return index
}

const validFile = (file: string) => typeof file === 'string' && file.length > 0
const regionIds = new Set(BROWSE_REGIONS.map(region => region.id))
export function checkDirectory(directory: LocalDirectory) {
  const { regions, spatial, metadata } = directory
  if (!Array.isArray(spatial) || !spatial.every(validFile) || Object.keys(regions).length !== regionIds.size)
    throw Error('Invalid local directory')
  let count = 0
  const files = new Set<string>()
  for (const id of regionIds) {
    if (!Array.isArray(regions[id]) || !regions[id].length) throw Error('Missing region: ' + id)
    for (const city of regions[id]) {
      if (typeof city.city !== 'string' || typeof city.en !== 'string' || !validFile(city.file))
        throw Error('Invalid city in ' + id)
      if (city.travel !== undefined && (!city.travel || typeof city.travel !== 'object' || Array.isArray(city.travel) ||
          Object.values(city.travel).some(n => !Number.isSafeInteger(n) || n < 1 || n > city.count)))
        throw Error('Invalid travel counts in ' + id)
      if (city.districts !== undefined && (!Array.isArray(city.districts) || city.districts.some(row =>
        !Array.isArray(row) || row.length < 1 || row.length > 2 || row.some(name => typeof name !== 'string' || !name))))
        throw Error('Invalid districts in ' + id)
      const parts = cityParts(city)
      let size = 0
      for (const part of parts) {
        if (!validFile(part.file) || files.has(part.file) || !Number.isSafeInteger(part.count) || part.count < 1 ||
          !Array.isArray(part.bounds) || part.bounds.length !== 4 || !part.bounds.every(Number.isFinite))
          throw Error('Invalid local file in ' + id)
        files.add(part.file)
        size += part.count
      }
      if (size !== city.count || !size) throw Error('Incomplete city in ' + id)
      count += size
    }
  }
  if (directory.venueNames && (!Array.isArray(directory.venueNames) || !directory.venueNames.every(name => typeof name === 'string')))
    throw Error('Invalid venue names')
  if (directory.rated && (directory.rated.file !== 'local/v2/rated.json' || !Number.isSafeInteger(directory.rated.count) ||
    directory.rated.count < 1 || directory.rated.count > count)) throw Error('Invalid rating subset')
  const guides = directory.guides
  if (guides) {
    const validGuide = (n: number) => Number.isInteger(n) && n >= 0 && n < guides.results.length
    const bilingual = (name: { zh: string; en: string }) =>
      name && typeof name.zh === 'string' && typeof name.en === 'string' && name.zh.trim() && name.en.trim()
    if (!Array.isArray(guides.results) ||
        !guides.results.every(row => /^[a-z0-9-]+$/.test(row.theme) && bilingual(row.title) && (!row.label || bilingual(row.label)) &&
          Array.isArray(row.ids) && row.ids.length && row.ids.every(id => typeof id === 'string' && id) &&
          row.ids.length === new Set(row.ids).size) || !guides.queries || typeof guides.queries !== 'object' ||
        Array.isArray(guides.queries) || !Object.values(guides.queries).every(n => Array.isArray(n) ? n.length && n.every(validGuide) : validGuide(n)))
      throw Error('Invalid theme guides')
  }
  for (const [key, item] of Object.entries(directory.samples ?? {})) {
    if (!/^[a-z]+$/.test(key) || !item || item.file !== 'local/v2/examples-' + key + '.json' ||
        !Number.isSafeInteger(item.count) || item.count < 1 || item.count > 24) throw Error('Invalid place sample')
  }
  if (metadata.totalCount !== count) throw Error('Incomplete local directory')
  return directory
}

function validSearchCard(card: SearchCard) {
  if (!Array.isArray(card) || card.length < 19) return false
  const [id, zh, en, region, city, cityEn, lon, lat, rank, coordinate, grade, file, status,
    categories, subtype, scope, source, importance, guide, countries, district, districtEn] = card
  return typeof id === 'string' && !!id && typeof zh === 'string' && typeof en === 'string' &&
    regionIds.has(region) && typeof city === 'string' && typeof cityEn === 'string' && validFile(file) &&
    Number.isFinite(lon) && Math.abs(lon) <= 180 && Number.isFinite(lat) && Math.abs(lat) <= 90 &&
    Number.isFinite(rank) && COORDINATE_SOURCES.includes(coordinate) && (grade === null || SCENIC_GRADES.includes(grade)) &&
    (status === null || status === 'unverified') && (subtype === null || typeof subtype === 'string') &&
    (categories === null || (Array.isArray(categories) && categories.every(c => PLACE_CATEGORIES.includes(c)))) &&
    (scope === null || scope === 'site' || scope === 'spot' || scope === 'trail') &&
    (source === null || typeof source === 'string') && (importance === null || Number.isFinite(importance)) &&
    typeof guide === 'boolean' && (district === undefined || typeof district === 'string') &&
    (districtEn === undefined || typeof districtEn === 'string') &&
    (region === 'world' ? Array.isArray(countries) && countries.length > 0 &&
      countries.every(c => typeof c === 'string' && /^[A-Z]{2}$/.test(c)) : countries == null)
}

export function peekNames(file: string) { return namesCache.peek(file) }
export function loadNames(file: string, signal: AbortSignal) {
  return namesCache.read(file, signal, signal => loadDataset<ExactNames, ExactNames>(file, signal, names =>
    checkedIndex(names, cards => Array.isArray(cards) && cards.every(validSearchCard))))
}

export async function readRows(item: Pick<PlaceFile, 'file' | 'count'>, signal: AbortSignal) {
  const rows = await placesCache.read(item.file, signal, signal => loadDataset<PlaceTable, ScenicArea[]>(item.file, signal, table => {
    const places = unpackPlaces(table)
    if (places.length !== item.count || !validateCatalogBatch(places, new Set()) ||
        (item.file === 'local/v2/rated.json' && places.some(place => !place.grade)))
      throw Error('Invalid or incomplete local catalog')
    return places
  }))
  if (rows.length !== item.count) throw Error('Incomplete local catalog')
  return rows
}

// A search radius can cross several tile boundaries. Losing one index must
// not hide the places or named highlights found by the remaining indexes.
async function collectIndexes(groups: Promise<Iterable<string>>[], signal: AbortSignal) {
  const responses = await Promise.allSettled(groups)
  checkActive(signal)
  const files = new Set<string>()
  let failed = false
  for (const response of responses) {
    if (response.status === 'rejected') failed = true
    else for (const file of response.value) files.add(file)
  }
  return { files, failed }
}

export async function spatialFiles(directory: Pick<LocalDirectory, 'spatial'>, center: Center, signal: AbortSignal) {
  return collectIndexes(nearbyTiles(directory.spatial, center).map(async file => {
    const tile = await tileCache.read(file, signal, signal => loadDataset<SpatialTile, SpatialTile>(file, signal, data =>
      checkedIndex(data, points => Array.isArray(points) && points.every(point => Array.isArray(point) &&
        Number.isFinite(point[0]) && Math.abs(point[0]) <= 180 && Number.isFinite(point[1]) && Math.abs(point[1]) <= 90))))
    return nearbyFileNames([tile], center)
  }), signal)
}

function groupIds(ids: string[]) {
  const shards = new Map<number, string[]>()
  for (const id of ids) {
    const shard = lookupShard(id)
    const members = shards.get(shard)
    if (members) members.push(id)
    else shards.set(shard, [id])
  }
  return shards
}

async function readIds(shard: number, signal: AbortSignal) {
  const file = 'local/v2/ids-' + shard + '.json'
  return idsCache.read(file, signal, signal => loadDataset<Record<string, string>, Record<string, string>>(
    file, signal, entries => checkedIndex(entries, validFile)))
}

export async function idFiles(ids: string[], signal: AbortSignal) {
  return collectIndexes([...groupIds(ids)].map(async ([shard, members]) => {
    const entries = await readIds(shard, signal)
    checkActive(signal)
    return members.filter(id => Object.hasOwn(entries, id)).map(id => entries[id])
  }), signal)
}

// Resolve independent shards in parallel, without waiting for the slowest ID
// before opening any city. Retain only the requested places between list edits.
export async function readIdCatalog(ids: string[], available: Map<string, PlaceFile>, previous: ReadonlyMap<string, ScenicArea>,
  signal: AbortSignal, onFirst: (areas: ScenicArea[]) => void) {
  checkActive(signal)
  const found = new Map<string, ScenicArea>()
  const missing = new Set<string>()
  for (const id of ids) {
    const place = previous.get(id)
    if (place) found.set(id, place)
    else missing.add(id)
  }
  let failed = false
  if (found.size && missing.size) onFirst([...found.values()])
  const pending = groupIds([...missing])
  const queue = pending.entries()
  const opened = new Set<string>()
  const expected = new Set<string>()
  async function next() {
    for (const [shard, members] of queue) {
      checkActive(signal)
      let entries: Record<string, string>
      try {
        entries = await readIds(shard, signal)
      } catch {
        checkActive(signal)
        failed = true
        continue
      }
      for (const id of members) {
        checkActive(signal)
        // Unlisted IDs from old backups are still valid saved data.
        if (!Object.hasOwn(entries, id)) continue
        expected.add(id)
        const file = available.get(entries[id])
        if (!file) { failed = true; continue }
        if (opened.has(file.file)) continue
        opened.add(file.file)
        let rows: ScenicArea[]
        try { rows = await readRows(file, signal) }
        catch { checkActive(signal); failed = true; continue }
        checkActive(signal)
        const first = !found.size
        for (const place of rows) if (missing.has(place.slug)) found.set(place.slug, place)
        if (first && found.size && found.size < ids.length) onFirst([...found.values()])
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(8, pending.size) }, next))
  checkActive(signal)
  for (const id of expected) if (!found.has(id)) failed = true
  return { found, failed }
}
