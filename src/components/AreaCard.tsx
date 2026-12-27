import { memo } from 'react'
import { Binoculars, Bookmark, Compass, Footprints, Landmark, MapPin, MountainSnow, Trees, Waves } from 'lucide-react'
import { getCategories, hasVerifiedPosition, locationWithDistrict, placeName, type PlaceCategory, type ScenicArea } from '../lib/scenic.ts'
import { t, type Language } from '../lib/i18n.ts'

function AreaCard({ area, compareIndex, compareFull, onCompare, overview, selectedCategory, saved, language, summary, distance, onSelect, onSave }: { area: ScenicArea; compareIndex?: number; compareFull?: boolean; onCompare?: (area: ScenicArea) => void; overview?: boolean; selectedCategory?: PlaceCategory | '' | 'activity'; summary?: string; distance?: number; saved: boolean; language: Language; onSelect: (slug: string) => void; onSave: (slug: string) => void }) {
  const category = getCategories(area)[0]
  const type = category === 'water' ? 'water' : ['mountain', 'park', 'hiking'].includes(category) ? 'mountain' : 'culture'
  const Icon = category === 'park' ? Trees : category === 'hiking' ? Footprints : category === 'viewpoint' ? Binoculars :
    type === 'water' ? Waves : type === 'mountain' ? MountainSnow : Landmark
  const name = placeName(area, language)
  const description = summary ?? area[`description_${language}`]
  const location = locationWithDistrict(area, language)
  const located = hasVerifiedPosition(area)
  const showGrade = area.grade && (!overview || !!selectedCategory)
  const showType = selectedCategory !== 'activity' && category !== selectedCategory && !description?.startsWith(t(language, category) + ' · ')
  return (
    <article className="area-card">
      <button className="area-card-main" data-place-id={area.slug} aria-pressed={onCompare ? !!compareIndex : undefined}
        disabled={compareFull && !compareIndex} onClick={() => onCompare ? onCompare(area) : onSelect(area.slug)}>
        {onCompare ? <span className="compare-index" aria-hidden="true">{compareIndex || ''}</span> :
          !selectedCategory && <span className={`area-thumbnail ${type}`} aria-hidden="true"><span className="thumbnail-orbit" /><Icon size={27} strokeWidth={1.35} /></span>}
        <span className="area-card-copy">
          <span className="area-card-title">{name}</span>
          {description && <span className="nearby-summary">{description}</span>}
          <span className="area-card-meta">
            <span className="area-card-location">{located && <MapPin size={11} />}{location}</span>
            {located && distance !== undefined && <span className="area-card-location">
              {t(language, 'straightDistance', { distance: distance < .1 ? '<0.1' : distance.toFixed(1) })}
            </span>}
          </span>
          {!located && <span className="area-card-location">{t(language, 'coordinatePending')}</span>}
          {(showGrade || showType) && <span className={`area-grade ${showGrade ? '' : 'place-type'}`}>{showGrade ? `${area.grade} ${language === 'zh' ? '景区' : 'scenic area'}` : <><Compass size={10} />{t(language, category)}</>}</span>}
        </span>
      </button>
      <button className={`card-save icon-button ${saved ? 'is-saved' : ''}`} onClick={() => onSave(area.slug)} aria-label={t(language, saved ? 'unsavePlace' : 'savePlace', { name })} aria-pressed={saved} title={t(language, saved ? 'alreadySaved' : 'addSaved')}><Bookmark size={18} fill={saved ? 'currentColor' : 'none'} strokeWidth={1.7} /></button>
    </article>
  )
}

export default memo(AreaCard)
