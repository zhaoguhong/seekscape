import { useMemo, useRef, useState } from 'react'
import { t, type Language } from '../lib/i18n.ts'
import { matchesSearch, normalizeSearch, placeName, type ScenicArea } from '../lib/scenic.ts'
import ListLocation from './ListLocation.tsx'

export default function PlaceChoices({ choices, language, byId, searchLabel, checked, onChange }: {
  choices: string[]
  language: Language
  byId: Map<string, ScenicArea>
  searchLabel: string
  checked: (slug: string) => boolean
  onChange: (slug: string, included: boolean) => void
}) {
  const list = useRef<HTMLDivElement>(null)
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(30)
  const results = useMemo(() => {
    const value = normalizeSearch(query)
    if (!value) return choices
    return choices.filter(slug => {
      const place = byId.get(slug)
      return place ? matchesSearch(place, query) : normalizeSearch(slug).includes(value)
    })
  }, [choices, byId, query])
  return <>
    <input type="search" aria-label={searchLabel} placeholder={searchLabel}
      autoComplete="off" spellCheck={false} value={query} onChange={event => {
        setQuery(event.target.value)
        setLimit(30)
        if (list.current) list.current.scrollTop = 0
      }}/>
    <div className="member-choices" ref={list}>
      {!results.length && <p role="status">{t(language, 'noResults')}</p>}
      {results.slice(0, limit).map(slug => {
        const place = byId.get(slug)
        const included = checked(slug)
        return <label key={slug} className={included ? 'included' : undefined}>
          <input type="checkbox" checked={included} onChange={event => onChange(slug, event.target.checked)}/>
          <span>{place ? placeName(place, language) : slug}
            {place && <ListLocation place={place} language={language}/>}
          </span>
        </label>
      })}
      {limit < results.length && <button type="button" className="text-button" onClick={() => setLimit(n => n + 30)}>{t(language, 'morePlaces')}</button>}
    </div>
  </>
}
