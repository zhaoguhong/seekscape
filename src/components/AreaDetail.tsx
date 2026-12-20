import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { ArrowLeft, ArrowRight, ArrowUpRight, Bookmark, Check, ChevronDown, Compass, MapPin, Mountain, Share2, X } from 'lucide-react'
import { chooseGuide, positionLabel, hasVerifiedPosition, getCategories, getScope, locationWithDistrict, placeName, ratingSourceUrl, subtypeName, type ScenicArea } from '../lib/scenic.ts'
import { t, type Language } from '../lib/i18n.ts'
import { MOBILE_LAYOUT_QUERY } from '../lib/map-layout.ts'
import PlaceMapLinks from './PlaceMapLinks.tsx'
import ShareLinkField from './ShareLinkField.tsx'
import ThemeContext from './ThemeContext.tsx'
import coordinateNotes from '../data/coordinate-notes.json'
import './AreaDetail.css'

import { nearbyLine, outingNote, relationSource, type NearbyPlace } from '../lib/nearby-discovery.ts'

type PositionNote = Record<Language, string> & { places?: (Record<Language, string> & { slug: string })[] }
const pendingNotes: Record<string, PositionNote> = coordinateNotes
const ratingAuthorities: Record<string, Record<Language, string>> = {
  'ct.zj.gov.cn': { zh: '浙江省文化广电和旅游厅', en: 'Zhejiang provincial tourism authority' },
  'whly.ln.gov.cn': { zh: '辽宁省文化和旅游厅', en: 'Liaoning provincial tourism authority' },
  'whhly.shandong.gov.cn': { zh: '山东省文化和旅游厅', en: 'Shandong provincial tourism authority' },
  'wlt.fujian.gov.cn': { zh: '福建省文化和旅游厅', en: 'Fujian provincial tourism authority' },
  'wlt.xizang.gov.cn': { zh: '西藏自治区文化和旅游厅', en: 'Tibet regional tourism authority' },
  'wglj.sjz.gov.cn': { zh: '石家庄市文化广电和旅游局', en: 'Shijiazhuang municipal tourism authority' },
}

function PlaceShareButton({ area, language, themeId, onCopied }: Pick<Props, 'area' | 'language' | 'themeId' | 'onCopied'>) {
  const [manual, setManual] = useState('')
  const request = useRef(0)
  const share = async (button: HTMLButtonElement) => {
    const current = ++request.current
    setManual('')
    // The address bar can contain a private query or fragment. Use the same
    // public URL even if sharing or clipboard access is unavailable.
    const url = new URL(location.pathname, location.origin)
    url.searchParams.set('place', area.slug)
    if (themeId) {
      url.searchParams.set('fromTheme', themeId)
      url.searchParams.set('fromMember', area.slug)
    }
    url.searchParams.set('lang', language)
    const native = window.matchMedia(MOBILE_LAYOUT_QUERY).matches && !!navigator.share
    try {
      if (native) await navigator.share({ title: placeName(area, language), url: url.href })
      else {
        await navigator.clipboard.writeText(url.href)
        if (button.isConnected && current === request.current) onCopied()
      }
    } catch (error) {
      if (native && error instanceof DOMException && error.name === 'AbortError') return
      if (button.isConnected && current === request.current) setManual(url.href)
    }
  }
  return <>
    <button type="button" className="secondary-button" onClick={event => void share(event.currentTarget)} aria-label={t(language, 'sharePlace')}>
      <Share2 size={17} aria-hidden="true" />{t(language, 'share')}
    </button>
    {manual && <div className="manual-place-link">
      <span role="status">{t(language, 'shareError')}</span>
      <ShareLinkField url={manual} label={t(language, 'copyLink')} selectOnOpen/>
    </div>}
  </>
}

interface Props {
  visited: boolean; onToggleVisited: () => void
  highlights: NearbyPlace[]; onExploreAround: () => void
  area: ScenicArea; language: Language; saved: boolean; nearby: (ScenicArea & { distance_km: number })[]
  neighborError: boolean; onRetryNeighbors: () => void; detailsError: boolean; onRetryDetails: () => void; onSelect: (slug: string) => void
  onToggleFavorite: (slug: string) => void; onClose: () => void; onCopied: () => void
  themeId?: string; backLabel?: string; savedEditor?: ReactNode
}
export default function AreaDetail({ area, language, saved, visited, onToggleVisited, nearby, highlights, onExploreAround, detailsError, onRetryDetails, neighborError, onRetryNeighbors, onSelect, onToggleFavorite, onClose, onCopied, backLabel, savedEditor, themeId }: Props) {
  const container = useRef<HTMLElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const headingId = useId()
  const guide = chooseGuide(area, language)
  const officialSource = ratingSourceUrl(area)
  const authorityHost = officialSource && new URL(officialSource).hostname
  const authority = authorityHost && (ratingAuthorities[authorityHost]?.[language] ?? authorityHost)
  const ratingSource = officialSource ?? (area.grade === '5A' && area.grade_snapshot ? 'https://github.com/tuansuwu/china-5a-scenic-areas' : undefined)
  const ratingDateLabel = !officialSource ? 'compilationAsOf' : authorityHost === 'wglj.sjz.gov.cn' ? 'rosterPublished' : 'rosterAsOf'
  const verified = hasVerifiedPosition(area)
  const pending = verified ? undefined : pendingNotes[area.slug]
  const name = placeName(area, language)
  const categories = getCategories(area)
  const subtype = subtypeName(area, language)
  const preferredDescription = language === 'en' ? area.description_en : area.description_zh
  const descriptionLanguage = preferredDescription ? language : language === 'en' ? 'zh' : 'en'
  const description = descriptionLanguage === 'en' ? area.description_en : area.description_zh
  const note = outingNote(area, language)
  const descriptionSource = area.description_sources?.[descriptionLanguage]
  const descriptionLicenseUrl = descriptionSource?.license_url || (descriptionSource?.license === 'CC BY-SA 4.0' ? 'https://creativecommons.org/licenses/by-sa/4.0/' : undefined)
  const source = area.coordinate_source === 'taiwan-tourism' ? 'taiwanTourism' : area.coordinate_source === 'hong-kong-afcd' ? 'hongKongAfcd' : area.coordinate_source

  useEffect(() => {
    const panel = container.current
    if (!panel) return
    panel.scrollTop = 0
    // A collapsed mobile sheet hides this section. Wait until the detail is
    // visible before moving focus so the preview and map remain usable.
    let focused = false
    const focusHeading = () => {
      if (focused || !panel.getClientRects().length) return
      focused = true
      heading.current?.focus({ preventScroll: true })
    }
    const frame = requestAnimationFrame(focusHeading)
    const observer = new ResizeObserver(focusHeading)
    observer.observe(panel)
    return () => { cancelAnimationFrame(frame); observer.disconnect() }
  }, [area.slug])

  const correction = new URL('https://github.com/zhaoguhong/seekscape/issues/new')
  const placeLink = new URL(location.pathname, location.origin)
  placeLink.searchParams.set('place', area.slug)
  correction.search = new URLSearchParams({
    template: 'data_correction.md',
    title: (language === 'zh' ? '地点纠错 · ' : 'Place correction · ') + name,
    body: [name + ' · ' + locationWithDistrict(area, language), placeLink.href,
      language === 'zh' ? '问题与建议' : 'Suggested correction', '',
      language === 'zh' ? '来源网址与日期' : 'Source URL and date', ''].join('\n\n'),
  }).toString()

  const descriptionBlock = <p className="place-description" lang={descriptionLanguage}>
          {description}
          {descriptionSource && <> <a className="rating-source-link" href={descriptionSource.url} target="_blank" rel="noreferrer">
            {descriptionSource.provider}{descriptionSource.source_language && descriptionSource.source_language !== language && (language === 'zh' ? '（英文来源）' : ' (Chinese source)')}
            <ArrowUpRight size={13}/>
          </a>{descriptionSource.translation_by && <> · {language === 'zh' ? '译写' : 'Translated by'} {descriptionSource.translation_by}</>}{descriptionSource.license && <> · {descriptionLicenseUrl ? <a className="rating-source-link" href={descriptionLicenseUrl} target="_blank" rel="noreferrer">{descriptionSource.license}</a> : descriptionSource.license}</>}</>}
        </p>

  return (
    <section ref={container} className="area-detail" aria-labelledby={headingId}>
      <div className="detail-topline">
        <button className="detail-back" onClick={onClose}><ArrowLeft size={16} />{backLabel ?? t(language, 'back')}</button>
        <button className="icon-button detail-close" onClick={onClose} aria-label={t(language, 'closeDetail')}><X size={19} /></button>
      </div>
      <div className="detail-landscape" aria-hidden="true"><div className="landscape-sun" /><div className="landscape-mountain landscape-mountain-back" /><div className="landscape-mountain landscape-mountain-front" /><div className="landscape-caption"><Mountain size={15} /><span>{t(language, area.country_codes?.length ? 'worldLandmarks' : 'chinaDestinations')}</span></div><span className="detail-grade">{area.grade ? `${area.grade} ${language === 'zh' ? '景区' : 'scenic area'}` : <><Compass size={12} />{t(language, categories[0])}</>}</span></div>
      <div className="detail-copy">
        <span className="eyebrow">{t(language, 'nextStop')}</span>
        <h2 id={headingId} ref={heading} tabIndex={-1}>{name}</h2>
        <p className="detail-location"><MapPin size={15} />{locationWithDistrict(area, language)}</p>
        <div className="detail-actions">
          <button className={`primary-button ${saved ? 'is-saved' : ''}`} onClick={() => onToggleFavorite(area.slug)}
            aria-pressed={saved} aria-describedby={headingId} title={t(language, saved ? 'unsavePlace' : 'savePlace', { name })}>
            {saved ? <Check size={17} aria-hidden="true" /> : <Bookmark size={17} aria-hidden="true" />}
            {t(language, saved ? 'alreadySaved' : 'addSaved')}
          </button>
          <PlaceShareButton key={area.slug + ':' + language + ':' + themeId}
            area={area} language={language} themeId={themeId} onCopied={onCopied}/>
        </div>
        <button type="button" className="text-button visited-toggle" onClick={onToggleVisited} aria-pressed={visited}>
          {visited && <Check size={14} aria-hidden="true"/>}{t(language, visited ? 'visited' : 'markVisited')}</button>
        <p className="detail-note">{t(language, positionLabel(area))}{pending && ' ' + pending[language]}</p>
        {pending?.places && <div className="nearby-places">
          <h3>{language === 'zh' ? '分别查看这些地点' : 'View individual places'}</h3>
          {pending.places.map(place => <button type="button" key={place.slug} onClick={() => onSelect(place.slug)}>
            <span><strong>{place[language]}</strong></span><ArrowRight size={15} aria-hidden="true" />
          </button>)}
        </div>}
        {area.duplicate_of && <button className="text-button" onClick={() => onSelect(area.duplicate_of!)}>{language === 'zh' ? '查看同一地点的主条目' : 'Open the main entry for this place'}<ArrowRight size={14}/></button>}
        {verified && <PlaceMapLinks key={'maps-' + area.slug} area={area} language={language}/>}
        <ThemeContext key={'theme-' + area.slug} id={themeId} slug={area.slug} language={language}
          description={preferredDescription || note?.text || description}/>
        {!preferredDescription && note && <p className="place-description">{note.text}{' '}
          <a className="rating-source-link" href={note.source} target="_blank" rel="noreferrer">{language === 'zh' ? '景区资料' : 'Site reference'}<ArrowUpRight size={12}/></a></p>}
        {description && (preferredDescription ? descriptionBlock : <details key={area.slug + language}><summary>{language === 'zh' ? '查看英文原文' : 'Read original Chinese'}</summary>{descriptionBlock}</details>)}
        {language === 'en' && area.name_en_source === 'transliteration' && <p className="place-description">{area.name_zh} · {t(language, 'nameTransliteration')}</p>}
        {area.official_visitor_url && <a className="rating-source-link" href={area.official_visitor_url} target="_blank" rel="noreferrer">
          {language === 'zh' ? '文化和旅游部景区介绍' : 'Official visitor profile (Chinese)'}<ArrowUpRight size={13}/></a>}
        {guide && <a className="guide-link" href={guide.url} hrefLang={guide.language} data-link-language={guide.language} target="_blank" rel="noreferrer"><span><strong>{t(language, guide.kind === 'sourceInfo' ? 'readSource' : 'readMore')}</strong><small>{guide.provider === 'Wikipedia' ? t(language, 'wikipedia') : guide.provider} · {t(language, guide.kind)} · {t(language, guide.language === 'zh' ? 'linkChinese' : 'linkEnglish')}</small>{guide.isFallback && <small className="link-fallback">{t(language, 'linkFallback', { language: t(language, guide.language === 'zh' ? 'linkChinese' : 'linkEnglish') })}</small>}</span><ArrowUpRight size={20} /></a>}
        {([{ title: 'siteHighlights', places: highlights }, { title: 'otherDestinations', places: nearby }] as const).map(({ title, places }) =>
          places.length > 0 && <div className="nearby-places" key={title}>
            <h3>{t(language, title)}</h3>
            {title === 'siteHighlights' && [...new Set(places.map(relationSource).filter(url => !!url))].map(url =>
              <a key={url} href={url} className="rating-source-link" target="_blank" rel="noreferrer">{language === 'zh' ? '景区资料' : 'Site reference'}<ArrowUpRight size={12}/></a>)}
            {places.map(place => <button key={place.slug} onClick={() => onSelect(place.slug)}>
              <span>
                <strong>{placeName(place, language)}</strong>
                <small>{nearbyLine(place, language)} · {t(language, 'straightDistance', { distance: place.distance_km < .1 ? '<0.1' : place.distance_km.toFixed(1) })}</small>
              </span>
              <ArrowRight size={15} aria-hidden="true" />
            </button>)}
          </div>
        )}
        {verified && <button className="text-button explore-around" onClick={onExploreAround}>
          {t(language, 'exploreAround')}<ArrowRight size={15} />
        </button>}
        {savedEditor}
        <dl className="detail-facts">
          <div><dt>{t(language, 'categoryFact')}</dt><dd>{categories.map((item) => t(language, item)).join(' · ')}{subtype && subtype !== t(language, categories[0]) && <span className="fact-note">{subtype}</span>}</dd></div>
          <div><dt>{t(language, 'scopeFact')}</dt><dd>{area.trail_kind ? t(language, area.trail_kind === 'segment' ? 'trailSegment' : 'trailRoute') : t(language, getScope(area))}</dd></div>
          {!area.country_codes?.length && <div><dt>{t(language, 'gradeFact')}</dt><dd>{area.grade ?? t(language, 'unrated')}{area.grade_proposal && <span className="fact-note">
            {language === 'zh' ? '拟评 ' + area.grade_proposal.grade + '，正式认定待核' : 'Proposed ' + area.grade_proposal.grade + ' designation, pending confirmation'} · {area.grade_proposal.date}
            <a className="rating-source-link" href={area.grade_proposal.url} target="_blank" rel="noreferrer">{language === 'zh' ? '文旅部公示' : 'Ministry notice'}<ArrowUpRight size={13}/></a>
          </span>}{area.grade && <span className="fact-note">{t(language, 'ratedEntity')} · {area.grade_official_name || area.name_zh}<br/>{t(language, ratingDateLabel)} · {area.grade_snapshot ?? t(language, 'notProvided')}</span>}{ratingSource && <a className="rating-source-link" href={ratingSource} target="_blank" rel="noreferrer">{authority ? t(language, 'ratingSource') + ' · ' + authority : t(language, 'ratingCompilation')}<ArrowUpRight size={13} /></a>}</dd></div>}
          {area.elevation_m !== undefined && <div><dt>{t(language, 'elevation')}</dt><dd>{area.elevation_m.toLocaleString()} m</dd></div>}
          {area.trail_endpoints && <>
            <div><dt>{t(language, 'trailStart')}</dt><dd>{area.trail_endpoints.start[language]}</dd></div>
            <div><dt>{t(language, 'trailFinish')}</dt><dd>{area.trail_endpoints.finish[language]}
              <a className="rating-source-link" href={area.trail_endpoints.source_url} target="_blank" rel="noreferrer">{t(language, 'trailOfficialMap')}<ArrowUpRight size={13}/></a>
            </dd></div>
          </>}
          {area.length_km !== undefined && <div><dt>{t(language, 'trailLength')}</dt><dd>{area.length_km} km{area.segment_count && area.segment_count > 1 && <span className="fact-note">{t(language, 'segmentCount', { count: area.segment_count })}</span>}</dd></div>}
          {['yes', 'no'].includes(area.fee ?? '') && <div><dt>{t(language, 'feeFact')}</dt><dd>{t(language, area.fee === 'yes' ? 'feeYes' : 'feeNo')}<span className="fact-note">{t(language, 'sourceFactsNote')}</span></dd></div>}
          {['yes', 'no', 'limited'].includes(area.wheelchair ?? '') && <div><dt>{t(language, 'wheelchairFact')}</dt><dd>{t(language, area.wheelchair === 'yes' ? 'wheelchairYes' : area.wheelchair === 'no' ? 'wheelchairNo' : 'wheelchairLimited')}<span className="fact-note">{t(language, 'sourceFactsNote')}</span></dd></div>}
        </dl>
        {neighborError && <div className="detail-fetch-error" role="status"><p>{t(language, 'nearbyLoadError')}</p><button className="text-button" onClick={onRetryNeighbors}>{t(language, 'retry')}</button></div>}
        {detailsError && <div className="detail-fetch-error" role="status"><p>{t(language, 'dataDetailsError')}</p><button className="text-button" onClick={onRetryDetails}>{t(language, 'retry')}</button></div>}
        {verified && <div className="detail-note"><MapPin size={16} /><p>{area.coordinate_source === 'manual' && <>{t(language, 'approximateNote')} </>}{t(language, 'representativeNote')}{categories.includes('mountain') && <> {t(language, 'mountainNote')}</>}{categories.includes('hiking') && <> {t(language, 'trailNote')}</>}</p></div>}
        <details key={area.slug} className="detail-source-record">
          <summary>{t(language, 'sourceDetails')}<ChevronDown size={16} /></summary>
          <dl className="detail-facts">
            <div><dt>{t(language, 'regionFact')}</dt><dd>{locationWithDistrict(area, language)}</dd></div>
            <div><dt>{verified ? t(language, 'coordinateSource') : language === 'zh' ? '待核的原位置来源' : 'Original location source under review'}</dt><dd>{area.coordinate_source_url
              ? <a className="rating-source-link" href={area.coordinate_source_url} target="_blank" rel="noreferrer">{t(language, source)}<ArrowUpRight size={13} /></a>
              : t(language, source)}{area.coordinate_review_url && <a href={area.coordinate_review_url} className="rating-source-link" target="_blank" rel="noreferrer">{language === 'zh' ? '核对景区身份的来源' : 'Source identifying the scenic area'}<ArrowUpRight size={13}/></a>}</dd></div>
            {area.source_snapshot && <div><dt>{t(language, 'sourceSnapshot')}</dt><dd>{area.source_snapshot}</dd></div>}
            <div><dt>{t(language, 'locationFact')}</dt><dd className="coordinate-value">{verified ? Math.abs(area.longitude).toFixed(4) + (area.longitude < 0 ? '° W · ' : '° E · ') + Math.abs(area.latitude).toFixed(4) + (area.latitude < 0 ? '° S' : '° N') : t(language, 'coordinatePending')}</dd></div>
          </dl>
          <a className="rating-source-link" href={correction.href} target="_blank" rel="noreferrer">{language === 'zh' ? '报告地点问题' : 'Report a place issue'}<ArrowUpRight size={13}/></a>
        </details>

        <p className="detail-footer">{t(language, 'favoriteNote')}</p>
      </div>
    </section>
  )
}
