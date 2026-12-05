import { test } from 'node:test'
import assert from 'node:assert/strict'
import { requestLocation } from './geolocation.ts'

function provider() {
  let success: PositionCallback
  let failure: PositionErrorCallback | null | undefined
  let options: PositionOptions | undefined
  const geolocation = { getCurrentPosition(ok: PositionCallback, error?: PositionErrorCallback | null, settings?: PositionOptions) {
    success = ok; failure = error; options = settings
  } }
  return { geolocation, success: (longitude = 120, latitude = 30, accuracy = 50) => success({ coords: { longitude, latitude, accuracy } } as GeolocationPosition),
    fail: (code: number) => failure?.({ code } as GeolocationPositionError), options: () => options }
}

test('one-time location retains longitude, latitude and accuracy with a bounded timeout', () => {
  const mock = provider()
  const results: unknown[] = []
  requestLocation(mock.geolocation, true, value => results.push(value), assert.fail)
  mock.success()
  mock.success(100, 20)
  assert.deepEqual(results, [{ longitude: 120, latitude: 30, accuracy: 50 }])
  assert.deepEqual(mock.options(), { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 })
})

test('unsupported and insecure contexts do not request location', () => {
  const errors: string[] = []
  const geolocation = { getCurrentPosition() { assert.fail('must not call provider') } }
  requestLocation(geolocation, false, () => assert.fail('Unexpected coordinates'), value => errors.push(value))
  requestLocation(undefined, true, () => assert.fail('Unexpected coordinates'), value => errors.push(value))
  assert.deepEqual(errors, ['locationInsecure', 'locationUnsupported'])
})

test('permission denial, unavailable location and timeout have distinct recoverable errors', () => {
  const errors: string[] = []
  for (const code of [1, 2, 3]) {
    const mock = provider()
    requestLocation(mock.geolocation, true, () => assert.fail('Unexpected coordinates'), value => errors.push(value))
    mock.fail(code)
    mock.success()
  }
  assert.deepEqual(errors, ['locationDenied', 'locationUnavailable', 'locationTimeout'])
})

test('cancellation suppresses late callbacks after navigation or unmount', () => {
  const mock = provider()
  const cancel = requestLocation(mock.geolocation, true, () => assert.fail('Unexpected coordinates'), assert.fail)
  cancel()
  mock.success()
  mock.fail(1)
})

test('invalid coordinates and provider exceptions fail without moving the map', () => {
  const errors: string[] = []
  for (const coords of [[NaN, 30, 10], [181, 30, 10], [120, 91, 10], [120, 30, -1]]) {
    const mock = provider()
    requestLocation(mock.geolocation, true, () => assert.fail('Unexpected coordinates'), value => errors.push(value))
    mock.success(...coords)
  }
  requestLocation({ getCurrentPosition() { throw new Error('provider failure') } }, true, () => assert.fail('Unexpected coordinates'), value => errors.push(value))
  assert.deepEqual(errors, Array(5).fill('locationUnavailable'))
})
