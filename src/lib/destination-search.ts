import { activityFor, activityQuery, type Activity } from './place-activity.ts'
import { interestCategory, searchIntent } from './home-search.ts'
import type { LocalDirectory } from './local-catalog.ts'
import type { Interest, NearbyView } from './nearby-discovery.ts'
import { distanceKm, hasVerifiedPosition, nearbyRadii } from './geo.ts'
import { t, type Language } from './i18n.ts'
import type { PlaceCategory, ScenicArea } from './place-types.ts'
import { getRegion, REGIONS, regionName, shortCity, shortProvince } from './regions.ts'
import { hasLocationQualifier, normalizeSearch } from './scenic.ts'
import type { Topic } from './themes.ts'

export interface Destination {
	region: string
	city: string
	en: string
	district?: string
	districtEn?: string
}
export interface SearchRequest {
	term: string
	topic: Topic | ''
	destinations: Destination[]
	around?: NeighborhoodOptions
	here?: NeighborhoodOptions
	activity?: Activity
	category?: PlaceCategory
	grade?: string
	outings?: Interest
}

export function destinationName(place: Destination, language: Language) {
	const city = place.city
		? language === 'zh'
			? place.city
			: place.en || place.city
		: regionName(getRegion(place.region)!, language)
	if (!place.district) return city
	return language === 'zh' ? city + place.district : (place.districtEn || place.district) + ', ' + city
}

export function destinationUrl(
	place: Pick<Destination, 'region' | 'city' | 'district'>,
	language: Language,
	{
		category,
		grade,
		outings,
		activity,
		expandedDetails,
	}: Pick<SearchRequest, 'category' | 'grade' | 'outings' | 'activity'> & { expandedDetails?: boolean } = {},
) {
	const params = new URLSearchParams({ view: 'explore' })
	if (place.region) params.set('region', place.region)
	if (place.city) params.set('city', place.city)
	if (place.district) params.set('district', place.district)
	if (category) params.set('type', category)
	if (activity) params.set('q', activityQuery(activity, language))
	if (grade) params.set('grade', grade)
	if (outings) params.set('outings', outings)
	else if (activity && !place.region && !place.city) params.set('outings', 'all')
	if (expandedDetails) params.set('details', '1')
	params.set('lang', language)
	return '?' + params
}

const regions = REGIONS.map((r) => ({
	region: r.id,
	city: '',
	en: r.name_en,
	names: [...new Set([r.name_zh, shortProvince(r.name_zh), r.pinyin, r.name_en, ...r.aliases].map(normalizeSearch))],
}))

function buildIndex(directory: LocalDirectory) {
	const cities = REGIONS.flatMap((province) =>
		(directory.regions[province.id] ?? []).flatMap((item) => {
			if (!item.city || item.city === province.name_zh) return []
			const { city, en } = item
			const local = shortCity(city)
			const shortEnglish = en.replace(/ (?:City|County|Prefecture)$/i, '')
			const names = [
				...new Set(
					[
						city,
						local,
						city.replace(/自治州$/, ''),
						en,
						shortEnglish,
						city.endsWith('市') && shortEnglish ? shortEnglish + ' City' : '',
					]
						.map(normalizeSearch)
						.filter((name) => name.length >= 2),
				),
			]
			return [{ region: province.id, city, en, names }]
		}),
	)
	const exact = new Map<string, Destination[]>()
	for (const city of cities) {
		const parent = getRegion(city.region)!
		const labels = [parent.name_en, parent.name_zh, shortProvince(parent.name_zh)].map(normalizeSearch)
		const qualified = city.names.flatMap((name) => labels.flatMap((label) => [label + name, name + label]))
		for (const key of new Set([...city.names, ...qualified])) {
			const rows = exact.get(key)
			if (rows) rows.push(city)
			else exact.set(key, [city])
		}
	}
	return { cities, exact }
}
const indexes = new WeakMap<LocalDirectory, ReturnType<typeof buildIndex>>()
function indexFor(directory: LocalDirectory) {
	let index = indexes.get(directory)
	if (!index) {
		index = buildIndex(directory)
		indexes.set(directory, index)
	}
	return index
}

// Only the full recorded district name can turn a search into a filter.
// In particular 西湖 and 朝阳公园 are still venue searches. Build this
// index lazily so landing on a city does not parse every district first.
const districtIndexes = new WeakMap<LocalDirectory, Map<string, Destination[]>>()
function districtIndex(directory: LocalDirectory) {
	const cached = districtIndexes.get(directory)
	if (cached) return cached
	const index = new Map<string, Destination[]>()
	for (const province of REGIONS)
		for (const row of directory.regions[province.id] ?? []) {
			if (!row.districts) continue
			const municipality = row.city === province.name_zh
			const city = municipality ? '' : row.city
			const prefixes = new Set(
				[row.city, shortCity(row.city), row.en, row.en.replace(/ City$/i, '')].filter(Boolean).map(normalizeSearch),
			)
			for (const [district, districtEn] of row.districts) {
				const place = { region: province.id, city, en: row.en, district, districtEn }
				const keys = new Set<string>()
				for (const name of [district, districtEn]) {
					if (!name) continue
					const label = normalizeSearch(name)
					if (/[区县乡镇市旗]$|(?:district|township|county)$/i.test(label)) keys.add(label)
					for (const prefix of prefixes) {
						keys.add(prefix + label)
						if (name === districtEn) keys.add(label + prefix)
					}
				}
				for (const key of keys) {
					const rows = index.get(key)
					if (rows) rows.push(place)
					else index.set(key, [place])
				}
			}
		}
	districtIndexes.set(directory, index)
	return index
}

function districtMatches(directory: LocalDirectory, key: string, region: string) {
	if (!/[区县乡镇市旗a-z]$/.test(key)) return []
	const index = districtIndex(directory)
	const rows = index.get(key)
	if (rows) return rows.filter((row) => !region || row.region === region)
	// A province can disambiguate 西湖区 on its own or precede the city.
	for (const r of regions) {
		if (region && r.region !== region) continue
		for (const name of r.names) {
			if (name.length < 2 || !key.startsWith(name)) continue
			const local = index.get(key.slice(name.length))?.filter((row) => row.region === r.region)
			if (local?.length) return local
		}
	}
	return []
}

// A province is the primary destination for "吉林". Its namesake city
// remains selectable and "吉林市" resolves directly to the city.
export function exactDestinations(query: string, directory?: LocalDirectory, region = ''): Destination[] {
	const key = normalizeSearch(query).replace(/[,，]/g, '')
	if (key.length < 2) return []
	const province = regions.find((r) => (!region || r.region === region) && r.names.includes(key))
	if (province) return [province]
	if (!directory) return []
	const matches = indexFor(directory)
		.exact.get(key)
		?.filter((row) => !region || row.region === region)
	return matches?.length ? matches : districtMatches(directory, key, region)
}

export function findDestinations(query: string, directory?: LocalDirectory, region = ''): Destination[] {
	const term = normalizeSearch(query)
	const provinceRows = region ? [] : regions
	const cityRows = directory ? indexFor(directory).cities : []
	const matches = [...provinceRows, ...cityRows].filter((row) => !region || row.region === region)
	if (!term) return matches
	const key = term.replace(/[,，]/g, '')
	const exact = directory && indexFor(directory).exact.get(key)
	if (directory && !exact && !provinceRows.some((row) => row.names.includes(key))) {
		const districts = districtMatches(directory, key, region)
		if (districts.length) return districts
	}
	const ranked = matches.flatMap((place) => {
		const rank =
			exact?.includes(place) || place.names.some((n) => n === term)
				? 0
				: place.names.some((n) => n.startsWith(term))
					? 1
					: place.names.some((n) => n.includes(term))
						? 2
						: -1
		return rank < 0 ? [] : [{ place, rank }]
	})
	return ranked.sort((a, b) => a.rank - b.rank).map((row) => row.place)
}

export type NeighborhoodOptions = Pick<NearbyView, 'interest' | 'radius'>

// A named center never implies permission to use the device's location.
// Accept only the same straight-line radii offered by the nearby controls.
function parseNeighborhood(query: string) {
	const value = query
		.trim()
		.normalize('NFKC')
		.replace(/[？?！!。]+$/, '')
	const en = value.match(
		/^(?:(places|parks|museums|heritage sites|walks)\s+)?(?:(?:near|around)\s+|within\s+(\d+)\s*km\s+of\s+)(.+)$/i,
	)
	const here = value.match(
		/^(?:nearby(?:\s+(parks|museums|heritage sites|walks|places))?|my location|我的位置|当前位置|當前位置)$/i,
	)
	const zh =
		!en &&
		value.match(
			/^(.*?)(?:的)?(?:附近|周[边邊圍围])\s*(?:(\d+)\s*(?:公里|千米|km)(?:以?[内內])?)?\s*的?\s*(有什[么麼]好玩的|有什[么麼]|景[点點](?:推[荐薦])?|去哪玩|博物[馆館]|展[馆館]|公[园園]|散步|古[迹蹟])?$/i,
		)
	const term = (en?.[3] || (zh && zh[1]) || '').trim()
	if (!en && !zh && !here) return
	const distance = en?.[2] ?? (zh && zh[2])
	const radius = nearbyRadii.find((r) => r === Number(distance))
	if (distance && !radius) return
	const kind = normalizeSearch(en?.[1] || here?.[1] || (zh && zh[3]) || '')
	const interest: NearbyView['interest'] = /^(?:博物馆|展馆|museums)$/.test(kind)
		? 'museum'
		: /^(?:公园|parks)$/.test(kind)
			? 'park'
			: /^(?:古迹|heritagesites)$/.test(kind)
				? 'heritage'
				: /^(?:散步|walks)$/.test(kind)
					? 'walk'
					: undefined
	const device = !term || /^(?:我|我的位置|当前位置|當前位置|我这里|我這裡|这里|這裡|me|here|my location)$/i.test(term)
	if (!device && normalizeSearch(term).length < 2) return
	return { term, device, around: { interest, radius } }
}

export function deviceNeighborhoodRequest(query: string) {
	const parsed = parseNeighborhood(query)
	return parsed?.device ? parsed.around : undefined
}

export function neighborhoodRequest(query: string) {
	const parsed = parseNeighborhood(query)
	if (parsed && !parsed.device) return { term: parsed.term, around: parsed.around }
}

export function nearbyTerm(query: string) {
	return neighborhoodRequest(query)?.term
}

// Several cities can have a 人民公园. Ask for a center before navigating,
// while leaving a qualified landmark such as 杭州西湖 at the top.
export function neighborhoodCenters(term: string, results: ScenicArea[], regional = false) {
	if (regional) return results.filter(hasVerifiedPosition).slice(0, 3)
	const first = results[0]
	if (!first || !hasVerifiedPosition(first)) return []
	const selected = [first]
	if (hasLocationQualifier(first, term)) return selected
	const key = normalizeSearch(term)
	for (const place of results.slice(1, 12)) {
		if (
			!hasVerifiedPosition(place) ||
			(normalizeSearch(place.name_zh) !== key && normalizeSearch(place.name_en) !== key)
		)
			continue
		if (selected.some((other) => distanceKm(other, place) < 1)) continue
		selected.push(place)
		if (selected.length === 5) break
	}
	return selected
}

export function neighborhoodLabel(name: string, language: Language, options: NeighborhoodOptions) {
	const { radius, interest } = options
	const kind =
		interest === 'park'
			? language === 'zh'
				? '公园'
				: 'Parks'
			: interest && t(language, interest === 'museum' ? 'museumIntent' : interest)
	const text = language === 'zh' ? '以' + name + '为中心看附近' : 'Explore around ' + name
	return [text, kind, radius && radius + ' km'].filter(Boolean).join(' · ')
}

type Options = Pick<SearchRequest, 'category' | 'outings' | 'topic' | 'activity'>
const phrases: [RegExp, Partial<Options>][] = [
	[
		/(?:有哪些景点|有什么好玩的|有啥好玩的|有什么景点|哪里好玩|(?:周末)?(?:去哪儿?玩?|去哪里玩?|在哪玩|怎么玩|有什么好玩的|好去处)|旅游景点|好玩的地方|景点推荐|旅游攻略|游玩攻略|景点|好玩的|一日游|attractions|sights|thingstodo)$/,
		{},
	],
	[/(?:逛公园|公园与花园|公园|parks)$/, { category: 'park' }],
	[/(?:看海|海边|海滩|海滨浴场|coastalbeach(?:es)?|seaside)$/, { topic: 'coast', activity: 'coast' }],
	[/(?:沙滩|beaches|^beach)$/, { activity: 'beach' }],
	[/(?:逛园林|园林|gardens)$/, { topic: 'garden', activity: 'garden' }],
	[/(?:逛古镇|古镇|historictowns)$/, { topic: 'town', activity: 'town' }],
	[/(?:散步看景|散步|walks)$/, { outings: 'walk' }],
	[/(?:看古迹|逛古迹|古迹|heritagesites)$/, { outings: 'heritage' }],
	[/(?:逛寺庙|寺庙|寺院|寺观|temples|sacredplaces)$/, { category: 'religious', topic: 'faith' }],
	[/(?:逛展馆|看展览|展馆|逛博物馆|看展|逛展|museums|博物馆)$/, { category: 'museum', topic: 'museum' }],
	[/(?:徒步|远足|步道|hiking|trails)$/, { category: 'hiking', topic: 'hiking' }],
	[/(?:爬山|登山|mountains)$/, { category: 'mountain', topic: 'mountain' }],
	[/(?:看水|看湖|lakes)$/, { category: 'water', topic: 'water' }],
]

// Only consume a phrase at a known location or by itself. 人民公园,
// 西湖公园 and singular venue names like Hangzhou Museum remain intact.
export function destinationRequest(
	query: string,
	topic: Topic | '',
	directory?: LocalDirectory,
	region = '',
): SearchRequest {
	const parsed = parseNeighborhood(query)
	if (parsed) {
		const { term, around, device } = parsed
		const destinations = device ? [] : exactDestinations(term, directory, region)
		const interest = device || destinations.length ? around.interest : undefined
		const category = topic
			? interestCategory[topic]
			: interest === 'museum' || interest === 'park'
				? interest
				: undefined
		return {
			term: device ? query.trim() : term,
			topic,
			destinations,
			category,
			outings: interest === 'walk' || interest === 'heritage' ? interest : undefined,
			...(device ? { here: around } : { around }),
		}
	}
	const base = searchIntent(query, topic)
	const plain = {
		...base,
		activity: activityFor(base.topic),
		category: base.topic ? interestCategory[base.topic] : undefined,
		destinations: exactDestinations(base.term, directory, region),
	}
	const clean = query
		.trim()
		.normalize('NFKC')
		.replace(/[？?！!。]+$/, '')
		.replace(/^beach in /i, 'beaches in ')
		.replace(/^coastal beach in /i, 'coastal beaches in ')
		.replace(
			/^(attractions|sights|things to do|parks|museums|hiking|trails|mountains|lakes|walks|coastal beaches|beaches|gardens|historic towns|heritage sites|temples|sacred places|[1-5]a(?: attractions)?) in (.+)$/i,
			'$2 $1',
		)
	const compact = normalizeSearch(clean).replace(/^(?:我想去|想去|去)/, '')
	if (!/\s/.test(clean) && directory?.venueNames?.includes(compact)) return plain
	const key = compact.replace(/(公园|博物馆|园林|古镇|景区|寺庙|寺院)推荐$/, '$1')
	const connector = /(?:有哪些|有什么|有啥|哪些|的)$/
	const grade = key.match(/(?:([1-5一二三四五])a|(a{2,5}))(?:级)?(?:景区|景点|旅游景区|attractions)?$/)
	if (grade) {
		const location = key.slice(0, -grade[0].length).replace(connector, '')
		const destinations = exactDestinations(location, directory, region)
		const digit = grade[1]?.replace(/[一二三四五]/, (value) => String('一二三四五'.indexOf(value) + 1))
		if (!location || destinations.length)
			return {
				term: location,
				destinations,
				topic,
				category: topic ? interestCategory[topic] : undefined,
				grade: (digit || grade[2].length) + 'A',
			}
	}
	for (const [pattern, options] of phrases) {
		const suffix = key.match(pattern)?.[0]
		if (!suffix) continue
		const lead = key.slice(0, -suffix.length)
		const location = lead.replace(connector, '')
		const destinations = exactDestinations(location, directory, region)
		// Keep whole venue names such as 杭州博物馆 and 苏州园林 intact. A
		// connector, space, recommendation request or district means a filter.
		if (
			['博物馆', '园林', '古镇'].includes(suffix) &&
			!destinations[0]?.district &&
			lead === location &&
			key === compact &&
			!/\s(?:博物[馆館]|[园園]林|古[镇鎮])$/.test(clean)
		)
			continue
		if ((location && !destinations.length) || (topic && options.topic !== topic)) continue
		return { term: location, destinations, topic: '', ...options }
	}
	return plain
}

// Explore treats only whole destinations and unambiguous activities as
// filters. A prefix in a street name is still a normal place search.
export function explorerRequest(query: string, directory?: LocalDirectory, region = '') {
	if (!query) return
	const request = destinationRequest(query, '', directory)
	if (request.here) return request
	if (request.topic && !request.category && !request.activity) return
	if (
		!request.destinations.length &&
		(request.term || !(request.grade || request.category || request.outings || request.activity))
	)
		return
	if (region && request.destinations.length > 1) {
		const local = request.destinations.filter((row) => row.region === region)
		if (local.length === 1) return { ...request, destinations: local }
	}
	return request
}
