import { MAX_NOTE_LENGTH, parseSavedBackup } from './saved-plans.ts'

export interface SharedList { name: string; ids: string[]; notes?: Record<string, string> }
export const maxSharedPlaces = 100
const maxCharacters = 12000
const maxBytes = 128 * 1024

function validate(data: SharedList): SharedList {
  if (!data || typeof data.name !== 'string' || !data.name.trim() || data.name.length > 80 ||
      !Array.isArray(data.ids) || !data.ids.length || data.ids.length > maxSharedPlaces) throw Error('Invalid shared list')
  const ids = parseSavedBackup(JSON.stringify(data.ids)).favorites
  if (data.notes !== undefined && (!data.notes || typeof data.notes !== 'object' || Array.isArray(data.notes))) throw Error('Invalid notes')
  const notes: Record<string, string> = {}
  for (const [id, note] of Object.entries(data.notes ?? {})) {
    if (!ids.includes(id) || typeof note !== 'string' || note.length > MAX_NOTE_LENGTH) throw Error('Invalid note')
    if (note) notes[id] = note
  }
  return { name: data.name.trim(), ids, ...(Object.keys(notes).length ? { notes } : {}) }
}
export async function encodeSharedList(list: SharedList) {
  const raw = new TextEncoder().encode(JSON.stringify(validate(list)))
  if (raw.byteLength > maxBytes) throw Error('List too large')
  const compressed = typeof CompressionStream !== 'undefined'
  const bytes = compressed ? new Uint8Array(await new Response(new Blob([raw]).stream()
    .pipeThrough(new CompressionStream('gzip'))).arrayBuffer()) : raw
  if (bytes.length * 4 / 3 + 3 > maxCharacters) throw Error('Link too long')
  const base64 = btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
  return (compressed ? '1g.' : '1u.') + base64
}
export async function sharedListUrl(list: SharedList, language: 'zh' | 'en') {
  const url = new URL(location.pathname, location.origin)
  url.searchParams.set('view', 'saved')
  url.searchParams.set('lang', language)
  url.hash = 'list=' + await encodeSharedList(list)
  return url.href
}

export async function decodeSharedList(token: string) {
  if (token.length > maxCharacters || !/^1[gu]\.[A-Za-z0-9_-]+$/.test(token)) throw Error('Invalid link')
  const binary = atob(token.slice(3).replaceAll('-', '+').replaceAll('_', '/'))
  const bytes = Uint8Array.from(binary, c => c.charCodeAt(0))
  const stream = new Blob([bytes]).stream()
  const reader = (token.startsWith('1g.') ? stream.pipeThrough(new DecompressionStream('gzip')) : stream).getReader()
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let text = '', size = 0
  while (true) {
    const chunk = await reader.read()
    if (chunk.done) break
    size += chunk.value.length
    if (size > maxBytes) { await reader.cancel(); throw Error('List too large') }
    text += decoder.decode(chunk.value, { stream: true })
  }
  return validate(JSON.parse(text + decoder.decode()))
}
