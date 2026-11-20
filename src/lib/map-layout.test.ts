import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bufferedMapBounds, mapViewportIsCovered, mobileMapPadding } from './map-layout.ts'

test('a small map pan reuses its prepared markers but crossing an edge or zooming refreshes them', () => {
  const prepared = { bounds: bufferedMapBounds([100, 20, 110, 30]), zoom: 7 }
  assert.deepEqual(prepared.bounds, [98, 18, 112, 32])
  assert.equal(mapViewportIsCovered(prepared, [101, 21, 111, 31], 7), true)
  assert.equal(mapViewportIsCovered(prepared, [98, 18, 112, 32], 7), true)
  assert.equal(mapViewportIsCovered(prepared, [102.1, 20, 112.1, 30], 7), false)
  assert.equal(mapViewportIsCovered(prepared, [100, 17, 110, 27], 7), false)
  assert.equal(mapViewportIsCovered(prepared, [101, 21, 109, 29], 7.25), false)
})

test('phone camera targets stay above the collapsed and expanded sheets with room to render', () => {
  for (const height of [160, 240, 390, 640, 900]) {
    for (const expanded of [false, true]) for (const detail of [false, true]) {
      const padding = mobileMapPadding(height, expanded, detail, 34)
      assert.ok(padding.top >= 0)
      assert.ok(padding.bottom >= 0)
      assert.ok(height - padding.top - padding.bottom >= 48, `${height}, expanded=${expanded}, detail=${detail}`)
      assert.equal(padding.left, padding.right)
    }
  }
  assert.ok(mobileMapPadding(700, true, true).bottom > mobileMapPadding(700, false, true).bottom)
  assert.ok(mobileMapPadding(700, false, true).bottom > mobileMapPadding(700, false, false).bottom)
  assert.ok(mobileMapPadding(700, false, false, 34).bottom > mobileMapPadding(700, false, false).bottom)
})

test('the nationwide camera leaves more horizontal space on a narrow screen', () => {
  const normal = mobileMapPadding(640, false, false)
  const nationwide = mobileMapPadding(640, false, false, 0, true)
  assert.ok(nationwide.left < normal.left)
  assert.equal(nationwide.bottom, normal.bottom)
})
