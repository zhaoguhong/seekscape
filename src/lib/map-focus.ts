// A shared URL may need the full catalog before its first camera target exists.
// It must yield to navigation that happened while those records were loading.
// Version zero is the one-off URL target; positive versions are explicit actions.
export function createMapFocusGuard() {
  let initialFinished = false
  return {
    cancelInitial() { initialFinished = true },
    claim(version: number): boolean {
      if (version > 0) { initialFinished = true; return true }
      if (initialFinished) return false
      initialFinished = true
      return true
    },
  }
}
