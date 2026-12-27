import { useId, useLayoutEffect, useRef } from 'react'
import { ChevronRight, X } from 'lucide-react'
import { t, type Language } from '../lib/i18n.ts'
import { getCategories, locationWithDistrict, placeName, type ScenicArea } from '../lib/scenic.ts'
import './MapOverlap.css'

interface Props {
	places: ScenicArea[]
	selected?: string
	favorites: Set<string>
	language: Language
	onSelect: (slug: string) => void
	onClose: () => void
}

export default function MapOverlap({ places, selected, favorites, language, onSelect, onClose }: Props) {
	const zh = language === 'zh'
	const title = useId()
	const hint = useId()
	const ref = useRef<HTMLDialogElement>(null)
	useLayoutEffect(() => {
		const dialog = ref.current!
		dialog.showModal()
		dialog.querySelector<HTMLButtonElement>('li button')?.focus({ preventScroll: true })
		return () => dialog.close()
	}, [])
	const shared = places.every((p) => p.latitude === places[0].latitude && p.longitude === places[0].longitude)
	return (
		<dialog
			ref={ref}
			className="map-overlap"
			aria-labelledby={title}
			aria-describedby={hint}
			onCancel={(event) => {
				event.preventDefault()
				onClose()
			}}
			onClick={(event) => {
				if (event.target === event.currentTarget) onClose()
			}}
		>
			<header>
				<h2 id={title}>{zh ? '选择地点' : 'Choose a place'}</h2>
				<button type="button" aria-label={zh ? '关闭地点选择' : 'Close place picker'} onClick={onClose}>
					<X size={19} />
				</button>
			</header>
			<p id={hint}>
				{shared
					? zh
						? `这 ${places.length} 个地点共用同一组坐标，出发前请核对位置。`
						: `These ${places.length} places share coordinates. Check the location before you go.`
					: zh
						? `这里有 ${places.length} 个重叠的标记。`
						: `${places.length} markers overlap here.`}
			</p>
			<ul
				onKeyDown={(event) => {
					if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
					event.preventDefault()
					const row = (event.target as HTMLElement).closest('li')
					const next = event.key === 'ArrowDown' ? row?.nextElementSibling : row?.previousElementSibling
					next?.querySelector('button')?.focus()
				}}
			>
				{places.map((area) => (
					<li key={area.slug}>
						<button
							type="button"
							aria-current={area.slug === selected || undefined}
							onClick={() => {
								ref.current?.close()
								onSelect(area.slug)
							}}
						>
							<span>
								<strong>{placeName(area, language)}</strong>
								<small>
									{[
										locationWithDistrict(area, language),
										t(language, getCategories(area)[0]),
										favorites.has(area.slug) && t(language, 'savedLegend'),
										area.slug === selected && (zh ? '当前地点' : 'Current place'),
									]
										.filter(Boolean)
										.join(' · ')}
								</small>
							</span>
							<ChevronRight size={17} aria-hidden="true" />
						</button>
					</li>
				))}
			</ul>
		</dialog>
	)
}
