import { ArrowRight, Bookmark, Heart, MapPin, Search } from 'lucide-react'
import { t, type Language } from '../lib/i18n.ts'
import { switchSiteView } from '../lib/site-navigation.ts'

type Reason = 'nearby' | 'collection' | 'saved' | 'outside' | 'region' | 'search'

export default function EmptyResults({ reason, language, onReset }: { reason: Reason; language: Language; onReset: () => void }) {
  if (reason === 'nearby') return <div className="empty-state"><MapPin size={28} /><h3>{t(language, 'nearbyEmpty')}</h3></div>

  if (reason === 'saved') return <div className="empty-state">
    <Heart size={32} strokeWidth={1.3} /><h3>{t(language, 'savedEmptyTitle')}</h3><p>{t(language, 'savedEmptyBody')}</p>
    <button className="primary-button" onClick={() => switchSiteView('explore', language)}>{t(language, 'exploreAction')}<ArrowRight size={15} /></button>
  </div>

  const messages = {
    collection: ['collectionEmptyTitle', 'collectionEmptyBody', 'viewAllSaved'],
    outside: ['outsideView', 'outsideViewBody', 'showOutsideView'],
    region: ['regionEmpty', 'regionEmptyBody', 'clearFilters'],
    search: ['noResults', 'noResultsBody', 'clearFilters'],
  } as const
  const [title, body, action] = messages[reason]
  return <div className="empty-state">
    {reason === 'collection' ? <Bookmark size={30} /> : <Search size={30} strokeWidth={1.4} />}
    <h3>{t(language, title)}</h3><p>{t(language, body)}</p>
    <button className="text-button" onClick={onReset}>{t(language, action)}</button>
  </div>
}
