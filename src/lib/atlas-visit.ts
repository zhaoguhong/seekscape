import { REGIONS } from './regions.ts'
import { TOPICS } from './themes.ts'
import type { MapCamera } from './map-layout.ts'

export type AtlasVisit = {
  query: string; region: string; scope: string; topic: keyof typeof TOPICS | ''; reading: boolean
  expandedDirectory?: boolean; filtersOpen: boolean; top: number; directoryTop: number; camera?: MapCamera; focusPlace?: string
}

export function readAtlasVisit(state: unknown): AtlasVisit | undefined {
  if (!state || typeof state !== 'object') return
  const entry = 'seekscape' in state ? state.seekscape : undefined
  const value = entry && typeof entry === 'object' && 'version' in entry && entry.version === 2 &&
    'view' in entry && entry.view === 'themes' && 'snapshot' in entry ? entry.snapshot :
    'atlasReturn' in state ? state.atlasReturn : undefined
  if (!value || typeof value !== 'object') return
  const data = value as Partial<AtlasVisit>
  if (typeof data.query !== 'string' || typeof data.region !== 'string' || typeof data.scope !== 'string') return
  const camera = data.camera
  const finite = (v: unknown, low: number, high: number) => typeof v === 'number' && Number.isFinite(v) && v >= low && v <= high
  return {
    query: data.query, scope: ['world', 'national', 'region', 'city'].includes(data.scope) ? data.scope : '',
    region: REGIONS.some(r => r.id === data.region) ? data.region : '',
    topic: data.topic && Object.hasOwn(TOPICS, data.topic) ? data.topic : '',
    expandedDirectory: data.expandedDirectory === true,
    reading: data.reading === true, filtersOpen: data.filtersOpen === true,
    top: finite(data.top, 0, Number.MAX_SAFE_INTEGER) ? data.top! : 0,
    directoryTop: finite(data.directoryTop, 0, Number.MAX_SAFE_INTEGER) ? data.directoryTop! : 0,
    focusPlace: typeof data.focusPlace === 'string' ? data.focusPlace : undefined,
    camera: camera && Array.isArray(camera.center) && finite(camera.center[0], -180, 180) && finite(camera.center[1], -90, 90) &&
      finite(camera.zoom, -2, 24) && finite(camera.pitch, 0, 85) && finite(camera.bearing, -360, 360) ? camera : undefined,
  }
}
