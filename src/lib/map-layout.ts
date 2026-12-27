import type { MapBounds } from './scenic.ts'

export interface MapCamera { center: [number, number]; zoom: number; bearing: number; pitch: number }
export interface SearchCenter { longitude: number; latitude: number; label: string }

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

// Theme labels can sit above or below a marker. The title and Fit button
// occupy the first 46px on phones, before the marker offset and label height.
export function themeMapPadding(width: number, height: number) {
  if (width >= 480 && height < 160) {
    // In very short landscape maps the controls flank the available space.
    const inset = Math.max(0, Math.min(31, Math.floor((height - 44) / 2)))
    return { top: inset, bottom: inset, left: 158, right: 114 }
  }
  const bottom = Math.max(0, Math.min(52, Math.round(height * .2)))
  const top = Math.max(0, Math.min(84, height - bottom - 64))
  // Leave room for a centered name at the western edge and the zoom rail
  // at the eastern edge. Keep at least a third of narrow maps for markers.
  return { top, bottom, left: Math.min(96, width / 3), right: Math.min(112, width / 3) }
}

export function mobileMapPadding(height: number, expanded: boolean, detail: boolean, safeArea = 0, nation = false) {
  const sheet = Math.min(expanded ? Math.min(height * (detail ? .78 : .64), detail ? 740 : 620) : (detail ? 190 : 96) + safeArea, Math.max(0, height - 82))
  const bottom = Math.min(sheet + 12, Math.max(0, height - 60))
  const top = Math.min(128, Math.max(0, height - bottom - 48))
  return { top, bottom, left: nation ? 20 : 32, right: nation ? 20 : 32 }
}
