import { useEffect, useMemo, useState } from 'react'
import { createCatalogLookup } from '../lib/catalog-lookup.ts'
import { loadNames, peekNames, readRows } from '../lib/catalog-files.ts'
import { cityParts, lookupShard, matchingCities, previewFromCard, type ExactNames, type LocalDirectory, type PlaceFile, type SearchCard } from '../lib/local-catalog.ts'
import { normalizeSearch, matchesSearch, type ScenicArea } from '../lib/scenic.ts'

const emptyCards: SearchCard[] = []
export function useExactPlaceSearch(term: string, active: boolean) {
  const key = normalizeSearch(term.trim())
  const file = 'local/v2/names-' + lookupShard(key) + '.json'
  const [result, setResult] = useState<{ file: string; names?: ExactNames }>()
  const cached = peekNames(file)
  useEffect(() => {
    if (!active || !key || cached) return
    const controller = new AbortController()
    const timer = setTimeout(() => {
      void loadNames(file, controller.signal).then(names => {
        if (!controller.signal.aborted) setResult({ file, names })
      }).catch(() => { if (!controller.signal.aborted) setResult({file}) })
    }, 60)
    return () => { clearTimeout(timer); controller.abort() }
  }, [active, !!key, file, cached])
  const names = cached ?? (result?.file === file ? result.names : undefined)
  return { cards: names && Object.hasOwn(names, key) ? names[key] : emptyCards,
    resolved: !key || !!names || result?.file === file, failed: !!key && !names && result?.file === file }
}

// Resolve exact identities with the same small dictionary as the theme page.
// Load actual source rows so aliases, rating filters, coordinates and saves
// work even if the visitor opens a suggestion before the national worker ends.
export function useQueryPreview(term: string, active: boolean, directory: LocalDirectory | undefined, allFiles: PlaceFile[], editing = false) {
  const key = normalizeSearch(term.trim())
  const exact = useExactPlaceSearch(term, active)
  const [preview, setPreview] = useState<{ term: string; areas: ScenicArea[]; lookup: ReturnType<typeof createCatalogLookup> }>()
  const [released, setReleased] = useState(false)
  const city = useMemo(() => {
    const matches = active && key && directory ? matchingCities(directory, term) : []
    return matches.length === 1 ? matches[0] : undefined
  }, [active, key, directory, term])
  const indexed = useMemo(() => {
    if (!active || !directory) return
    // A city-qualified query can have an exact namesake elsewhere. Only show
    // a direct name before full rows arrive when its recorded city agrees.
    const cards = exact.cards.filter(card => (!city || (card[3] === city.region && card[4] === city.city)) &&
      (normalizeSearch(card[1]) === key || normalizeSearch(card[2]) === key))
    if (!cards.length) return
    const areas = cards.map(previewFromCard)
    return { key, areas, lookup: createCatalogLookup(areas) }
  }, [active, directory, exact.cards, city, key])
  const files = useMemo(() => {
    if (!active || !key || !exact.resolved) return []
    const localExact = city && exact.cards.filter(card => card[3] === city.region && card[4] === city.city)
    if (localExact?.length) return [...new Set(localExact.map(card => card[11]))].slice(0, 4)
    // A city prefix can also be part of an official name in another city.
    // Keep room for that exact hit, e.g. Shanghai's 南京路步行街.
    const files = city ? cityParts(city).slice(0, exact.cards.length ? 3 : 4).map(item => item.file) : []
    for (const card of exact.cards) {
      if (files.length >= 4) break
      if (!files.includes(card[11])) files.push(card[11])
    }
    return files
  }, [active, key, exact.resolved, exact.cards, city])
  const enabled = active && !!key && exact.resolved && !!directory
  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    const local = new Set(city ? cityParts(city).map(item => item.file) : [])
    const batches = new Map<string, ScenicArea[]>()
    const publish = () => {
      if (controller.signal.aborted) return
      // Don't promote a distant namesake before the requested city's
      // partitions settle. A failed or slow unrelated shard is independent.
      if (files.some(file => local.has(file) && !batches.has(file))) return
      const areas = files.flatMap(file => batches.get(file) ?? [])
      if (areas.length || batches.size === files.length)
        setPreview({ term, areas, lookup: createCatalogLookup(areas) })
    }
    // A preview can populate the same cache a later city visit uses. Apply
    // the manifest count here too, even for files picked by the name index.
    for (const file of files) {
      const part = allFiles.find(item => item.file === file)
      if (!part) { batches.set(file, []); continue }
      void readRows(part, controller.signal).then(rows => {
        batches.set(file, rows.filter(p => matchesSearch(p, term)))
      }).catch(() => { batches.set(file, []) }).then(publish)
    }
    if (batches.size === files.length) publish()
    return () => controller.abort()
  }, [enabled, city, term, files, allFiles])
  // Spacing can change which words belong to the place and the location,
  // even when the compact lookup key is unchanged.
  const result = active && preview?.term === term ? preview : undefined
  useEffect(() => {
    if (!active) { setReleased(false); return }
    if (released) return
    if (!key) { setReleased(true); return }
    // While typing, let each keystroke renew the pause before a national
    // download. Submitted searches and deep links keep a fixed upper bound.
    const timer = setTimeout(() => setReleased(true), 1200)
    return () => clearTimeout(timer)
  }, [active, released, !!key, editing ? term : ''])
  // A click on the sole exact match switches to an ID lookup. Give the
  // visitor a moment to open it without starting a redundant national read.
  const soleMatch = exact.cards.length === 1 && result?.areas.length === 1 &&
    result.areas[0].slug === exact.cards[0][0]
  useEffect(() => {
    if (!active || editing || released || !result) return
    const timer = setTimeout(() => setReleased(true), soleMatch ? 650 : 160)
    return () => clearTimeout(timer)
  }, [active, editing, released, !!result, soleMatch])
  return { result: result?.areas.length ? result : indexed ?? result, released: !key || released }
}
