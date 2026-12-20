import { lazy, Suspense, type ComponentProps } from 'react'
import { ArrowRight, Bookmark, MapPin, X } from 'lucide-react'
import { t } from '../lib/i18n.ts'
import { locationWithDistrict, placeName, positionLabel } from '../lib/scenic.ts'
import type { SavedPlans } from '../lib/saved-plans.ts'

const AreaDetail = lazy(() => import('./AreaDetail.tsx'))
const SavedPlaceEditor = lazy(() => import('./SavedTools.tsx').then(module => ({ default: module.SavedPlaceEditor })))

type Props = Omit<ComponentProps<typeof AreaDetail>, 'visited' | 'onToggleVisited' | 'savedEditor' | 'backLabel'> & {
  plans: SavedPlans
  onPlansChange: (value: SavedPlans, draftOnly?: boolean) => boolean
  onExpand: () => void
}

export default function PlaceSelection({ plans, onPlansChange, onExpand, ...detail }: Props) {
  const { area, language, saved, onClose, onToggleFavorite } = detail
  const fallback = <p role="status">{t(language, 'loadingInterface')}</p>
  function toggleVisited() {
    const visited = new Set(plans.visited)
    if (visited.has(area.slug)) visited.delete(area.slug)
    else visited.add(area.slug)
    onPlansChange({ ...plans, visited: [...visited] })
  }

  return <>
    <div className="mobile-place-preview">
      <div className="preview-heading">
        <div>
          <h2>{placeName(area, language)}</h2>
          <p>
            <MapPin size={13} />
            <span className="preview-location">{locationWithDistrict(area, language)}</span>
            {area.grade && <span className="area-grade">{area.grade}</span>}
          </p>
        </div>
        <button className="icon-button" aria-label={t(language, 'closeDetail')} onClick={onClose}><X size={19} /></button>
      </div>
      <small className="preview-caution">{t(language, positionLabel(area))}</small>
      <div className="preview-actions">
        <button className={`secondary-button ${saved ? 'is-saved' : ''}`} onClick={() => onToggleFavorite(area.slug)} aria-pressed={saved}>
          <Bookmark size={17} fill={saved ? 'currentColor' : 'none'} />{t(language, saved ? 'alreadySaved' : 'addSaved')}
        </button>
        <button className="primary-button" onClick={onExpand}>{t(language, 'viewDetails')}<ArrowRight size={16} /></button>
      </div>
    </div>
    <Suspense fallback={fallback}>
      <AreaDetail {...detail} backLabel={t(language, 'backPrevious')}
        visited={plans.visited?.includes(area.slug) === true} onToggleVisited={toggleVisited}
        savedEditor={saved ? <Suspense fallback={fallback}>
          <SavedPlaceEditor slug={area.slug} plans={plans} language={language} onPlansChange={onPlansChange} />
        </Suspense> : undefined} />
    </Suspense>
  </>
}
