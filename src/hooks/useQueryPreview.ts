import { useEffect, useMemo, useState } from 'react'
import { createCatalogLookup } from '../lib/catalog-lookup.ts'
import { loadNames, peekNames, readRows } from '../lib/catalog-files.ts'
import { cityParts, lookupShard, matchingCities, previewFromCard, type ExactNames, type LocalDirectory, type SearchCard } from '../lib/local-catalog.ts'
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
export function useQueryPreview(term: string, active: boolean, directory?: LocalDirectory) {
  const key = normalizeSearch(term.trim())
  const exact = useExactPlaceSearch(term, active)
  const [preview, setPreview] = useState<{ key: string; areas: ScenicArea[]; lookup: ReturnType<typeof createCatalogLookup> }>()
  const [released, setReleased] = useState('')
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
    const files = city ? cityParts(city).slice(0, 4).map(item => item.file) : []
    for (const card of exact.cards) {
      if (files.length >= 4) break
      if (!files.includes(card[11])) files.push(card[11])
    }
    return files
  }, [active, key, exact.resolved, exact.cards, city])
  const fileKey = JSON.stringify(files)
  const enabled = active && !!key && exact.resolved && (!!directory || !!exact.cards.length)
  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    const filesToRead: string[] = JSON.parse(fileKey)
    void Promise.all(filesToRead.map(file => readRows({file}, controller.signal))).then(batches => {
      if (!controller.signal.aborted) {
        const areas = batches.flat().filter(p => matchesSearch(p, term))
        setPreview({key, areas, lookup: createCatalogLookup(areas)})
      }
    }).catch(() => { if (!controller.signal.aborted) setPreview({key, areas: [], lookup: createCatalogLookup()}) })
    return () => controller.abort()
  }, [enabled, key, term, fileKey])
  const result = active && preview?.key === key ? preview : undefined
  useEffect(() => {
    if (!result) return
    // Allow the preview commit and one paint before starting the national path.
    const timer = setTimeout(() => setReleased(key), 160)
    return () => clearTimeout(timer)
  }, [result, key])
  return { result: result?.areas.length ? result : indexed ?? result, released: released === key && !!result }
}
