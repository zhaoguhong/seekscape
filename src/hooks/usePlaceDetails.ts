import { useEffect, useMemo, useState } from 'react'
import { loadOsmDetails } from '../lib/datasets.ts'
import { recommendNearby, siteHighlights } from '../lib/nearby-discovery.ts'
import { getRegion } from '../lib/regions.ts'
import { nearbyPlaces, type ScenicArea } from '../lib/scenic.ts'
import { mergePlaceDetails, type PlaceDetails } from '../lib/place-details.ts'

export function usePlaceDetails(base: ScenicArea | undefined, nearbyAreas: ScenicArea[]) {
  const [details, setDetails] = useState<PlaceDetails | null>(null)
  const [detailsError, setDetailsError] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const selected = useMemo(() => mergePlaceDetails(base, details), [base, details])

  useEffect(() => {
    setDetailsError(false)
    if (base?.source_id !== 'openstreetmap') return
    let active = true
    void loadOsmDetails(getRegion(base.province_zh)!.id).then(fields => {
      if (active) setDetails({ slug: base.slug, fields: fields[base.slug] ?? {} })
    }).catch(() => { if (active) setDetailsError(true) })
    return () => { active = false }
  }, [base, attempt])

  // Loading descriptions should not restart the distance scan or reset map results.
  const highlights = useMemo(() => base ? siteHighlights(base, nearbyAreas) : [], [base, nearbyAreas])
  const nearby = useMemo(() => {
    const places = base ? nearbyPlaces(base, nearbyAreas, Infinity) : []
    return recommendNearby(places, undefined, base)
  }, [base, nearbyAreas])
  const detailMapPlaces = useMemo(() => [...highlights, ...nearby], [highlights, nearby])

  return { selected, nearby, highlights, detailMapPlaces, detailsError, retryDetails: () => setAttempt(n => n + 1) }
}
