import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { zstdDecompressSync, zstdCompressSync } from 'node:zlib'

export const baselineFile = 'data-snapshot/published-ids.txt.zst'

// Keep former entries addressable even when another record becomes canonical.
export function checkPublishedIds(currentIds: string[], previousIds: string[]) {
  const current = new Set(currentIds)
  assert.equal(current.size, currentIds.length, 'Duplicate place ID')
  const missing = previousIds.filter(id => !current.has(id))
  assert(!missing.length, 'Missing published place IDs: ' + missing.slice(0, 20).join(', '))
}

export async function verifyPublishedIds(ids: string[], allowAdditions = false) {
  const previous = zstdDecompressSync(await readFile(baselineFile)).toString().trimEnd().split('\n')
  checkPublishedIds(ids, previous)
  if (ids.length === previous.length) return
  assert(allowAdditions, 'New place IDs must be recorded with npm run data:pack')
  return zstdCompressSync([...ids].sort().join('\n') + '\n')
}
