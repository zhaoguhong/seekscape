// Let initial map tiles and touch handlers settle before the national download.
// Explicit searches bypass the delay; a failed map cannot block the catalog.
export function scheduleCatalogLoad(load: () => void, mobile: boolean) {
  let finished = false
  let idle: number | undefined
  let timer: ReturnType<typeof setTimeout>
  const clear = () => {
    clearTimeout(timer)
    if (idle !== undefined && typeof cancelIdleCallback === 'function') cancelIdleCallback(idle)
  }
  const start = () => {
    if (finished) return
    finished = true
    clear()
    load()
  }
  timer = setTimeout(start, mobile ? 20000 : 8000)
  return {
    start,
    mapReady() {
      if (finished) return
      clear()
      timer = setTimeout(() => {
        if (typeof requestIdleCallback === 'function') idle = requestIdleCallback(start, { timeout: 2500 })
        else start()
      }, mobile ? 1200 : 300)
    },
    cancel() { finished = true; clear() },
  }
}
