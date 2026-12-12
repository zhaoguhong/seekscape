import test from 'node:test'
import assert from 'node:assert/strict'
import { visibleInDiscovery } from './discovery.ts'
import { inBounds } from './geo.ts'
import { viewportResults } from './viewport-results.ts'
import type { MapBounds, ScenicArea } from './place-types.ts'

test('viewport matches a linear scan, including exact detail hits, favorites and pending positions', () => {
  const rows = Array.from({length: 4000}, (_, i): ScenicArea => ({
    slug: String(i), name_zh: i % 5 ? '湖边亭' : '湖', name_en: 'Lake', pinyin: '', city_zh: '杭州市',
    province_zh: '浙江省', province_en: 'Zhejiang', grade: null, latitude: 30 + i % 20 / 100,
    longitude: 120 + Math.floor(i / 20) / 100, coordinate_status: i % 17 ? undefined : 'unverified',
    source_id: 'openstreetmap', subtype: i % 3 ? 'park' : 'pavilion', coordinate_source: 'openstreetmap',
    profile_url: '', guide_url: '',
  }))
  const favorites = new Set(['42', '63', '81'])
  const travel = rows.filter(p => visibleInDiscovery(p, 'travel', '湖', favorites.has(p.slug)))
  const bounds: (MapBounds | null)[] = [null, [120.02, 30, 120.1, 30.15], [0, 0, 1, 1], [-180, -90, 180, 90]]
  for (const box of bounds) for (const visible of [rows, travel]) {
    const inside = (p: ScenicArea) => !box || inBounds(p, box)
    const ids = new Set(visible)
    const hidden = rows.filter(p => inside(p) && !ids.has(p))
    const result = viewportResults(rows, visible, box, '湖', favorites)
    assert.deepEqual(result.places, visible.filter(inside))
    assert.equal(result.hiddenCount, hidden.length)
    assert.equal(result.hiddenExample, hidden[0])
    if (!box) assert.equal(result.places, visible)
  }
})
