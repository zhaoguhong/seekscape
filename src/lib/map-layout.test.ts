import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bufferedMapBounds, mapViewportIsCovered, mobileMapPadding, themeMapPadding } from './map-layout.ts'

test('theme overview leaves room for the title, label offset and phone zoom rail after resizing', () => {
  for (const [width, height] of [[320, 229], [390, 430], [506, 342], [980, 848]]) {
    const inset = themeMapPadding(width, height)
    assert.ok(inset.top - 28 >= 46, 'north label clears the title bar')
    assert.ok(inset.bottom >= 32 && inset.right >= 104)
    assert.ok(height - inset.top - inset.bottom >= 96)
  }
  const landscape = themeMapPadding(568, 120)
  assert.ok(landscape.left >= 150 && landscape.right >= 100)
  assert.ok(120 - landscape.top - landscape.bottom >= 50)
  assert.ok(themeMapPadding(320, 229).top > landscape.top)
})

test('the westernmost English theme label fits beside its marker on phones', () => {
  // A centered label up to 11 em at 12 px needs half its width plus a halo.
  const labelSpace = Math.ceil(11 * 12 / 2) + 2
  for (const width of [320, 360, 390, 430]) {
    const { left, right } = themeMapPadding(width, 430)
    assert.ok(left >= labelSpace && right >= labelSpace, String(width))
    assert.ok(width - left - right >= width / 3 - 1)
  }
})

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
