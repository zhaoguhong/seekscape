import type { MapBounds } from './scenic.ts'

export interface MapCamera { center: [number, number]; zoom: number; bearing: number; pitch: number }

export function bufferedMapBounds(bounds: MapBounds, padding = .2): MapBounds {
  const width = (bounds[2] - bounds[0]) * padding
  const height = (bounds[3] - bounds[1]) * padding
  return [bounds[0] - width, bounds[1] - height, bounds[2] + width, bounds[3] + height]
}

// Reuse named markers while a short pan stays inside the prepared viewport.
// Zoom changes need new Mercator cells, even if the bounds are still covered.
export function mapViewportIsCovered(prepared: { bounds: MapBounds; zoom: number }, bounds: MapBounds, zoom: number): boolean {
  return Math.abs(prepared.zoom - zoom) < .00001 && bounds[0] >= prepared.bounds[0] && bounds[1] >= prepared.bounds[1] && bounds[2] <= prepared.bounds[2] && bounds[3] <= prepared.bounds[3]
}

// Keep camera targets in the exposed part of the map, including short screens
// while a phone keyboard is open. Ratios match the mobile bottom sheet in CSS.
export const MOBILE_LAYOUT_QUERY = '(max-width: 767px), (max-height: 500px) and (pointer: coarse)'

export function mobileMapPadding(height: number, expanded: boolean, detail: boolean, safeArea = 0, nation = false) {
  const sheet = Math.min(expanded ? Math.min(height * (detail ? .78 : .64), detail ? 740 : 620) : (detail ? 190 : 96) + safeArea, Math.max(0, height - 82))
  const bottom = Math.min(sheet + 12, Math.max(0, height - 60))
  const top = Math.min(128, Math.max(0, height - bottom - 48))
  return { top, bottom, left: nation ? 20 : 32, right: nation ? 20 : 32 }
}
