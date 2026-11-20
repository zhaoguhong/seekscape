export type LocationError = 'locationDenied' | 'locationTimeout' | 'locationUnavailable' | 'locationUnsupported' | 'locationInsecure'
export interface UserLocation { longitude: number; latitude: number; accuracy: number }

// A one-time request; cancellation ignores late permission/provider callbacks.
export function requestLocation(
  geolocation: Pick<Geolocation, 'getCurrentPosition'> | undefined,
  secure: boolean,
  success: (location: UserLocation) => void,
  failure: (error: LocationError) => void,
) {
  let active = true
  const cancel = () => { active = false }
  const fail = (error: LocationError) => {
    if (!active) return
    active = false
    failure(error)
  }
  if (!secure) { fail('locationInsecure'); return cancel }
  if (!geolocation) { fail('locationUnsupported'); return cancel }
  try {
    geolocation.getCurrentPosition(({ coords }) => {
      if (!active) return
      const { longitude, latitude, accuracy } = coords
      if (!Number.isFinite(longitude) || Math.abs(longitude) > 180 || !Number.isFinite(latitude) || Math.abs(latitude) > 90 || !Number.isFinite(accuracy) || accuracy < 0) {
        fail('locationUnavailable')
        return
      }
      active = false
      success({ longitude, latitude, accuracy })
    }, (error) => fail(error.code === 1 ? 'locationDenied' : error.code === 3 ? 'locationTimeout' : 'locationUnavailable'),
    { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 })
  } catch { fail('locationUnavailable') }
  return cancel
}
