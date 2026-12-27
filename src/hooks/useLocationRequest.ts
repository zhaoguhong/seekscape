import { useCallback, useEffect, useRef, useState } from 'react'
import { requestLocation, type UserLocation, type LocationError } from '../lib/geolocation.ts'

// Never start a permission request from an effect. A different search, a
// navigation or another map interaction can invalidate a pending response.
export function useLocationRequest(onLocated?: (point: UserLocation) => void) {
	const pending = useRef<() => void>(undefined)
	const [status, setStatus] = useState<'idle' | 'locating' | LocationError>('idle')
	const cancel = useCallback(() => {
		pending.current?.()
		pending.current = undefined
		setStatus((value) => (value === 'locating' ? 'idle' : value))
	}, [])
	useEffect(() => () => pending.current?.(), [])
	function locate() {
		cancel()
		setStatus('locating')
		pending.current = requestLocation(
			navigator.geolocation,
			window.isSecureContext,
			(point) => {
				setStatus('idle')
				onLocated?.(point)
			},
			setStatus,
		)
	}
	return { status, cancel, locate, dismissError: () => setStatus('idle') }
}
