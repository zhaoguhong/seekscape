import { useCallback, useMemo, useState } from 'react'
import type { SearchPreview } from '../components/HomePlaceSearch.tsx'
import { matchingRegion, regionPreview } from '../lib/home-search.ts'
import { destinationRequest, type SearchRequest } from '../lib/destination-search.ts'
import { useCityDirectory } from './useCityDirectory.ts'
import { placeRegion } from '../lib/regions.ts'
import { matchesSearch, normalizeSearch, searchResultRank } from '../lib/scenic.ts'
import { searchThemes, type ThemeAtlas, type Topic } from '../lib/themes.ts'
import { useThemeText } from './useThemeText.ts'

export function useAtlasSearch(
	atlas: ThemeAtlas | undefined,
	query: string,
	region: string,
	scope: string,
	topic: Topic | '',
	searching: boolean,
) {
	const [preview, updatePreview] = useState<SearchPreview>()
	const setPreview = useCallback((next: SearchPreview) => {
		// On Back the place search remounts. Keep its completed result until
		// the same query has been resolved again, avoiding a jump in the list.
		updatePreview((old) => (old?.key === next.key && !old.loading && next.loading ? old : next))
	}, [])
	const titles = useMemo(
		() => new Set(atlas?.themes.flatMap((theme) => Object.values(theme.name).map(normalizeSearch))),
		[atlas],
	)
	const title = titles.has(normalizeSearch(query))
	const { directory } = useCityDirectory(searching && !title && scope !== 'world')
	const intent = useMemo<SearchRequest>(
		() =>
			title || scope === 'world'
				? { term: query.trim(), topic, destinations: [] }
				: destinationRequest(query, topic, directory, region),
		[query, topic, title, directory, region, scope],
	)
	const { category } = intent
	// A grade or a place category without a corresponding theme has no
	// equivalent theme filter. Never present unrelated themes as matches.
	const placesOnly = !!(
		intent.destinations.length > 1 ||
		intent.destinations[0]?.district ||
		intent.around ||
		intent.here ||
		intent.grade ||
		intent.outings ||
		((category || intent.activity) && !intent.topic)
	)
	const destination = searching && !title && !placesOnly ? matchingRegion(intent.term, region, scope) : undefined
	const localThemes =
		!!destination ||
		scope === 'world' ||
		!!(intent.topic && !category && !placesOnly && !(intent.activity && intent.destinations.length))
	const direct = useMemo(
		() =>
			atlas && !placesOnly
				? searchThemes(atlas, destination ? '' : intent.term, destination?.id ?? region, scope, intent.topic)
				: [],
		[atlas, destination, intent.term, region, scope, intent.topic, placesOnly],
	)
	const exactOnly = direct[0]?.kind === 'title'
	const wantText =
		!!atlas &&
		searching &&
		!placesOnly &&
		!intent.destinations.length &&
		!destination &&
		!exactOnly &&
		normalizeSearch(intent.term).length > 1
	const text = useThemeText(wantText, query)
	const hits = useMemo(
		() => (text && wantText && atlas ? searchThemes(atlas, intent.term, region, scope, intent.topic, text) : direct),
		[direct, text, wantText, atlas, intent.term, region, scope, intent.topic],
	)
	// A complete title is ready before an identically named venue. It stays
	// first even if a late request finds other places or a match in the prose.
	const skipNational = exactOnly || hits.some((hit) => hit.kind === 'alias' || hit.kind === 'text')
	const searchKey = JSON.stringify([
		intent.term,
		region,
		scope,
		intent.topic,
		intent.destinations.map((row) => [row.region, row.city, row.district]),
		category,
		intent.activity,
		intent.grade,
		intent.outings,
		intent.around,
		intent.here,
		exactOnly,
		skipNational,
	])
	const inThemes = useMemo(() => {
		if (
			!atlas ||
			!searching ||
			!intent.term ||
			intent.here ||
			!localThemes ||
			(intent.activity && intent.destinations.length)
		)
			return
		const all = destination ? direct : searchThemes(atlas, '', region, scope, intent.topic)
		const members = new Set(all.flatMap((hit) => hit.theme.members))
		if (destination) {
			const regional = regionPreview(atlas, members, destination, category)
			// Some interests have real places in the region but no matching
			// curated theme. In that case let the place catalog answer instead.
			if (category && !regional.areas.length) return
			return { key: searchKey, loading: false, ...regional }
		}
		const areas = [...members]
			.map((id) => atlas.places[id])
			.filter((p) => (!region || placeRegion(p)?.id === region) && matchesSearch(p, intent.term))
			.sort((a, b) => searchResultRank(a, intent.term) - searchResultRank(b, intent.term))
		return { key: searchKey, areas, loading: false, sameName: undefined }
	}, [atlas, searching, intent, region, scope, localThemes, searchKey, destination, category, direct])
	const currentPreview: SearchPreview | undefined = inThemes ?? (preview?.key === searchKey ? preview : undefined)
	const showExamples = searching && !intent.term && !!(category || intent.activity || intent.grade || intent.outings)
	const showingPlaces =
		searching &&
		!exactOnly &&
		(!!intent.term || showExamples) &&
		(!!currentPreview?.areas.length || !hits.length || !currentPreview || currentPreview.loading)
	const results = useMemo(() => hits.map((hit) => hit.theme), [hits])
	return {
		intent,
		category,
		showExamples,
		searchKey,
		skipNational,
		exactOnly,
		hits,
		results,
		showingPlaces,
		currentPreview,
		inThemes,
		destination,
		setPreview,
		text,
	}
}
