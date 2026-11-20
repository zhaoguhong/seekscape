import { test } from 'node:test'
import assert from 'node:assert/strict'
import { scheduleCatalogLoad } from './catalog-startup.ts'

test('mobile catalog waits for initial map work, then starts once', context => {
  context.mock.timers.enable({ apis: ['setTimeout'] })
  let calls = 0
  const schedule = scheduleCatalogLoad(() => calls++, true)
  context.mock.timers.tick(900)
  assert.equal(calls, 0)
  schedule.mapReady()
  context.mock.timers.tick(1199)
  assert.equal(calls, 0)
  context.mock.timers.tick(1)
  assert.equal(calls, 1)
  schedule.mapReady(); schedule.start()
  context.mock.timers.tick(30000)
  assert.equal(calls, 1)
})

test('explicit search starts immediately and cleanup prevents late work', context => {
  context.mock.timers.enable({ apis: ['setTimeout'] })
  let calls = 0
  const schedule = scheduleCatalogLoad(() => calls++, true)
  schedule.start()
  assert.equal(calls, 1)
  const cancelled = scheduleCatalogLoad(() => calls++, true)
  cancelled.mapReady(); cancelled.cancel(); cancelled.start()
  context.mock.timers.tick(30000)
  assert.equal(calls, 1)
})

test('a broken map still loads the national catalog on desktop and mobile', context => {
  context.mock.timers.enable({ apis: ['setTimeout'] })
  let calls = 0
  scheduleCatalogLoad(() => calls++, false)
  scheduleCatalogLoad(() => calls++, true)
  context.mock.timers.tick(8000)
  assert.equal(calls, 1)
  context.mock.timers.tick(12000)
  assert.equal(calls, 2)
})
