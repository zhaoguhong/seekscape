import { lazy, useLayoutEffect, useRef } from 'react'
import type { Language } from '../lib/i18n.ts'

// A rejected module import stays rejected for the lifetime of this page.
// Keep the list, search, and unsaved selections available instead of forcing
// a reload that would discard them.
export function ToolUnavailable({ language, onClose }: { language: Language; onClose?: () => void }) {
	const button = useRef<HTMLButtonElement>(null)
	useLayoutEffect(() => {
		button.current?.focus()
	}, [])
	return (
		<div role="alert" className="tool-unavailable">
			<p>
				{language === 'zh'
					? '这项功能暂时无法加载。可以继续浏览，等网络恢复后刷新页面再试。'
					: 'This tool could not load. You can keep browsing and reload the page when you’re back online.'}
			</p>
			{onClose && (
				<button ref={button} className="text-button" onClick={onClose}>
					{language === 'zh' ? '返回' : 'Go back'}
				</button>
			)}
		</div>
	)
}

export const ComparePlaces = lazy(() => import('./ComparePlaces.tsx').catch(() => ({ default: ToolUnavailable })))
export const SaveSelection = lazy(() => import('./SaveSelection.tsx').catch(() => ({ default: ToolUnavailable })))
export const RelatedReading = lazy(() => import('./RelatedReading.tsx').catch(() => ({ default: () => null })))

export const DestinationPicker = lazy(() =>
	import('./DestinationPicker.tsx').catch(() => ({ default: ToolUnavailable })),
)
