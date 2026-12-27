import { lazy, Suspense, type ComponentProps } from 'react'

// The optional sketch cannot be a prerequisite for either the renderer or
// its retry controls. It may be unavailable on a fully disconnected device.
const MapFallback = lazy(() => import('./MapFallback.tsx').catch(() => ({ default: () => null })))
export default function MapSketch(props: ComponentProps<typeof import('./MapFallback.tsx').default>) {
	return (
		<Suspense fallback={null}>
			<MapFallback {...props} />
		</Suspense>
	)
}
