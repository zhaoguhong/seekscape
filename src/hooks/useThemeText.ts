import { useEffect, useState } from 'react'
import { loadDataset } from '../lib/datasets.ts'
import type { ThemeText } from '../lib/themes.ts'

let ready: ThemeText | undefined
let pending: Promise<ThemeText> | undefined

function readNotes() {
	return loadDataset('theme-text.json', undefined, (data: ThemeText) => {
		if (
			!data ||
			typeof data !== 'object' ||
			Array.isArray(data) ||
			!Object.keys(data).length ||
			!Object.values(data).every(
				(row) => Array.isArray(row) && row.length === 2 && row.every((s) => typeof s === 'string' && s.trim()),
			)
		) {
			throw Error('Invalid theme text')
		}
		return data
	})
}

function loadText() {
	pending ??= Promise.all([readNotes(), import('../lib/theme-choice-search.ts').catch(() => undefined)])
		.then(([data, guides]) => {
			ready = guides ? guides.withThemeChoices(data) : data
			return ready
		})
		.catch((error) => {
			pending = undefined
			throw error
		})
	return pending
}

// Losing the optional snippets should never block the directory or the city list.
// A later search retries a failed request. Successful loads survive view changes.
export function useThemeText(enabled: boolean, retryKey = '') {
	const [text, setText] = useState(ready)
	useEffect(() => {
		if (!enabled || text) return
		let active = true
		void loadText().then(
			(data) => {
				if (active) setText(data)
			},
			() => {},
		)
		return () => {
			active = false
		}
	}, [enabled, text, retryKey])
	return text
}
