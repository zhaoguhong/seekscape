import { test } from 'node:test'
import assert from 'node:assert/strict'
import { detailFilterKey, emptyExplorerSnapshot, explorerUrl, readExplorerUrl } from './navigation.ts'

test('explorer URLs retain meaningful filters and preserve language and unrelated parameters', () => {
  const snapshot = { ...emptyExplorerSnapshot(), query: '杭州 西湖', province: 'zhejiang', city: '杭州市',
    category: 'water' as const, grade: '5A', scope: 'site' as const, selectedSlug: 'west-lake' }
  const url = explorerUrl(new URL('https://seekscape.test/?lang=en&campaign=weekend'), snapshot)
  assert.equal(url.searchParams.get('lang'), 'en')
  assert.equal(url.searchParams.get('campaign'), 'weekend')
  assert.deepEqual(readExplorerUrl(url), snapshot)
  const cleared = explorerUrl(url, emptyExplorerSnapshot())
  assert.equal(cleared.searchParams.has('place'), false)
  assert.equal(cleared.searchParams.has('q'), false)
  assert.equal(cleared.searchParams.get('lang'), 'en')
})

test('temporary details are bound to explicit search filters, never an unfiltered or saved view', () => {
  const link = new URL('https://seekscape.test/?view=explore&details=1')
  assert.equal(readExplorerUrl(link).expandedDetails, undefined)
  const normal = emptyExplorerSnapshot()
  const scoped = { ...normal, province: 'guangdong', city: '广州市', category: 'hiking' as const, expandedDetails: true as const }
  const url = explorerUrl(link, scoped)
  assert.equal(readExplorerUrl(url).expandedDetails, true)
  assert.equal(detailFilterKey(readExplorerUrl(url)), detailFilterKey(scoped))
  assert.notEqual(detailFilterKey(scoped), detailFilterKey({ ...scoped, city: '深圳市' }))
  assert.equal(explorerUrl(url, { ...normal, expandedDetails: true }).searchParams.has('details'), false)
  url.searchParams.set('view', 'saved')
  assert.equal(readExplorerUrl(url).expandedDetails, undefined)
})

test('invalid shared filters cannot hide the catalog behind unsupported values', () => {
  const snapshot = readExplorerUrl(new URL('https://seekscape.test/?region=unknown&type=bad&scope=bad&grade=6A&view=unknown'))
  assert.deepEqual(snapshot, emptyExplorerSnapshot())
  for (const region of ['hong-kong', 'macao', 'taiwan']) {
    const parsed = readExplorerUrl(new URL(`https://seekscape.test/?region=${region}`))
    // Every supported region uses the same parsing rule.
    assert.equal(parsed.province, region)
  }
})

test('only this history entry restores nearby filters, list and camera after reload', async () => {
  const { readExplorerEntry } = await import('./navigation.ts')
  const snapshot = { ...emptyExplorerSnapshot(), query: '苏', visibleCount: 90, scrollTop: 301, focusSlug: 'saved-id', mapMode: 'numbers' as const, sheetFull: true, panelHidden: false,
    camera: { center: [120, 31] as [number, number], zoom: 12, bearing: 0, pitch: 0 }, withinView: true,
    nearbyView: { latitude: 31, longitude: 120, interest: 'museum' as const, all: false, originSlug: 'saved-id' } }
  const url = explorerUrl(new URL('https://seekscape.test'), snapshot)
  const state = { seekscape: { version: 1, snapshot } }
  assert.deepEqual(readExplorerEntry(url, state), snapshot)
  assert.equal(readExplorerEntry(url, null).nearbyView, undefined)
  assert.equal(readExplorerEntry(new URL(url + '&place=other'), state).camera, undefined)
  const invalid = { ...snapshot, nearbyView: { ...snapshot.nearbyView, longitude: 400 }, camera: { center: [] }, scrollTop: -1 }
  const next = readExplorerEntry(url, { seekscape: { version: 1, snapshot: invalid } })
  assert.equal(next.nearbyView, undefined)
  assert.equal(next.camera, undefined)
  assert.equal(next.withinView, false)
  assert.equal(next.scrollTop, 0)
})

test('fresh query and city links open their results on a phone, and history can restore a collapsed sheet', () => {
  const url = new URL('https://seekscape.test/?view=explore&city=杭州市')
  assert.equal(readExplorerUrl(url).sheetExpanded, true)
  assert.equal(readExplorerUrl(new URL(url + '&place=west-lake')).sheetExpanded, false)
})
