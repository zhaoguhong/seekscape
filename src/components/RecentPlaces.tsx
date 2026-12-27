import { useEffect, useState } from 'react'
import { History } from 'lucide-react'
import { locationName, placeName, type ScenicArea } from '../lib/scenic.ts'
import type { Language } from '../lib/i18n.ts'
import { followSiteLink } from '../lib/site-navigation.ts'
import './RecentPlaces.css'

type Visit = { slug: string } & Record<Language, { name: string; location: string; city: string }>

// Lives only in this page. Keep public display labels, never a query, GPS
// coordinates, a map camera or an entire place with its attached metadata.
let recent: Visit[] = []
export function useRememberPlace(area?: ScenicArea) {
	useEffect(() => {
		if (!area || recent[0]?.slug === area.slug) return
		const display = (language: Language) => {
			const location = locationName(area, language)
			const city = (language === 'zh' ? area.city_zh : area.city_en) || location
			return { name: placeName(area, language), location, city }
		}
		recent = [
			{ slug: area.slug, zh: display('zh'), en: display('en') },
			...recent.filter((row) => row.slug !== area.slug).slice(0, 2),
		]
	}, [area])
}

// Mount only while the user is looking for a place with an empty search box.
export default function RecentPlaces({
	language,
	focusSearch,
	onOpen,
}: {
	language: Language
	focusSearch: () => void
	onOpen?: (slug: string) => void
}) {
	const [visits, setVisits] = useState(recent)
	if (!visits.length) return null
	const zh = language === 'zh'
	const label = zh ? '最近看过' : 'Recently viewed'
	const stacked = visits.some((row) => row[language].name.length > (zh ? 7 : 11))
	return (
		<section
			className="recent-places"
			data-stacked={stacked}
			aria-label={label}
			onKeyDown={(event) => {
				if (event.key === 'Escape') {
					event.preventDefault()
					focusSearch()
				}
				if (onOpen && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
					const buttons = [...event.currentTarget.querySelectorAll<HTMLElement>('[data-recent-place]')]
					const i = buttons.indexOf(event.target as HTMLElement)
					if (i < 0) return
					event.preventDefault()
					if (event.key === 'ArrowUp' && !i) focusSearch()
					else buttons[i + (event.key === 'ArrowUp' ? -1 : 1)]?.focus()
				}
			}}
		>
			<span>
				<History size={14} aria-hidden="true" />
				{label}
			</span>
			<button
				type="button"
				className="text-button"
				aria-label={zh ? '清空最近看过的地点' : 'Clear recently viewed places'}
				onMouseDown={(e) => e.preventDefault()}
				onClick={() => {
					recent = []
					setVisits([])
					focusSearch()
				}}
			>
				{zh ? '清空' : 'Clear'}
			</button>
			<div>
				{visits.map((row) => {
					const { name, location, city } = row[language]
					const title = [name, location].filter(Boolean).join(' · ')
					const content = (
						<>
							<strong>{name}</strong>
							<small>{stacked ? city : location}</small>
						</>
					)
					const props = {
						'data-recent-place': row.slug,
						title,
						'aria-label': title,
						onMouseDown: (event: React.MouseEvent) => event.preventDefault(),
					}
					return onOpen ? (
						<button key={row.slug} type="button" {...props} onClick={() => onOpen(row.slug)}>
							{content}
						</button>
					) : (
						<a
							key={row.slug}
							{...props}
							href={'?' + new URLSearchParams({ place: row.slug, lang: language })}
							onClick={followSiteLink}
						>
							{content}
						</a>
					)
				})}
			</div>
		</section>
	)
}
