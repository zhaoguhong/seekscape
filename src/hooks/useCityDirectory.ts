import { useCallback, useEffect, useState } from 'react'
import type { LocalDirectory } from '../lib/local-catalog.ts'
import { loadDataset } from '../lib/datasets.ts'
import { checkDirectory } from '../lib/catalog-files.ts'

let directoryRequest: Promise<LocalDirectory> | undefined
export function loadCityDirectory() {
	directoryRequest ??= loadDataset('local/v2/directory.json', undefined, checkDirectory).catch((error) => {
		directoryRequest = undefined
		throw error
	})
	return directoryRequest
}

export function useCityDirectory(enabled: boolean) {
	const [directory, setDirectory] = useState<LocalDirectory>()
	const [failed, setFailed] = useState(false)
	const [attempt, setAttempt] = useState(0)
	const retry = useCallback(() => setAttempt((n) => n + 1), [])
	useEffect(() => {
		if (!enabled || directory) return
		let active = true
		setFailed(false)
		void loadCityDirectory().then(
			(value) => {
				if (active) setDirectory(value)
			},
			() => {
				if (active) setFailed(true)
			},
		)
		return () => {
			active = false
		}
	}, [enabled, directory, attempt])
	return { directory, failed, retry }
}
