import { test } from 'node:test'
import assert from 'node:assert/strict'
import { emptyExplorerSnapshot, explorerUrl, readExplorerUrl } from './navigation.ts'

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

test('invalid shared filters cannot hide the catalog behind unsupported values', () => {
  const snapshot = readExplorerUrl(new URL('https://seekscape.test/?region=unknown&type=bad&scope=bad&grade=6A&view=unknown'))
  assert.deepEqual(snapshot, emptyExplorerSnapshot())
  for (const region of ['hong-kong', 'macao', 'taiwan']) {
    const parsed = readExplorerUrl(new URL(`https://seekscape.test/?region=${region}`))
    // Every supported region uses the same parsing rule.
    assert.equal(parsed.province, region)
  }
})
