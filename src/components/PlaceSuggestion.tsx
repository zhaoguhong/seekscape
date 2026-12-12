import { ChevronRight, MapPin } from 'lucide-react'
import { t, type Language } from '../lib/i18n.ts'
import { placeRegion } from '../lib/regions.ts'
import { hasVerifiedPosition, locationName, placeName, type ScenicArea } from '../lib/scenic.ts'
import { followsInPlace, followSiteLink } from '../lib/site-navigation.ts'

export default function PlaceSuggestion({ area, language, onLeave }: {
  area: ScenicArea; language: Language; onLeave: (slug: string) => void
}) {
  const params = new URLSearchParams({ place: area.slug, lang: language })
  // Keep local discovery in its city. World landmarks can span several countries.
  const region = placeRegion(area)
  if (region && !area.country_codes?.length) {
    params.set('region', region.id)
    if (area.city_zh) params.set('city', area.city_zh)
  }
  const located = hasVerifiedPosition(area)
  return <a data-search-place={area.slug} href={'?' + params} onClick={event => {
    if (followsInPlace(event)) onLeave(area.slug)
    followSiteLink(event)
  }}>
    {located && <MapPin size={17} aria-hidden="true"/>}
    <span><strong>{placeName(area, language)}</strong>
      <small>{locationName(area, language)}{!located && ' · ' + t(language, 'coordinatePending')}</small>
    </span>
    <ChevronRight size={16} aria-hidden="true"/>
  </a>
}
