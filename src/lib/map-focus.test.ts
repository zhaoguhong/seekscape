import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createMapFocusGuard } from './map-focus.ts'

test('a shared-link focus is applied once even if catalog updates or the map retries', () => {
  const guard = createMapFocusGuard()
  assert.equal(guard.claim(0), true)
  assert.equal(guard.claim(0), false)
  assert.equal(guard.claim(0), false)
})

test('navigation while a shared catalog loads prevents its late initial focus', () => {
  const guard = createMapFocusGuard()
  guard.cancelInitial()
  assert.equal(guard.claim(0), false)
  assert.equal(guard.claim(1), true, 'explicit search still moves the map')
  assert.equal(guard.claim(2), true, 'later explicit searches remain available')
})

test('an explicit search supersedes a pending shared-link camera target', () => {
  const guard = createMapFocusGuard()
  assert.equal(guard.claim(1), true)
  assert.equal(guard.claim(0), false)
})
