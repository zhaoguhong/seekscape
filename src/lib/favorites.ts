export const FAVORITES_KEY = 'seekscape:favorites:v1'

export function readFavorites(storage: Pick<Storage, 'getItem'>): Set<string> {
  try {
    const parsed: unknown = JSON.parse(storage.getItem(FAVORITES_KEY) ?? '[]')
    if (!Array.isArray(parsed)) return new Set()
    return new Set(parsed.filter((value): value is string => typeof value === 'string' && value.length > 0))
  } catch {
    return new Set()
  }
}
