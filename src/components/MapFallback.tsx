import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { t, type Language } from '../lib/i18n.ts'
import { fallbackPlot, fallbackPlaces, pinLabels } from '../lib/map-fallback.ts'
import type { SearchCenter } from '../lib/map-layout.ts'
import { locationName, placeName, type ScenicArea } from '../lib/scenic.ts'
import './MapFallback.css'

interface Props {
	areas: ScenicArea[]
	selected?: ScenicArea
	searchCenter?: SearchCenter
	favorites: Set<string>
	language: Language
	onSelect: (slug: string) => void
}

export default function MapFallback({ areas, selected, searchCenter, favorites, language, onSelect }: Props) {
	const { places, truncated } = useMemo(() => fallbackPlaces(areas, selected, favorites), [areas, selected, favorites])
	const frame = useRef<HTMLDivElement>(null)
	const plot = useRef<HTMLDivElement>(null)
	const [size, setSize] = useState({ width: 0, height: 0 })

	// The retry strip stays in its original component and works even if this
	// chunk never loads. Reserve its measured height, including wrapped text.
	useLayoutEffect(() => {
		const host = frame.current,
			chart = plot.current
		if (!host || !chart) return
		const status = host.nextElementSibling
		if (!(status instanceof HTMLElement) || !status.classList.contains('map-status')) return
		const notice = host.parentElement?.querySelector<HTMLElement>('.map-location-status')
		const measure = () => {
			status.style.setProperty('--location-inset', notice?.offsetHeight ? notice.offsetHeight + 6 + 'px' : '0px')
			const top = Math.max(status.getBoundingClientRect().bottom, notice?.getBoundingClientRect().bottom ?? 0)
			host.style.setProperty('--plot-inset', Math.ceil(top - host.getBoundingClientRect().top) + 6 + 'px')
			const width = chart.clientWidth,
				height = chart.clientHeight
			if (size.width !== width || size.height !== height) setSize({ width, height })
		}
		measure()
		const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(measure)
		if (observer) {
			for (const node of [host, status, chart, notice]) if (node) observer.observe(node)
		} else window.addEventListener('resize', measure)
		return () => {
			observer?.disconnect()
			window.removeEventListener('resize', measure)
			status.style.removeProperty('--location-inset')
		}
	})
	if (!places.length) return null

	const { pins, center } = fallbackPlot(places, size.width, size.height, searchCenter)
	const names = pins.map((pin) => placeName(pin.places[0], language))
	const labels = pinLabels(pins, names, size.width, size.height, center)
	const count = t(language, 'pointCount', { count: places.length })
	const title = language === 'zh' ? '位置简图' : 'Location sketch'
	return (
		<div className="map-fallback" ref={frame} role="group" aria-label={title}>
			<div className="map-fallback-content" style={{ visibility: pins.length ? undefined : 'hidden' }}>
				<p className="map-fallback-info">
					<strong>
						{language === 'zh' ? '↑ 北' : '↑ N'} · {title} ·{' '}
						{truncated ? (language === 'zh' ? '仅示 ' : 'Showing only ') : ''}
						{count}
					</strong>
					<span>
						{language === 'zh'
							? '仅示相对方位，无底图或路线，不能量距。'
							: 'Relative positions only. No basemap or routes. Not to scale.'}
					</span>
				</p>
				<div className="map-fallback-plot" ref={plot}>
					{center && (
						<span
							className="search-center-dot"
							style={{ left: center.x, top: center.y }}
							role="img"
							aria-label={searchCenter?.label}
						/>
					)}
					{pins.map(({ x, y, places: group }, i) => {
						const area = group[0]
						const name = names[i]
						const active = area.slug === selected?.slug
						const { hidden, ...label } = labels[i]
						const style = { left: x, top: y }
						const pin = (
							<>
								<span
									className="sketch-dot"
									aria-hidden="true"
									data-selected={active}
									data-saved={favorites.has(area.slug)}
								>
									{group.length > 1 ? group.length : null}
								</span>
								<span className="sketch-name" aria-hidden="true" style={label} data-crowded={hidden}>
									{name}
								</span>
							</>
						)
						if (group.length === 1)
							return (
								<button
									className="sketch-pin"
									key={area.slug}
									type="button"
									style={style}
									aria-label={name}
									aria-pressed={active}
									title={[name, locationName(area, language)].filter(Boolean).join(' · ')}
									data-sketch-id={area.slug}
									onClick={() => onSelect(area.slug)}
								>
									{pin}
								</button>
							)
						const prompt = t(language, 'pointCount', { count: group.length }) + ' · ' + name
						// Keep focus and the keyboard option order when another member
						// becomes the representative of the same group.
						const options = [...group].sort(
							(a, b) =>
								placeName(a, language).localeCompare(placeName(b, language), language) || a.slug.localeCompare(b.slug),
						)
						return (
							<label className="sketch-pin" key={options[0].slug} style={style}>
								{pin}
								<select
									aria-label={prompt}
									value={active ? area.slug : ''}
									onChange={(event) => onSelect(event.target.value)}
								>
									<option value="" disabled>
										{prompt}
									</option>
									{options.map((place) => (
										<option value={place.slug} key={place.slug}>
											{placeName(place, language)} · {locationName(place, language)}
										</option>
									))}
								</select>
							</label>
						)
					})}
				</div>
			</div>
		</div>
	)
}
