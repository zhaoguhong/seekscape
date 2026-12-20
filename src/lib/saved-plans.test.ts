import { test } from 'node:test'
import assert from 'node:assert/strict'
import { receiveSavedRecord } from './favorites.ts'
import { availableCollectionName, reorderCollection } from './saved-collections.ts'
import { BackupSizeError, MAX_BACKUP_BYTES, MAX_NOTE_LENGTH, SAVED_PLANS_KEY, conflictingNotes, emptySavedPlans, isInCollection, mergeSavedPlans, parseSavedBackup, readSavedPlans, removeCollection, saveSavedPlans, serializeSavedBackup, type SavedPlans } from './saved-plans.ts'

const original: SavedPlans = {
  version: 1,
  collections: [{ id: 'weekend', name: '杭州周末' }],
  places: { 'west-lake': { note: '周六看日落', collectionIds: ['weekend'] } },
}

test('a separate shared list avoids equivalent names without splitting Unicode characters', () => {
  const long = '山'.repeat(75) + '🌿abc'
  const collections = ['Ｗeekend', 'weekend (2)', long].map((name, i) => ({ name, id: String(i) }))
  const plans = { ...original, collections }
  assert.equal(availableCollectionName(plans, 'Weekend'), 'Weekend (3)')
  assert.equal(availableCollectionName(plans, 'Weekend away'), 'Weekend away')
  assert.equal(availableCollectionName(plans, long), '山'.repeat(75) + ' (2)')
})

test('backups preserve stable IDs, Unicode notes and collections, including unloaded places', () => {
  const serialized = serializeSavedBackup(new Set(['west-lake', 'not-yet-loaded']), original)
  const backup = parseSavedBackup(serialized)
  assert.deepEqual(backup.favorites, ['west-lake', 'not-yet-loaded'])
  assert.deepEqual(backup.plans, original)
  assert.deepEqual(original.places['west-lake'].collectionIds, ['weekend'])
})

test('a large compact backup can be exported again without losing notes, order or visits', () => {
  const ids = Array.from({ length: 1379 }, (_, i) => 'osm-n' + (1234567890 + i))
  const note = '  地点\n\n' + '地'.repeat(MAX_NOTE_LENGTH - 8) + '  '
  const order = [ids[1], ids[0]]
  const plans: SavedPlans = { version: 1, collections: [{ id: 'trip', name: '旅程', order }], visited: [ids[1]],
    places: Object.fromEntries(ids.map((id, i) => [id, { note, collectionIds: i < 2 ? ['trip'] : [] }])) }
  const data = { format: 'seekscape-backup', version: 2, favorites: ids, plans }
  assert(Buffer.byteLength(JSON.stringify(data, null, 2)) > MAX_BACKUP_BYTES)
  const imported = parseSavedBackup(JSON.stringify(data))
  const serialized = serializeSavedBackup(new Set(imported.favorites), imported.plans)
  assert(Buffer.byteLength(serialized) <= MAX_BACKUP_BYTES)
  assert.deepEqual(parseSavedBackup(serialized), imported)
  for (let i = 0; i < 12; i++) plans.places['extra-' + i] = { note, collectionIds: [] }
  assert.throws(() => serializeSavedBackup(new Set(ids), plans), BackupSizeError)
})

test('the original favorites array and versioned favorites-only backups remain importable', () => {
  assert.deepEqual(parseSavedBackup('["west-lake","west-lake","日月潭"]'), {
    format: 'seekscape-backup', version: 1, favorites: ['west-lake', '日月潭'], plans: emptySavedPlans(),
  })
  assert.deepEqual(parseSavedBackup('{"version":1,"favorites":["west-lake"]}').favorites, ['west-lake'])
})

test('import merges list ID collisions and same-name lists without overwriting existing notes', () => {
  const incoming: SavedPlans = {
    version: 1,
    collections: [{ id: 'weekend', name: '川西备选' }, { id: 'hangzhou', name: '杭州周末' }],
    places: {
      'west-lake': { note: '导入备注', collectionIds: ['hangzhou', 'weekend'] },
      'mount-peak': { note: '核对路线', collectionIds: ['weekend'] },
    },
  }
  const merged = mergeSavedPlans(original, incoming)
  assert.deepEqual(merged.collections, [{ id: 'weekend', name: '杭州周末' }, { id: 'weekend-imported-1', name: '川西备选' }])
  assert.deepEqual(merged.places['west-lake'], { note: '周六看日落', collectionIds: ['weekend', 'weekend-imported-1'] })
  assert.deepEqual(merged.places['mount-peak'], { note: '核对路线', collectionIds: ['weekend-imported-1'] })
  assert.deepEqual(mergeSavedPlans(merged, incoming), merged, 'repeated imports are idempotent')
  assert.deepEqual(original.collections, [{ id: 'weekend', name: '杭州周末' }], 'does not mutate current state')
})

test('removing a travel list preserves notes and does not mutate favorites', () => {
  assert.equal(isInCollection(original, 'west-lake', 'weekend'), true)
  assert.equal(isInCollection(original, 'other', 'weekend'), false)
  assert.equal(isInCollection(original, 'other', ''), true)
  const removed = removeCollection(original, 'weekend')
  assert.deepEqual(removed.collections, [])
  assert.deepEqual(removed.places['west-lake'], { note: '周六看日落', collectionIds: [] })
})

test('backup note review only appends selected differences and never truncates the text', () => {
  const make = (notes: string[]): SavedPlans => ({ ...emptySavedPlans(),
    places: Object.fromEntries(notes.map((note, i) => [String(i), { note, collectionIds: [] }])) })
  const local = make(['a', 'b', 'c', '', 'same'])
  const backup = make(['first', 'x'.repeat(MAX_NOTE_LENGTH - 3), 'y'.repeat(MAX_NOTE_LENGTH - 2), 'new', 'same'])
  assert.deepEqual(conflictingNotes(local, backup).map(c => [c.slug, c.fits]), [['0', true], ['1', true], ['2', false]])
  const chosen = new Set(['0', '1'])
  const merged = mergeSavedPlans(local, backup, undefined, chosen)
  assert.equal(merged.places['0'].note, 'a\n\nfirst')
  assert.equal(merged.places['1'].note.length, MAX_NOTE_LENGTH)
  assert.equal(merged.places['2'].note, 'c')
  assert.equal(merged.places['3'].note, 'new')
  assert.deepEqual(conflictingNotes(merged, backup).map(c => c.slug), ['2'])
  assert.deepEqual(mergeSavedPlans(merged, backup, undefined, chosen), merged)
  assert.throws(() => mergeSavedPlans(local, backup, undefined, new Set(['2'])))
  assert.equal(local.places['0'].note, 'a')
})

test('list moves leave temporarily inactive members in their slots and do not touch notes or visits', () => {
  const other = { name: 'Other', id: 'other' }
  const saved = { ...original, visited: ['west-lake'], collections: [
    { ...original.collections[0], order: ['first', 'inactive', 'west-lake'] }, other,
  ] }
  const next = reorderCollection(saved, 'weekend', ['new', 'west-lake', 'first'])
  assert.deepEqual(next.collections[0].order, ['new', 'inactive', 'west-lake', 'first'])
  assert.deepEqual(saved.collections[0], { ...original.collections[0], order: ['first', 'inactive', 'west-lake'] })
  assert.equal(next.collections[1], other)
  assert.equal(next.places, saved.places)
  assert.equal(next.visited, saved.visited)
})

test('reimporting a complete note after other imports does not duplicate its paragraphs', () => {
  const make = (note: string): SavedPlans => ({ ...emptySavedPlans(), places: { park: { note, collectionIds: [] } } })
  const append = new Set(['park'])
  const first = make('Old note')
  const second = make('Bus stop\n\nBring water')
  const third = make('Museum')
  const combined = mergeSavedPlans(mergeSavedPlans(first, second, undefined, append), third, undefined, append)
  for (const backup of [first, second, third]) {
    assert.deepEqual(conflictingNotes(combined, backup), [])
    assert.deepEqual(mergeSavedPlans(combined, backup, undefined, append), combined)
  }
  for (const fragment of ['Old', 'stop', 'Bring', 'water', 'Muse']) {
    assert.equal(conflictingNotes(combined, make(fragment)).length, 1)
  }
})

test('storage events keep unsaved favorites recoverable and do not accept unreadable data', () => {
  const current = { value: new Set(['old']), source: '["old"]' }
  const draft = { ...current, value: new Set(['new', 'old']), unsaved: true }
  const other = { value: new Set(['elsewhere']), source: '["elsewhere"]' }
  const broken = { value: new Set<string>(), source: undefined }
  assert.equal(receiveSavedRecord(current, other), other)
  assert.equal(receiveSavedRecord(draft, current), draft)
  assert.deepEqual(receiveSavedRecord(current, broken), { ...current, source: undefined })
  const retained = receiveSavedRecord(draft, other)
  assert.equal(retained.value, draft.value)
  assert.equal(retained.source, undefined)
  assert.equal(receiveSavedRecord(retained, broken), retained)
  assert.equal(receiveSavedRecord(retained, { value: new Set(), source: null }).value, draft.value)
})

test('malformed, unsupported, oversized or unsafe backups are rejected before merging', () => {
  for (const input of [
    'null', '{}', 'not json', '[null]', '[42]', '[""]', '["constructor"]',
    '{"version":2,"favorites":[]}',
    '{"format":"another-app","version":1,"favorites":[]}',
    '{"version":1,"favorites":[],"plans":{"version":1,"collections":[],"places":{"__proto__":{"note":"unsafe","collectionIds":[]}}}}',
    JSON.stringify({ version: 1, favorites: [], plans: { ...original, places: { a: { note: '', collectionIds: ['missing'] } } } }),
    JSON.stringify({ version: 1, favorites: [], plans: { ...original, places: { a: { note: 'x'.repeat(2001), collectionIds: [] } } } }),
    JSON.stringify({ version: 1, favorites: [], plans: { ...original, collections: [...original.collections, ...original.collections] } }),
  ]) assert.throws(() => parseSavedBackup(input))
  assert.throws(() => parseSavedBackup(' '.repeat(MAX_BACKUP_BYTES + 1)), BackupSizeError)
  assert.equal(({} as Record<string, unknown>).note, undefined)
})

test('local storage failures remain detectable by the UI and corrupt values use an empty state', () => {
  const storage = new Map<string, string>()
  saveSavedPlans({ setItem: (key, value) => { storage.set(key, value) } }, original)
  assert.ok(storage.has(SAVED_PLANS_KEY))
  assert.deepEqual(readSavedPlans({ getItem: key => storage.get(key) ?? null }), original)
  assert.deepEqual(readSavedPlans({ getItem: () => 'bad json' }), emptySavedPlans())
  assert.deepEqual(readSavedPlans({ getItem: () => { throw new Error('blocked') } }), emptySavedPlans())
  assert.throws(() => saveSavedPlans({ setItem: () => { throw new Error('quota') } }, original), /quota/)
})

test('a failed import restores the exact legacy favorite record and leaves notes intact', async () => {
  const { persistImportedBackup, SAVED_PLANS_KEY } = await import('./saved-plans.ts')
  const { FAVORITES_KEY } = await import('./scenic.ts')
  for (const hadFavorites of [false, true]) {
    const data = new Map([[SAVED_PLANS_KEY, JSON.stringify(original)]])
    if (hadFavorites) data.set(FAVORITES_KEY, '["west-lake"]')
    const before = new Map(data)
    const storage = { getItem: (key: string) => data.get(key) ?? null, removeItem: (key: string) => { data.delete(key) },
      setItem: (key: string, value: string) => {
        if (key === SAVED_PLANS_KEY) throw new Error('QuotaExceededError')
        data.set(key, value)
      } }
    assert.throws(() => persistImportedBackup(storage, new Set(['west-lake', 'new']), original))
    assert.deepEqual(data, before)
  }
})

test('visited places are independent of favorites and survive backup merges', () => {
  const visited = { ...original, visited: ['potala-palace'] }
  const backup = parseSavedBackup(serializeSavedBackup(new Set(['west-lake']), visited))
  assert.equal(backup.version, 2)
  assert.deepEqual(backup.favorites, ['west-lake'])
  assert.deepEqual(mergeSavedPlans(visited, { ...original, visited: ['west-lake'] }).visited, ['potala-palace', 'west-lake'])
  assert.deepEqual(mergeSavedPlans(visited, original).visited, ['potala-palace'])
})

test('explicit stop order survives backups and merges without reviving an unfavorited place', async () => {
  const { collectionMembers } = await import('./saved-plans.ts')
  const plan = { ...original, collections: [{ ...original.collections[0], order: ['old', 'west-lake'] }] }
  const imported = parseSavedBackup(serializeSavedBackup(new Set(['west-lake']), plan))
  const merged = mergeSavedPlans(original, imported.plans)
  assert.deepEqual(merged.collections[0].order, ['old', 'west-lake'])
  assert.deepEqual(collectionMembers(merged, new Set(['west-lake']), 'weekend'), ['west-lake'])
})

test('batch edits use the latest favorites and notes without discarding old or unrelated memberships', async () => {
  const { editCollectionMembers, hasCollectionName } = await import('./saved-collections.ts')
  const { collectionMembers } = await import('./saved-plans.ts')
  const current: SavedPlans = {
    ...original,
    collections: [{ ...original.collections[0], order: ['archived', 'west-lake'] }, { id: 'other', name: 'ABC' }],
    places: {
      ...original.places, archived: { note: 'old', collectionIds: ['weekend'] },
      live: { note: 'updated elsewhere', collectionIds: ['weekend', 'other'] },
      toString: { note: 'first addition', collectionIds: ['other'] },
    },
    visited: ['west-lake'],
  }
  assert.ok(hasCollectionName(current, ' ＡＢＣ '))
  const favorites = new Set(['live', 'toString', 'west-lake', 'later'])
  const edits = new Map([['west-lake', false], ['later', true], ['gone', true], ['toString', true]])
  const next = editCollectionMembers(current, favorites, 'weekend', edits)
  assert.deepEqual(collectionMembers(next, favorites, 'weekend'), ['live', 'later', 'toString'])
  assert.deepEqual(next.collections[0].order, ['archived', 'live', 'later', 'toString'])
  assert.deepEqual(next.places.live, current.places.live)
  assert.deepEqual(next.places['toString'], { note: 'first addition', collectionIds: ['other', 'weekend'] })
  assert.deepEqual(next.places['west-lake'], { note: '周六看日落', collectionIds: [] })
  assert.equal(next.places.gone, undefined)
  assert.deepEqual(next.visited, current.visited)
  assert.equal(editCollectionMembers(next, favorites, 'weekend', edits), next)
  assert.equal(editCollectionMembers(current, favorites, 'removed-list', edits), current)
  assert.deepEqual(parseSavedBackup(serializeSavedBackup(favorites, next)).plans, next)
})

test('a damaged or unsupported local record never becomes permission to replace either key on import', async () => {
  const { persistImportedBackup, readPlanRecord } = await import('./saved-plans.ts')
  const { FAVORITES_KEY, readFavoriteRecord } = await import('./favorites.ts')
  const damaged = { ...original, places: { ...original.places, bad: { note: 1, collectionIds: [] } } }
  for (const [key, raw] of [
    [SAVED_PLANS_KEY, ''], [SAVED_PLANS_KEY, '{'], [SAVED_PLANS_KEY, JSON.stringify(damaged)],
    [SAVED_PLANS_KEY, JSON.stringify({ ...original, version: 3 })],
    [FAVORITES_KEY, '["west-lake",null]'], [FAVORITES_KEY, '["west-lake",""]'], [FAVORITES_KEY, '{}'],
  ]) {
    const entries = new Map([[FAVORITES_KEY, '["west-lake"]'], [SAVED_PLANS_KEY, JSON.stringify(original)]])
    entries.set(key, raw)
    const writes: string[] = []
    const storage = { getItem: (name: string) => entries.get(name) ?? null,
      setItem: (name: string) => { writes.push(name) }, removeItem: (name: string) => { writes.push(name) } }
    const prior = { favorites: readFavoriteRecord(storage), plans: readPlanRecord(storage) }
    assert.equal((key === SAVED_PLANS_KEY ? prior.plans : prior.favorites).source, undefined)
    if (key === SAVED_PLANS_KEY) assert.throws(() => saveSavedPlans(storage, { ...prior.plans.value, visited: ['wd-q243'] }, prior.plans))
    const next = new Set(['wd-q243'])
    assert.throws(() => persistImportedBackup(storage, next, original, prior))
    assert.throws(() => persistImportedBackup(storage, next, original))
    assert.deepEqual(writes, [])
  }
})

test('failed initial reads and intervening edits are protected, while a quota failure remains retryable', async () => {
  const { readPlanRecord } = await import('./saved-plans.ts')
  let value: string | null = null, full = false
  const storage = { getItem: () => value, setItem: (_: string, raw: string) => {
    if (full) throw Error('quota')
    value = raw
  } }
  const blocked = readPlanRecord({ getItem: () => { throw Error('blocked') } })
  assert.throws(() => saveSavedPlans(storage, original, blocked))
  const empty = readPlanRecord(storage)
  assert.equal(empty.source, null)
  full = true
  assert.throws(() => saveSavedPlans(storage, original, empty), /quota/)
  full = false
  saveSavedPlans(storage, original, empty)
  assert.throws(() => saveSavedPlans(storage, emptySavedPlans(), empty))
  assert.deepEqual(readSavedPlans(storage), original)
})

test('collection checks only use own properties and keep unknown legacy IDs intact', async () => {
  const { collectionMembers } = await import('./saved-plans.ts')
  const ids = ['west-lake', 'toString', 'valueOf', 'hasOwnProperty', '日月潭']
  const favorites = new Set(parseSavedBackup(JSON.stringify(ids)).favorites)
  assert.deepEqual(collectionMembers(original, favorites, 'weekend'), ['west-lake'])
  assert.deepEqual(parseSavedBackup(serializeSavedBackup(favorites, original)).favorites, ids)
})

test('undo and same-name merges preserve the effective local order, including members never moved by hand', async () => {
  const { collectionMembers } = await import('./saved-plans.ts')
  const { restoreFavorite } = await import('./favorites.ts')
  const list = (ids: string[], order?: string[]): SavedPlans => ({
    version: 1, collections: [{ id: 'trip', name: 'Weekend', order }],
    places: Object.fromEntries(ids.map(slug => [slug, { note: '', collectionIds: ['trip'] }])),
  })
  const favorites = restoreFavorite(new Set(['a', 'c', 'later']), 'b', 1)
  assert.deepEqual([...favorites], ['a', 'b', 'c', 'later'])
  const incoming = list(['d', 'c', 'b'], ['d', 'c', 'b'])
  for (const order of [undefined, ['b', 'a']]) {
    const current = list(['a', 'b', 'c'], order)
    const merged = mergeSavedPlans(current, incoming, favorites)
    const expected = [...collectionMembers(current, favorites, 'trip'), 'd']
    assert.deepEqual(collectionMembers(merged, new Set([...favorites, 'd']), 'trip'), expected)
    assert.deepEqual(mergeSavedPlans(merged, incoming, favorites), merged)
  }
})
