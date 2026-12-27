import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, ChevronDown, ChevronRight, Search, X } from 'lucide-react'
import { useCityDirectory } from '../hooks/useCityDirectory.ts'
import {
	destinationName,
	destinationUrl,
	exactDestinations,
	findDestinations,
	type Destination,
	type SearchRequest,
} from '../lib/destination-search.ts'
import { activities } from '../lib/place-activity.ts'
import { cityCoverage } from '../lib/city-coverage.ts'
import { t, type Language } from '../lib/i18n.ts'
import { getRegion, regionName } from '../lib/regions.ts'
import { normalizeSearch } from '../lib/search-normalize.ts'
import { followSiteLink, followsInPlace } from '../lib/site-navigation.ts'
import SearchInput from './SearchInput.tsx'
import './DestinationPicker.css'

export interface PickerProps extends Pick<SearchRequest, 'category' | 'grade' | 'outings' | 'activity'> {
	language: Language
	initialRegion?: string
	current?: Destination
	query?: string
	filtered?: boolean
	onChoose?: (place: Destination) => void
	onClose: () => void
}

// These are examples spanning different regions, not a popularity ranking.
const examples = ['北京', '杭州', '成都', '西安', '苏州', '桂林', '香港', '台北']

export default function DestinationPicker({
	language,
	initialRegion,
	current,
	query = '',
	category,
	grade,
	outings,
	activity,
	filtered,
	onChoose,
	onClose,
}: PickerProps) {
	const [term, setTerm] = useState(query)
	const [showDistricts, setShowDistricts] = useState(false)
	const [region, setRegion] = useState(initialRegion || '')
	const { directory, failed, retry } = useCityDirectory(true)
	const dialog = useRef<HTMLDialogElement>(null)
	const heading = useRef<HTMLHeadingElement>(null)
	const input = useRef<HTMLInputElement>(null)
	const pendingKey = useRef<string | undefined>(undefined)
	const body = useRef<HTMLDivElement>(null)
	const id = useId()
	const zh = language === 'zh'
	const searching = !!normalizeSearch(term)
	const all = useMemo(
		() => findDestinations(term, directory, searching ? '' : region),
		[term, directory, region, searching],
	)
	const shown = region && !searching ? getRegion(region) : undefined
	const local = !searching && !shown ? current : undefined
	const localRegion = local && getRegion(local.region)
	const localCities = local && directory?.regions[local.region]
	const subdivisions = localCities?.find((row) => row.city === (local?.city || localRegion?.name_zh))?.districts
	const districtChoices = useMemo(
		() =>
			(subdivisions ?? [])
				.map(([district, en]) => ({ district, en, label: zh ? district : en || district }))
				.sort((a, b) => a.label.localeCompare(b.label, language)),
		[subdivisions, language, zh],
	)
	const wholeCity = local && { region: local.region, city: local.city, en: local.en }
	const activeRegion = shown && { region, city: '', en: shown.name_en }
	const selected = [
		activity && activities[activity].label[language],
		category && t(language, category),
		grade,
		outings && t(language, outings === 'museum' ? 'museumIntent' : outings),
	]
		.filter(Boolean)
		.join(' · ')
	const coverage = useMemo(
		() => (filtered || outings ? undefined : cityCoverage(directory, category, activity, grade)),
		[directory, category, activity, grade, outings, filtered],
	)
	// Keep exact text matching in its original order. In the browsing grids
	// put the largest matching collections first and keep every region.
	const grid = useMemo(() => {
		if (searching) return []
		const rows = shown ? [...all] : all.filter((row) => !row.city)
		return coverage ? rows.sort((a, b) => (coverage.count(b) ?? 0) - (coverage.count(a) ?? 0)) : rows
	}, [all, shown, coverage, searching])
	const featured =
		directory && !searching && !shown
			? (coverage?.featured ?? examples.flatMap((name) => exactDestinations(name, directory)))
			: []
	function total(row: Destination) {
		const n = coverage?.count(row)
		return (
			n !== undefined && (
				<span className="destination-count" data-count={n}>
					{n.toLocaleString(language)}
				</span>
			)
		)
	}
	useEffect(() => {
		const node = dialog.current!
		const previous = document.activeElement
		node.showModal()
		if (window.matchMedia('(pointer: fine)').matches) input.current?.focus()
		else heading.current?.focus({ preventScroll: true })
		return () => {
			node.close()
			if (previous instanceof HTMLElement && previous.isConnected && previous.getClientRects().length)
				previous.focus({ preventScroll: true })
		}
	}, [])
	useEffect(() => {
		if (body.current) body.current.scrollTop = 0
	}, [term, region])
	function moveToResult(key: string) {
		const first = body.current?.querySelector<HTMLElement>('[data-destination]')
		if (searching && key === 'Enter' && (all.length === 1 || exactDestinations(term, directory).length === 1))
			first?.click()
		else first?.focus()
	}
	useEffect(() => {
		if (!pendingKey.current || (!directory && !failed)) return
		const key = pendingKey.current
		pendingKey.current = undefined
		if (document.activeElement === input.current) moveToResult(key)
	}, [directory, failed])
	function choose(row: Destination, label?: string, context = false) {
		const name = label || destinationName(row, language)
		return (
			<a
				data-destination={row.district || row.city || row.region}
				key={row.region + '/' + row.city + '/' + row.district}
				href={destinationUrl(row, language, { category, grade, outings, activity })}
				onClick={(e) => {
					if (!followsInPlace(e)) return
					if (onChoose) {
						e.preventDefault()
						onChoose(row)
					} else followSiteLink(e)
					onClose()
				}}
			>
				<span>
					{name}
					{context && (
						<small>
							{row.city || row.district
								? regionName(getRegion(row.region)!, language)
								: zh
									? '全部地区'
									: 'Whole region'}
						</small>
					)}
					{(!label || shown) && total(row)}
				</span>
				{(context || (label && !row.district && shown)) && <ArrowRight size={15} aria-hidden="true" />}
			</a>
		)
	}
	function showRegion(next: string) {
		setTerm('')
		setRegion(next)
		heading.current?.focus({ preventScroll: true })
	}
	return (
		<dialog
			ref={dialog}
			className="destination-picker"
			aria-labelledby={id}
			onKeyDown={(e) => {
				if (e.key === 'Escape' && !e.nativeEvent.isComposing) {
					e.preventDefault()
					e.stopPropagation()
					onClose()
				}
			}}
			onCancel={(e) => {
				e.preventDefault()
				onClose()
			}}
			onClick={(e) => {
				if (e.target === e.currentTarget) onClose()
			}}
		>
			<div className="destination-inner">
				<div className="destination-title">
					{shown && (
						<button type="button" aria-label={zh ? '返回全部地区' : 'Back to regions'} onClick={() => showRegion('')}>
							<ArrowLeft size={18} />
						</button>
					)}
					<h2 ref={heading} id={id} tabIndex={-1}>
						{shown ? regionName(shown, language) : zh ? '想去哪儿？' : 'Where to?'}
					</h2>
					{selected && <small>{selected}</small>}
					<button type="button" aria-label={zh ? '关闭城市选择' : 'Close destination picker'} onClick={onClose}>
						<X size={20} />
					</button>
				</div>
				<div className="destination-input">
					<Search size={17} aria-hidden="true" />
					<SearchInput
						inputRef={input}
						aria-label={zh ? '搜索城市或地区' : 'Find a city or region'}
						value={term}
						autoComplete="off"
						enterKeyHint="search"
						placeholder={zh ? '城市、区县或拼音' : 'City, district or region'}
						onValueChange={(value) => {
							pendingKey.current = undefined
							setTerm(value)
						}}
						onBlur={() => {
							pendingKey.current = undefined
						}}
						onKeyDown={(e) => {
							pendingKey.current = undefined
							if (!['Enter', 'ArrowDown'].includes(e.key)) return
							e.preventDefault()
							if (searching && !directory && !failed && !exactDestinations(term).length) pendingKey.current = e.key
							else moveToResult(e.key)
						}}
					/>
					{term && (
						<button
							type="button"
							aria-label={t(language, 'clearSearch')}
							onClick={() => {
								setTerm('')
								input.current?.focus()
							}}
						>
							<X size={16} />
						</button>
					)}
				</div>
				<div
					ref={body}
					className="destination-body"
					onKeyDown={(event) => {
						if (!['ArrowUp', 'ArrowDown'].includes(event.key)) return
						const rows = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[data-destination]'))
						const i = rows.indexOf(event.target as HTMLElement)
						if (i < 0) return
						event.preventDefault()
						if (!i && event.key === 'ArrowUp') input.current?.focus()
						else rows[i + (event.key === 'ArrowUp' ? -1 : 1)]?.focus()
					}}
				>
					{failed && (
						<button className="text-button" onClick={retry}>
							{zh ? '城市列表未能加载，重试' : 'Cities unavailable. Retry'}
						</button>
					)}
					{!directory && !failed && <p role="status">{zh ? '正在载入城市和区县…' : 'Loading cities and districts…'}</p>}
					{local && wholeCity && localRegion && (
						<>
							<div className="destination-current">
								{districtChoices.length ? (
									<button
										type="button"
										data-destination="districts"
										aria-expanded={showDistricts}
										onClick={() => setShowDistricts((value) => !value)}
									>
										{destinationName(wholeCity, language)} · {zh ? '选区县' : 'Districts'}
										<ChevronDown aria-hidden="true" size={14} />
									</button>
								) : !local.city && localCities?.some((row) => row.city && row.city !== localRegion.name_zh) ? (
									<button type="button" data-destination="cities" onClick={() => showRegion(local.region)}>
										{regionName(localRegion, language)} · {zh ? '选城市' : 'Cities'}
										<ChevronRight aria-hidden="true" size={14} />
									</button>
								) : null}
								{local.district && choose(wholeCity, zh ? '全市' : 'Whole city')}
								{choose({ region: '', city: '', en: '' }, zh ? '不限地区' : 'All regions')}
							</div>
							{showDistricts && !!districtChoices.length && (
								<div className="destination-grid districts">
									{districtChoices.map(({ district, en, label }) =>
										choose({ ...wholeCity, district, districtEn: en }, label),
									)}
								</div>
							)}
						</>
					)}
					{coverage && (
						<p className="destination-count-hint">
							{zh ? '数字表示收录的旅行地点记录数' : 'Counts show listed travel records'}
						</p>
					)}
					{searching ? (
						<div className="destination-matches">
							{all.map((row) => choose(row, undefined, true))}
							{!all.length && directory && (
								<p role="status">
									{zh ? '没找到，试试省份、完整市名或区县名。' : 'Try a region, full city or district name.'}
								</p>
							)}
						</div>
					) : shown && activeRegion ? (
						<>
							<div className="destination-all">
								{choose(activeRegion, zh ? '查看' + regionName(shown, language) + '全境' : 'All of ' + shown.name_en)}
							</div>
							<div className="destination-grid cities">{grid.map((row) => choose(row))}</div>
						</>
					) : (
						<>
							{featured.length > 0 && (
								<>
									<h3>
										{coverage
											? zh
												? '有匹配地点的城市'
												: 'Cities with matches'
											: zh
												? '从这几座城市开始'
												: 'Cities to explore'}
									</h3>
									<div className="destination-grid featured">{featured.map((row) => choose(row))}</div>
								</>
							)}
							<h3>{zh ? '按地区找' : 'Browse by region'}</h3>
							<div className="destination-grid">
								{grid.map((row) =>
									directory?.regions[row.region]?.some(
										(item) => item.city && item.city !== getRegion(row.region)?.name_zh,
									) ? (
										<button
											key={row.region}
											type="button"
											data-destination={row.region}
											onClick={() => showRegion(row.region)}
										>
											<span>
												{destinationName(row, language)}
												{total(row)}
											</span>
											<ChevronRight size={13} aria-hidden="true" />
										</button>
									) : (
										choose(row)
									),
								)}
							</div>
						</>
					)}
				</div>
			</div>
		</dialog>
	)
}
