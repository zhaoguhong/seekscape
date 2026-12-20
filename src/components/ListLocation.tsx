import { hasVerifiedPosition, locationWithDistrict, type ScenicArea } from '../lib/scenic.ts'
import { t, type Language } from '../lib/i18n.ts'

export default function ListLocation({ place, language }: { place: ScenicArea; language: Language }) {
  const pending = !hasVerifiedPosition(place) && t(language, 'coordinatePending')
  return <small className="list-location">{[locationWithDistrict(place, language), pending].filter(Boolean).join(' · ')}</small>
}
