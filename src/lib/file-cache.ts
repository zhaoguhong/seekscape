// Successful release files are immutable. Share pending reads while keeping
// cancellation local to each subscriber, including an immediate retry.
export function fileCache<T>(limit: number, persist: boolean) {
  const decoded = new Map<string, T>()
  const pending = new Map<string, { controller: AbortController; result: Promise<T>; users: number }>()

  function peek(key: string) {
    const value = decoded.get(key)
    if (value !== undefined) { decoded.delete(key); decoded.set(key, value) }
    return value
  }
  async function read(key: string, signal: AbortSignal, load: (signal: AbortSignal) => Promise<T>) {
    if (signal.aborted) throw signal.reason ?? new DOMException('Aborted', 'AbortError')
    const cached = peek(key)
    if (cached !== undefined) return cached
    let item = pending.get(key)
    if (!item) {
      const controller = new AbortController()
      const result = load(controller.signal).then(value => {
        if (controller.signal.aborted) throw new DOMException('Aborted', 'AbortError')
        if (persist) {
          decoded.set(key, value)
          if (decoded.size > limit) decoded.delete(decoded.keys().next().value!)
        }
        return value
      }).finally(() => { if (pending.get(key)?.controller === controller) pending.delete(key) })
      item = { controller, result, users: 0 }
      pending.set(key, item)
    }
    const shared = item
    shared.users++
    return new Promise<T>((resolve, reject) => {
      function abort() {
        if (--shared.users === 0) {
          if (pending.get(key) === shared) pending.delete(key)
          shared.controller.abort()
        }
        reject(signal.reason ?? new DOMException('Aborted', 'AbortError'))
      }
      signal.addEventListener('abort', abort, { once: true })
      shared.result.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort))
    })
  }
  return { read, peek }
}
