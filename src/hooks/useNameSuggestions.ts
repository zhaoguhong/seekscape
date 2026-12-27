import { useEffect, useMemo, useState } from 'react'
import { loadNames, peekNames } from '../lib/catalog-files.ts'
import type { ExactNames } from '../lib/local-catalog.ts'
import { normalizeSearch, type PlaceCategory } from '../lib/scenic.ts'
import { suggestionFile, suggestionShard, suggestPlaces } from '../lib/suggest-index.ts'

const empty = { areas: [], approximate: false }

export function useNameSuggestions(term: string, active: boolean, category?: PlaceCategory, grade?: string) {
	const shard = active ? suggestionShard(normalizeSearch(term)) : undefined
	const file = shard === undefined ? '' : suggestionFile(shard)
	const [result, setResult] = useState<{ file: string; names?: ExactNames }>()
	const cached = file ? peekNames(file) : undefined
	useEffect(() => {
		if (!file || cached) return
		const controller = new AbortController()
		void loadNames(file, controller.signal)
			.then((names) => {
				if (!controller.signal.aborted) setResult({ file, names })
			})
			.catch(() => {
				if (!controller.signal.aborted) setResult({ file })
			})
		return () => controller.abort()
	}, [file, cached])
	const names = cached ?? (result?.file === file ? result.names : undefined)
	const matches = useMemo(
		() => (names ? suggestPlaces(names, term, category, grade) : empty),
		[names, term, category, grade],
	)
	return {
		...matches,
		loading: !!file && !names && result?.file !== file,
		failed: !!file && !names && result?.file === file,
	}
}
