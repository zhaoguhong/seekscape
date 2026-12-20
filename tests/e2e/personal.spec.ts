import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { FAVORITES_KEY } from '../../src/lib/favorites.ts'
import { MAX_BACKUP_BYTES, SAVED_PLANS_KEY } from '../../src/lib/saved-plans.ts'
import { decodeSharedList, encodeSharedList } from '../../src/lib/shared-list.ts'
import { lookupShard } from '../../src/lib/local-catalog.ts'

const ids = ['west-lake', 'wd-q243']
const plans = { version: 1, collections: [{ name: 'Weekend', id: 'trip' }], visited: ['west-lake'],
  places: Object.fromEntries(ids.map(id => [id, { collectionIds: ['trip'], note: 'Private · ' + id }])) }
const saved = '/?view=saved&lang=en'

test.beforeEach(async ({ page }) => {
  await page.route('https://tiles.openfreemap.org/**', route => route.abort())
})

async function seed(page: Page, rawPlans = JSON.stringify(plans), rawIds = JSON.stringify(ids)) {
  await page.addInitScript(({ entries }) => {
    for (const [key, value] of entries) if (localStorage.getItem(key) === null) localStorage.setItem(key, value)
  }, { entries: [[FAVORITES_KEY, rawIds], [SAVED_PLANS_KEY, rawPlans]] })
}

async function expandDetail(page: Page) {
  if (page.viewportSize()!.width < 600) await page.locator('.mobile-place-preview .primary-button').click()
  await expect(page.locator('.area-detail h2')).toBeVisible()
}

test('a failed ID index leaves other saved cities usable and retry resolves the original order', async ({ page }) => {
  const members = ['west-lake', 'wd-q243', 'wuling-mountains', 'taihang-mountains']
  const record = { ...plans, collections: [{ ...plans.collections[0], order: [...members].reverse() }],
    places: Object.fromEntries(members.map(id => [id, { collectionIds: ['trip'], note: 'My note' }])) }
  await seed(page, JSON.stringify(record), JSON.stringify(members))
  const shard = lookupShard('wd-q243')
  let blocked = true
  const requests: string[] = []
  await page.route('**/data/local/v2/ids-*', route => {
    const file = new URL(route.request().url()).pathname.split('/').at(-1)!
    requests.push(file)
    return blocked && file.startsWith('ids-' + shard + '.json') ? route.fulfill({ status: 503 }) : route.continue()
  })
  await page.goto(saved)
  const shell = page.locator('.app-shell')
  await expect(shell).toHaveAttribute('data-catalog-state', 'partial-error')
  await expect(page.locator('[data-place-id]')).toHaveCount(3)
  await page.locator('.saved-collection-select select').selectOption('trip')
  await page.locator('.collection-order summary').click()
  const stop = page.locator('.collection-order li').nth(2)
  await expect(stop).toContainText('wd-q243')
  await expect(page.locator('[data-place-id="west-lake"]')).toHaveCount(1)
  blocked = false
  requests.length = 0
  await page.locator('.catalog-notice button').filter({ hasText: 'Reload' }).click()
  await expect(shell).toHaveAttribute('data-catalog-state', 'ready')
  await expect(page.locator('[data-place-id]')).toHaveCount(4)
  await expect(stop).toContainText('Eiffel Tower')
  expect(requests.every(file => file.startsWith('ids-' + shard + '.json'))).toBe(true)
  expect(await page.evaluate(key => localStorage.getItem(key), FAVORITES_KEY)).toBe(JSON.stringify(members))
  expect(await page.evaluate(key => localStorage.getItem(key), SAVED_PLANS_KEY)).toBe(JSON.stringify(record))
})

test('a 200 response with an invalid ID table cannot poison the next retry', async ({ page }) => {
  await seed(page)
  const requests: string[] = []
  let broken = true
  await page.route('**/data/local/v2/ids-' + lookupShard('wd-q243') + '.json*', route => {
    requests.push(route.request().url())
    return broken ? route.fulfill({ json: [] }) : route.continue()
  })
  await page.goto(saved)
  const shell = page.locator('.app-shell')
  await expect(shell).toHaveAttribute('data-catalog-state', 'partial-error')
  await expect(page.locator('[data-place-id="west-lake"]')).toBeVisible()
  broken = false
  requests.length = 0
  await page.locator('.catalog-notice button').filter({ hasText: 'Reload' }).click()
  await expect.poll(() => requests.length, { timeout: 4_000 }).toBeGreaterThan(0)
  await expect(shell).toHaveAttribute('data-catalog-state', 'ready')
  await expect(page.locator('[data-place-id="wd-q243"]')).toBeVisible()
})

test('late city data keeps the last moved stop visible in a long list', async ({ page }) => {
  const base = JSON.parse(await readFile('public/data/scenic-areas.json', 'utf8')) as { slug: string }[]
  const members = base.slice(0, 33).map(place => place.slug)
  await seed(page, JSON.stringify({ ...plans, collections: [{ ...plans.collections[0], order: members }],
    places: Object.fromEntries(members.map(slug => [slug, { collectionIds: ['trip'], note: '' }])) }), JSON.stringify(members))
  let release!: () => void
  const paused = new Promise<void>(resolve => { release = resolve })
  await page.route('**/data/local/v2/ids-*', async route => { await paused; await route.continue() })
  try {
    await page.goto('/?view=saved&lang=zh')
    await page.locator('.saved-collection-select select').selectOption('trip')
    await page.locator('.collection-order summary').click()
    const rows = page.locator('.collection-order li')
    await rows.nth(29).getByRole('button').last().click()
    await rows.nth(30).getByRole('button').last().click()
    await expect(rows.nth(31)).toContainText(members[29])
    release()
    await expect(page.locator('.app-shell')).toHaveAttribute('data-catalog-state', 'ready')
    await expect(rows.nth(31)).not.toContainText(members[29])
    await expect(rows.nth(31)).toBeInViewport({ ratio: .95 })
    await expect(rows.nth(31).getByRole('button').last()).toBeFocused()
  } finally { release() }
})

test('long lists support direct moves, keyboard undo and stale order protection', async ({ page, context }) => {
  const members = ['west-lake', ...Array.from({ length: 30 }, (_, i) => 'archived-' + i), 'wd-q243', 'wuling-mountains']
  const order = [members[0], 'inactive', ...members.slice(1)]
  const data = { ...plans, collections: [{ ...plans.collections[0], order }],
    places: Object.fromEntries(order.map(slug => [slug, { note: 'Private ' + slug, collectionIds: ['trip'] }])) }
  await seed(page, JSON.stringify(data), JSON.stringify(members))
  await page.goto(saved)
  await page.locator('.saved-collection-select select').selectOption('trip')
  const panel = page.locator('.collection-order')
  const rows = panel.locator('li')
  const edit = panel.getByRole('button', { name: 'Move by number' })
  const undo = panel.getByRole('button', { name: 'Undo' })
  const read = () => page.evaluate(key => JSON.parse(localStorage.getItem(key)!), SAVED_PLANS_KEY)
  await panel.locator('summary').press('Enter')
  await expect(rows).toHaveCount(30)
  await rows.last().getByRole('button').last().click()
  await expect(rows).toHaveCount(31)
  await expect(rows.last()).toContainText(members[29])
  await expect(rows.last()).toBeInViewport({ ratio: .95 })
  await expect(rows.last().getByRole('button').last()).toBeFocused()
  await undo.click()
  await expect.poll(read).toEqual(data)
  await edit.press('Enter')
  const form = panel.locator('.order-form')
  const from = form.getByLabel('From')
  const to = form.getByLabel('To')
  await expect(from).toBeFocused()
  for (const invalid of ['0', '34', '1.5', '1', '1e1']) {
    await to.fill(invalid)
    await expect(form.getByRole('button')).toBeDisabled()
  }
  await to.fill('３２')
  await expect(form).toContainText('Eiffel Tower')
  await expect(form).not.toContainText('Private')
  await to.press('Enter')
  await expect(undo).toBeFocused()
  await expect(panel.locator('.just-moved')).toContainText('West Lake')
  await expect(rows).toHaveCount(3)
  const moved = await read()
  expect(moved.collections[0].order[32]).toBe('west-lake')
  expect(moved.collections[0].order[1]).toBe('inactive')
  expect(moved.places).toEqual(data.places)
  expect(moved.visited).toEqual(data.visited)
  await undo.press('Enter')
  await expect(edit).toBeFocused()
  await expect.poll(read).toEqual(data)
  await edit.click()
  await to.press('Escape')
  await expect(edit).toBeFocused()
  await rows.first().getByRole('button').last().click()
  await expect(undo).toBeVisible()
  const other = await context.newPage()
  await other.goto('/favicon.svg')
  await other.evaluate(([key, raw]) => localStorage.setItem(key, raw), [SAVED_PLANS_KEY, JSON.stringify(moved)])
  await expect(undo).toHaveCount(0)
  await expect.poll(read).toEqual(moved)
})

test('oversize backups keep the page available for an explicit recovery download', async ({ page }) => {
  await page.addInitScript(({ plans, ids, favoritesKey, plansKey }) => {
    const note = '地'.repeat(2000)
    for (let i = 0; i < 1400; i++) plans.places['legacy-' + i] = { note, collectionIds: [] }
    localStorage.setItem(favoritesKey, JSON.stringify(ids))
    const record = JSON.stringify(plans)
    try { localStorage.setItem(plansKey, record) }
    catch (error) {
      // WebKit can cap localStorage below the size of this fixture. Supply
      // just the initial read, leaving the download and parsing unchanged.
      if (!(error instanceof DOMException) || error.name !== 'QuotaExceededError') throw error
      const get = Storage.prototype.getItem
      Storage.prototype.getItem = function (key) {
        return get.call(this, key) ?? (this === localStorage && key === plansKey ? record : null)
      }
    }
  }, { plans, ids, favoritesKey: FAVORITES_KEY, plansKey: SAVED_PLANS_KEY })
  await page.goto(saved)
  await page.locator('.saved-tools-manage > summary').click()
  await page.locator('input[type=file]').setInputFiles({
    name: 'oversize.json', mimeType: 'application/json', buffer: Buffer.alloc(MAX_BACKUP_BYTES + 1),
  })
  await expect(page.locator('.saved-tools-status')).toContainText('Nothing was imported')
  await page.getByRole('button', { name: 'Export backup' }).click()
  await expect(page.locator('.saved-tools-status')).toContainText('manual recovery')
  const downloading = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download page records' }).click()
  const download = await downloading
  expect(download.suggestedFilename()).toMatch(/^seekscape-page-/)
  const raw = JSON.parse(await readFile(await download.path(), 'utf8'))
  expect(JSON.parse(raw[FAVORITES_KEY])).toEqual(ids)
  const copy = JSON.parse(raw[SAVED_PLANS_KEY])
  expect(copy.visited).toEqual(plans.visited)
  expect(Object.keys(copy.places)).toHaveLength(1402)
  expect(copy.places['legacy-1399'].note).toBe('地'.repeat(2000))
  expect(copy.places['west-lake']).toEqual(plans.places['west-lake'])
  expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key)!).places['west-lake'], SAVED_PLANS_KEY))
    .toEqual(plans.places['west-lake'])
})

test('unreadable plans and mixed legacy records survive edits and remain downloadable verbatim', async ({ page }) => {
  const rawPlans = JSON.stringify({ ...plans, places: { ...plans.places, invalid: { note: 17, collectionIds: [] } } })
  const rawIds = '["west-lake", null]'
  await seed(page, rawPlans, rawIds)
  await page.goto('/?place=wd-q243&lang=en')
  await expandDetail(page)
  await page.locator('.visited-toggle').click()
  await page.locator('.detail-actions .primary-button').click()
  await page.locator('nav:visible').getByRole('link', { name: 'Saved' }).click()
  await expect(page.locator('.saved-recovery [role=alert]')).toBeVisible()
  await page.locator('.saved-tools-manage > summary').click()
  await expect(page.getByRole('button', { name: 'Import backup' })).toBeDisabled()
  const downloading = page.waitForEvent('download')
  await page.locator('.saved-recovery button').click()
  const file = await readFile(await (await downloading).path(), 'utf8')
  expect(JSON.parse(file)).toEqual({ [FAVORITES_KEY]: rawIds, [SAVED_PLANS_KEY]: rawPlans })
  expect(await page.evaluate(key => localStorage.getItem(key), SAVED_PLANS_KEY)).toBe(rawPlans)
  expect(await page.evaluate(key => localStorage.getItem(key), FAVORITES_KEY)).toBe(rawIds)
})

test('a concurrent note pauses autosave and a later quota failure leaves both versions recoverable', async ({ page, context }) => {
  await seed(page)
  const other = await context.newPage()
  await other.goto('/favicon.svg')
  await page.bringToFront()
  await page.goto('/?place=west-lake&lang=en')
  await expandDetail(page)
  const editor = page.locator('.saved-place-editor')
  const note = editor.locator('textarea')
  const otherVersion = (note: string) => other.evaluate(({ key, note }) => {
    const latest = JSON.parse(localStorage.getItem(key)!)
    latest.places['west-lake'].note = note
    localStorage.setItem(key, JSON.stringify(latest))
  }, { key: SAVED_PLANS_KEY, note })
  const read = () => other.evaluate(key => JSON.parse(localStorage.getItem(key)!).places['west-lake'].note, SAVED_PLANS_KEY)
  await expect(note).toHaveValue('Private · west-lake')
  await note.fill('Resume after revert')
  await otherVersion('Temporary edit')
  await expect(editor.getByRole('alert')).toContainText('Autosave is paused')
  await note.blur()
  expect(await read()).toBe('Temporary edit')
  await otherVersion('Private · west-lake')
  await expect(editor.getByRole('alert')).toHaveCount(0)
  await expect.poll(read, { timeout: 4_000 }).toBe('Resume after revert')
  await note.fill('My draft')
  await otherVersion('Other tab')
  await expect(editor.getByRole('alert')).toContainText('Autosave is paused')
  await note.blur()
  await expect(note).toHaveValue('My draft')
  expect(await read()).toBe('Other tab')
  await editor.getByRole('button', { name: 'Keep both notes' }).click()
  await expect.poll(read).toBe('Other tab\n\nMy draft')
  await page.evaluate(key => {
    const write = Storage.prototype.setItem
    Storage.prototype.setItem = function (k, value) {
      if (k === key) throw new DOMException('Storage full', 'QuotaExceededError')
      write.call(this, k, value)
    }
  }, SAVED_PLANS_KEY)
  await note.fill('Only stored in this page')
  await note.blur()
  await expect(editor.getByRole('status')).toContainText('export a backup')
  await otherVersion('Newer version')
  await page.locator('nav:visible').getByRole('link', { name: 'Saved' }).click()
  await expect(page.locator('.saved-recovery [role=alert]')).toBeVisible()
  await page.locator('.saved-tools-manage > summary').click()
  const downloading = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export backup' }).click()
  const contents = await readFile(await (await downloading).path())
  expect(JSON.parse(contents.toString()).plans.places['west-lake'].note).toBe('Only stored in this page')
  expect(await read()).toBe('Newer version')
  await page.reload()
  await page.locator('input[type=file]').setInputFiles({ name: 'recovered.json', mimeType: 'application/json', buffer: contents })
  const review = page.getByRole('dialog')
  await review.getByRole('checkbox').check()
  await review.getByRole('button', { name: 'Merge backup' }).click()
  await expect.poll(read).toBe('Newer version\n\nOnly stored in this page')
  await other.close()
})

test('leaving a note conflict keeps the draft in the backup and the other version in storage', async ({ page, context }) => {
  await seed(page)
  const other = await context.newPage()
  await other.goto('/favicon.svg')
  await page.bringToFront()
  await page.goto('/?place=west-lake&lang=en')
  await expandDetail(page)
  await page.locator('.saved-place-editor textarea').fill('Draft for later')
  await other.evaluate(key => {
    const latest = JSON.parse(localStorage.getItem(key)!)
    latest.places['west-lake'].note = 'Other version'
    localStorage.setItem(key, JSON.stringify(latest))
  }, SAVED_PLANS_KEY)
  await expect(page.locator('.saved-note-conflict blockquote')).toHaveText('Other version')
  await page.locator('nav:visible').getByRole('link', { name: 'Saved' }).click()
  await expect(page.locator('.saved-recovery [role=alert]')).toBeVisible()
  await page.locator('.saved-tools-manage > summary').click()
  const downloading = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export backup' }).click()
  const backup = JSON.parse(await readFile(await (await downloading).path(), 'utf8'))
  expect(backup.plans.places['west-lake'].note).toBe('Draft for later')
  expect(await other.evaluate(key => JSON.parse(localStorage.getItem(key)!).places['west-lake'].note, SAVED_PLANS_KEY)).toBe('Other version')
  await other.close()
})

test('undo restores order and changing list contents invalidates the previous link and notes choice', async ({ page }) => {
  await seed(page)
  await page.goto(saved)
  await page.locator('.saved-collection-select select').selectOption('trip')
  await page.locator('.saved-tools-manage > summary').click()
  await page.locator('.share-list summary').click()
  const share = page.locator('.share-list')
  await share.locator('input[type=checkbox]').check()
  await share.locator('button').click()
  await expect(share.locator('input[readonly]')).toBeVisible()
  await page.locator('[data-place-id="west-lake"] + .card-save').click()
  await expect(share.locator('input[readonly]')).toHaveCount(0)
  await expect(share.locator('input[type=checkbox]')).not.toBeChecked()
  await page.locator('.toast button').click()
  await expect(page.locator('[data-place-id]').first()).toHaveAttribute('data-place-id', 'west-lake')
  expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key)!), FAVORITES_KEY)).toEqual(ids)
})

test('detail back returns to the selected footprint region and to a read-only shared list', async ({ page }) => {
  await seed(page)
  await page.goto(saved)
  await page.locator('.footprints summary').click()
  await page.getByRole('button', { name: /Zhejiang.*Visited 1/ }).click()
  await page.locator('.footprints li a').click()
  await expandDetail(page)
  await page.locator('.detail-back').click()
  await expect(page.locator('.footprints[open] li a')).toHaveText('West Lake')

  const shared = await encodeSharedList({ name: 'Weekend', ids: ['wd-q998042', 'wd-q243'] })
  await page.goto(saved + '#list=' + shared)
  const preview = page.locator('dialog.shared-list-preview')
  await preview.getByRole('link', { name: 'Eiffel Tower' }).click()
  await expandDetail(page)
  await page.locator('.detail-back').click()
  await expect(preview.getByRole('link', { name: 'Eiffel Tower' })).toBeVisible()
  expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key)!), SAVED_PLANS_KEY)).toEqual(plans)
  await preview.getByRole('button', { name: 'Save to my lists' }).click()
  await expect(page.locator('[data-place-id]')).toHaveCount(3)
  expect(await page.locator('[data-place-id]').evaluateAll(nodes => nodes.map(node => node.getAttribute('data-place-id'))))
    .toEqual([...ids, 'wd-q998042'])
})

test('a shared list can be saved separately and only selected notes are appended once', async ({ page }) => {
  await seed(page)
  const order = ['wd-q243', 'wd-q998042', 'west-lake']
  const shared = await encodeSharedList({ name: 'Weekend', ids: order,
    notes: { 'wd-q243': 'Meet me', 'west-lake': '天'.repeat(2000), 'wd-q998042': 'New note' } })
  const url = saved + '#list=' + shared
  await page.goto(url)
  const preview = page.locator('dialog.shared-list-preview')
  const read = () => page.evaluate(key => JSON.parse(localStorage.getItem(key)!), SAVED_PLANS_KEY)
  await expect(preview.getByRole('radio', { name: /Merge into/ })).toBeChecked()
  await expect(preview).not.toContainText('Private')
  await expect(preview).toContainText('exceed 2,000')
  await expect(preview.getByRole('checkbox')).toHaveCount(1)
  await expect(preview.getByRole('checkbox')).not.toBeChecked()
  await preview.getByRole('checkbox', { name: /Append this note/ }).check()
  await preview.getByRole('radio', { name: /Save separately as “Weekend \(2\)”/ }).check()
  expect(await read()).toEqual(plans)
  await preview.getByRole('button', { name: 'Save to my lists' }).click()
  await expect(preview).toHaveCount(0)
  const result = await read()
  expect(result.collections).toEqual([plans.collections[0], { id: expect.any(String), name: 'Weekend (2)', order }])
  await expect(page.locator('.saved-collection-select select')).toHaveValue(result.collections[1].id)
  expect(result.visited).toEqual(plans.visited)
  expect(result.places['wd-q243']).toEqual({ note: 'Private · wd-q243\n\nMeet me', collectionIds: ['trip', result.collections[1].id] })
  expect(result.places['west-lake'].note).toBe(plans.places['west-lake'].note)
  expect(result.places['wd-q998042']).toEqual({ note: 'New note', collectionIds: [result.collections[1].id] })
  await page.goto(url)
  await expect(preview.getByRole('radio', { name: /Merge into/ })).toBeChecked()
  await expect(preview.getByRole('checkbox')).toHaveCount(0)
  await preview.getByRole('button', { name: 'Save to my lists' }).click()
  await expect(preview).toHaveCount(0)
  expect((await read()).places).toMatchObject({
    'wd-q243': { note: result.places['wd-q243'].note }, 'west-lake': { note: result.places['west-lake'].note },
  })
})

test('a local edit during preview cancels the previous note choice without revealing the local text', async ({ page, context }) => {
  await seed(page)
  const shared = await encodeSharedList({ name: 'Weekend', ids, notes: { 'wd-q243': 'Meet at the tower' } })
  await page.goto(saved + '#list=' + shared)
  const preview = page.locator('dialog.shared-list-preview')
  const append = preview.getByRole('checkbox')
  await append.check()
  const updated = structuredClone(plans)
  updated.places['wd-q243'].note = 'Updated private note'
  const other = await context.newPage()
  await other.goto('/favicon.svg')
  await other.evaluate(([key, raw]) => localStorage.setItem(key, raw), [SAVED_PLANS_KEY, JSON.stringify(updated)])
  await expect(append).not.toBeChecked()
  await expect(preview).not.toContainText('Updated private note')
  await preview.getByRole('button', { name: 'Save to my lists' }).click()
  await expect(preview).toHaveCount(0)
  expect(await other.evaluate(key => JSON.parse(localStorage.getItem(key)!).places, SAVED_PLANS_KEY)).toEqual(updated.places)
})

test('at the list limit a shared list can only merge and switching links clears consent', async ({ page }) => {
  const collections = [...plans.collections, ...Array.from({ length: 99 }, (_, i) => ({ id: 'trip-' + i, name: 'List ' + i }))]
  const original = { ...plans, collections }
  await seed(page, JSON.stringify(original))
  const shared = async (name: string, note: string) => saved + '#list=' + await encodeSharedList({ name, ids, notes: { 'wd-q243': note } })
  await page.goto(await shared('Weekend', 'First note'))
  const preview = page.locator('dialog.shared-list-preview')
  const save = preview.getByRole('button', { name: 'Save to my lists' })
  await expect(preview.getByRole('radio', { name: /Save separately/ })).toBeDisabled()
  await expect(save).toBeEnabled()
  await preview.getByRole('checkbox').check()
  await page.goto(await shared('New trip', 'Second note'))
  await expect(preview).toContainText('Second note')
  await expect(preview.getByRole('checkbox')).not.toBeChecked()
  await expect(save).toBeDisabled()
  await page.keyboard.press('Escape')
  await expect(preview).toHaveCount(0)
  expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key)!), SAVED_PLANS_KEY)).toEqual(original)
})

test('place sharing excludes saved filters, campaign parameters and fragments', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', { value: undefined })
    Object.defineProperty(navigator, 'clipboard', { value: {
      writeText: async (url: string) => { document.documentElement.dataset.copiedUrl = url },
    } })
  })
  await page.goto('/?place=west-lake&lang=en&q=private&campaign=private#private')
  await expandDetail(page)
  await page.locator('.detail-actions .secondary-button').click()
  const href = await page.locator('html').getAttribute('data-copied-url')
  expect(new URL(href!).search).toBe('?place=west-lake&lang=en')
  expect(new URL(href!).hash).toBe('')
})

test('failed place sharing offers the same clean URL for manual copying', async ({ page }) => {
  await page.addInitScript(() => {
    const deny = () => { throw new DOMException('Unavailable', 'NotAllowedError') }
    Object.defineProperty(navigator, 'share', { value: deny })
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: deny } })
  })
  await page.goto('/?place=west-lake&lang=en&q=private&campaign=private#private')
  await expandDetail(page)
  await page.getByRole('button', { name: 'Share this place' }).click()
  const input = page.getByRole('textbox', { name: 'Select the link to copy it manually' })
  await expect(input).toBeFocused()
  const link = new URL(await input.inputValue())
  expect(link.search).toBe('?place=west-lake&lang=en')
  expect(link.hash).toBe('')
  await input.click()
  await expect.poll(() => input.evaluate((node: HTMLInputElement) => [node.selectionStart, node.selectionEnd])).toEqual([0, link.href.length])
  await page.locator('.detail-back').click()
  await expect(input).toHaveCount(0)
})

test('v2 imports restore visits, GPX and KML omit pending points, print keeps the place', async ({ page }) => {
  const order = ['west-lake', 'funiu-mountains', 'wd-q243']
  const backup = { format: 'seekscape-backup', version: 2, favorites: order, plans }
  await page.goto(saved)
  const input = page.locator('.saved-tools input[type=file]')
  await input.setInputFiles({ name: 'v2.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) })
  await expect(page.locator('.footprints summary')).toContainText('1')
  await input.setInputFiles({ name: 'legacy.json', mimeType: 'application/json', buffer: Buffer.from('["toString"]') })
  await expect(page.locator('.saved-collection-select')).toContainText('(4)')
  await page.locator('.saved-collection-select select').selectOption('trip')
  await expect(page.locator('[data-place-id]')).toHaveCount(2)
  await page.locator('.saved-collection-select select').selectOption('')
  await page.locator('.saved-tools-manage > summary').click()
  for (const format of ['gpx', 'kml']) {
    await page.locator('.collection-files select').selectOption(format)
    const downloading = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Export list' }).click()
    const text = await readFile(await (await downloading).path(), 'utf8')
    expect(text).not.toContain('Private')
    const xml = await page.evaluate(body => {
      const doc = new DOMParser().parseFromString(body, 'application/xml')
      return {
        errors: doc.getElementsByTagName('parsererror').length,
        names: [...doc.querySelectorAll('wpt, Placemark')].filter(node => node.localName === 'wpt' || node.querySelector('Point'))
          .map(node => node.querySelector('name')?.textContent),
      }
    }, text)
    expect(xml).toEqual({ errors: 0, names: ['West Lake', 'Eiffel Tower'] })
  }
  await page.locator('.export-notes input').check()
  await page.evaluate(() => { window.print = () => {} })
  await page.getByRole('button', { name: 'Print list' }).click()
  await page.emulateMedia({ media: 'print' })
  await expect(page.locator('.travel-print section')).toHaveCount(4)
  await expect(page.locator('.travel-print section').nth(1)).toContainText('Map location awaiting verification.')
  await expect(page.locator('.travel-print section').first()).toContainText('Private · west-lake')
})

test('file and print consent is single-use and independent from sharing', async ({ page }) => {
  await seed(page)
  await page.goto(saved)
  const manage = page.locator('.saved-tools-manage > summary')
  await manage.click()
  const consent = page.locator('.export-notes input')
  const share = page.locator('.share-list input[type=checkbox]')
  await consent.check()
  await manage.click()
  await expect(consent).toHaveCount(0)
  await manage.click()
  await expect(consent).not.toBeChecked()
  await consent.check()
  await page.locator('.saved-collection-select select').selectOption('trip')
  await expect(consent).not.toBeChecked()
  await page.locator('.share-list summary').click()
  await share.check()
  const downloadFile = async () => {
    const downloading = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Export list' }).click()
    return readFile(await (await downloading).path(), 'utf8')
  }
  expect(await downloadFile()).not.toContain('Private')
  await share.uncheck()
  for (const format of ['geojson', 'gpx', 'kml']) {
    await page.locator('.collection-files select').selectOption(format)
    await consent.check()
    await expect(share).not.toBeChecked()
    expect(await downloadFile()).toContain('Private · west-lake')
    await expect(consent).not.toBeChecked()
    expect(await downloadFile()).not.toContain('Private')
  }
  await page.evaluate(() => { window.print = () => { throw Error('Printing unavailable') } })
  await consent.check()
  await page.getByRole('button', { name: 'Print list' }).click()
  await expect(page.locator('.collection-files [role=status]')).toBeVisible()
  await expect(consent).not.toBeChecked()
  await expect(page.locator('.travel-print')).toHaveCount(0)
})

test('closing backup tools clears consent and the next link contains only ordered IDs and the list name', async ({ page, browser }) => {
  const order = ['hukou-waterfalls-shaanxi-huang-he-hu-kou-pu-bu-lv', 'hukou-waterfalls-shanxi-huang-he-hu-kou-pu-bu-lv',
    'funiu-mountains', 'west-lake', 'wd-q243']
  const data = { ...plans, collections: [{ ...plans.collections[0], order }],
    places: Object.fromEntries(order.map(id => [id, { note: 'Private ' + id, collectionIds: ['trip'] }])) }
  await seed(page, JSON.stringify(data), JSON.stringify([...order].reverse()))
  await page.goto('/?view=saved&lang=zh')
  await page.locator('.saved-collection-select select').selectOption('trip')
  const panel = page.locator('.collection-order')
  await panel.locator('summary').press('Enter')
  await expect(panel.locator('li').nth(0)).toContainText('延安市')
  await expect(panel.locator('li').nth(1)).toContainText('临汾市')
  await expect(panel.locator('li').nth(2)).toContainText('待核实')
  await expect(panel.locator('li').nth(3)).not.toContainText('km')
  await expect(panel.locator('.collection-gap')).toContainText('第 4 处与第 5 处')
  const manage = page.locator('.saved-tools-manage > summary')
  const share = page.locator('.share-list')
  const checkbox = share.locator('input[type=checkbox]')
  const link = share.locator('input[readonly]')
  await manage.click()
  await share.locator('summary').click()
  await checkbox.check()
  await share.locator('button').click()
  const optIn = new URL(await link.inputValue())
  expect((await decodeSharedList(optIn.hash.slice(6))).notes?.['west-lake']).toBe('Private west-lake')
  await manage.click()
  await expect(link).toHaveCount(0)
  await manage.click()
  await share.locator('summary').click()
  await expect(checkbox).not.toBeChecked()
  await share.locator('button').click()
  const url = new URL(await link.inputValue())
  expect(await decodeSharedList(url.hash.slice(6))).toEqual({ name: 'Weekend', ids: order })
  expect([...url.searchParams.keys()]).toEqual(['view', 'lang'])
  const guest = await browser.newPage()
  try {
    await guest.route('https://tiles.openfreemap.org/**', route => route.abort())
    await seed(guest)
    await guest.goto(url.href)
    const dialog = guest.getByRole('dialog')
    await expect(dialog.locator('li').first()).toContainText('延安市')
    await expect(dialog.locator('li').nth(1)).toContainText('临汾市')
    await expect(dialog.locator('li').nth(2)).toContainText('待核实')
    await expect(dialog).not.toContainText('Private')
    expect(await guest.evaluate(key => localStorage.getItem(key), FAVORITES_KEY)).toBe(JSON.stringify(ids))
    expect(await guest.evaluate(key => localStorage.getItem(key), SAVED_PLANS_KEY)).toBe(JSON.stringify(plans))
  } finally { await guest.close() }
})

test('legacy IDs survive damaged imports, quota rollback and a second-device restore', async ({ page, browser }) => {
  const order = ['overture-50547d5f-5a30-4ad1-a4c1-b6ddf9ff79a7', 'funiu-mountains', 'taihang-mountains', 'old-unlisted-id']
  const favorites = [...order].reverse()
  const data = { version: 1, collections: [{ id: 'old', name: 'Old trip', order }],
    places: Object.fromEntries(order.map(id => [id, { note: 'Private ' + id, collectionIds: ['old'] }])),
    visited: [order[0], order[2]] }
  const raw = [JSON.stringify(favorites), JSON.stringify(data)]
  const savedBytes = (tab: Page) => tab.evaluate(keys => keys.map(key => localStorage.getItem(key)), [FAVORITES_KEY, SAVED_PLANS_KEY])
  const upload = (tab: Page, buffer: Buffer) => tab.locator('input[type=file]').setInputFiles({ name: 'trip.json', mimeType: 'application/json', buffer })
  await seed(page, raw[1], raw[0])
  await page.goto(saved)
  const status = page.locator('.saved-tools-status')
  await upload(page, Buffer.from('{"version":2,'))
  await expect(status).toContainText('Could not read')
  expect(await savedBytes(page)).toEqual(raw)
  await page.evaluate(key => {
    const set = Storage.prototype.setItem
    Storage.prototype.setItem = function (k, v) {
      if (k === key) throw new DOMException('Test storage full', 'QuotaExceededError')
      set.call(this, k, v)
    }
  }, SAVED_PLANS_KEY)
  await upload(page, Buffer.from(JSON.stringify({ version: 1, favorites: ids, plans })))
  await expect(status).toContainText('Could not save')
  expect(await savedBytes(page)).toEqual(raw)
  await page.locator('.saved-tools-manage > summary').click()
  const downloading = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export backup' }).click()
  const backup = await readFile(await (await downloading).path())
  expect(JSON.parse(backup.toString())).toMatchObject({ version: 2, favorites, plans: data })
  const device = await browser.newPage()
  try {
    await device.route('https://tiles.openfreemap.org/**', route => route.abort())
    await device.goto(new URL(saved, page.url()).href)
    await upload(device, backup)
    await expect(device.locator('.saved-tools-status')).toContainText('Backup merged')
    await device.reload()
    const restored = await savedBytes(device)
    expect(restored.map(value => JSON.parse(value!))).toEqual([favorites, data])
    await device.locator('.saved-collection-select select').selectOption('old')
    await device.locator('.collection-order summary').click()
    const rows = device.locator('.collection-order li')
    await expect(rows.nth(0)).toContainText('Xiangxi')
    await expect(rows.nth(1)).toContainText('awaiting verification')
    await expect(rows.nth(2)).toContainText('Changzhi')
    await expect(rows.nth(3)).toContainText(order[3])
  } finally { await device.close() }
})

test('a filtered selection limits links, print and map files, never the full backup', async ({ page }) => {
  await seed(page)
  await page.goto(saved + '&q=Eiffel')
  const list = page.locator('.saved-collection-select select')
  await list.selectOption('trip')
  await expect(page.locator('[data-place-id]')).toHaveCount(1)
  await expect(page.locator('[data-place-id="wd-q243"]')).toBeVisible()
  await page.locator('.saved-tools-manage > summary').click()
  const share = page.locator('.share-list')
  const link = share.locator('input[readonly]')
  await share.locator('summary').click()
  await share.getByRole('checkbox').check()
  await share.getByRole('button').click()
  await expect(link).toBeVisible()
  await page.locator('.export-notes input').check()

  const picker = page.locator('dialog.output-dialog')
  await page.getByRole('button', { name: 'Choose places to share or export' }).click()
  await expect(picker.getByRole('checkbox', { name: /Eiffel/ })).toBeChecked()
  await expect(picker.getByRole('checkbox', { name: /West Lake/ })).not.toBeChecked()
  await picker.getByRole('button', { name: 'Select all' }).click()
  await picker.getByRole('button', { name: 'Filtered results (1)' }).click()
  await picker.getByRole('button', { name: 'Use selection' }).click()
  await page.getByRole('textbox', { name: 'Public title' }).fill('Paris')
  await expect(link).toHaveCount(0)
  await expect(share.getByRole('checkbox')).not.toBeChecked()
  await expect(page.locator('.export-notes input')).not.toBeChecked()
  await share.getByRole('checkbox').check()
  await share.getByRole('button').click()
  const url = new URL(await link.inputValue())
  expect(await decodeSharedList(url.hash.slice(6))).toEqual({ name: 'Paris', ids: ['wd-q243'], notes: { 'wd-q243': 'Private · wd-q243' } })

  const download = async (name: string) => {
    const pending = page.waitForEvent('download')
    await page.getByRole('button', { name, exact: true }).click()
    return readFile(await (await pending).path(), 'utf8')
  }
  for (const format of ['geojson', 'kml', 'gpx']) {
    await page.locator('.collection-files select').selectOption(format)
    const body = await download('Export list')
    expect(body).toContain('wd-q243')
    expect(body).not.toMatch(/west-lake|West Lake|Weekend|Private/)
  }
  await page.evaluate(() => { window.print = () => {} })
  await page.getByRole('button', { name: 'Print list' }).click()
  await expect(page.locator('.travel-print section')).toHaveCount(1)
  await expect(page.locator('.travel-print')).toContainText('Eiffel Tower')
  await expect(page.locator('.travel-print')).not.toContainText('Private')
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')))
  expect(JSON.parse(await download('Export backup'))).toMatchObject({ favorites: ids, plans })
  await page.getByRole('button', { name: 'Use whole list' }).click()
  await expect(link).toHaveCount(0)
  await expect(share.getByRole('checkbox')).not.toBeChecked()
  await page.locator('.collection-files select').selectOption('geojson')
  expect(JSON.parse(await download('Export list')).features).toHaveLength(2)
})

test('losing the last selected place never expands sharing to the remaining favorites', async ({ page, context }) => {
  await seed(page)
  await page.goto(saved)
  await page.locator('.saved-tools-manage > summary').click()
  await page.getByRole('button', { name: 'Choose places to share or export' }).click()
  const picker = page.locator('dialog.output-dialog')
  await picker.getByRole('checkbox', { name: /Eiffel/ }).check()
  await picker.getByRole('button', { name: 'Use selection' }).click()
  const share = page.locator('.share-list')
  await share.locator('summary').click()
  await share.getByRole('checkbox').check()
  await share.getByRole('button').click()
  await expect(share.locator('input[readonly]')).toBeVisible()
  const other = await context.newPage()
  await other.goto('/favicon.svg')
  await other.evaluate(key => localStorage.setItem(key, JSON.stringify(['west-lake', 'wd-q998042'])), FAVORITES_KEY)
  await expect(page.locator('.output-selection')).toContainText('Only 0 of 2')
  await expect(share).toHaveCount(0)
  await expect(page.locator('.collection-files')).toHaveCount(0)
  await page.getByRole('button', { name: 'Change selection' }).click()
  await expect(picker.getByRole('button', { name: 'Use selection' })).toBeDisabled()
  await picker.getByRole('button', { name: 'Cancel' }).click()
  await page.getByRole('button', { name: 'Use whole list' }).click()
  await share.locator('summary').click()
  await expect(share.getByRole('checkbox')).not.toBeChecked()
  await expect(share.locator('input[readonly]')).toHaveCount(0)
})

test('long lists can share a few places in list order without exposing the list title', async ({ page }) => {
  const order = ['wd-q243', ...Array.from({ length: 100 }, (_, i) => 'historical-' + i), 'west-lake']
  const record = { ...plans, collections: [{ id: 'trip', name: 'Private title', order }],
    places: Object.fromEntries(order.map(slug => [slug, { note: 'Private note', collectionIds: ['trip'] }])) }
  await seed(page, JSON.stringify(record), JSON.stringify([...order].reverse()))
  await page.goto(saved)
  await page.locator('.saved-collection-select select').selectOption('trip')
  await page.locator('.saved-tools-manage > summary').click()
  const share = page.locator('.share-list')
  await share.locator('summary').click()
  await expect(share.getByRole('button')).toBeDisabled()
  const picker = page.locator('dialog.output-dialog')
  await page.getByRole('button', { name: 'Choose places to share or export' }).click()
  await expect(picker.getByRole('button', { name: 'Use selection' })).toBeDisabled()
  await picker.getByRole('button', { name: 'Select all' }).click()
  await expect(picker.getByRole('status')).toContainText('Selected 102 of 102 · Links allow 100 places')
  await picker.getByRole('button', { name: 'Use selection' }).click()
  await expect(share.getByRole('button')).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Export list', exact: true })).toBeEnabled()
  await expect(page.getByRole('button', { name: 'Print list', exact: true })).toBeEnabled()
  await page.getByRole('button', { name: 'Change selection' }).click()
  await picker.getByRole('button', { name: 'Clear' }).click()
  const search = picker.getByRole('searchbox')
  for (const term of ['杭州西湖', 'historical-95', 'Eiffel']) {
    await search.fill(term)
    await picker.getByRole('checkbox').check()
  }
  await picker.getByRole('button', { name: 'Selected only' }).click()
  await expect(picker.getByRole('checkbox')).toHaveCount(3)
  await picker.getByRole('button', { name: 'Use selection' }).click()
  await share.getByRole('button').click()
  const url = new URL(await share.locator('input[readonly]').inputValue())
  expect(await decodeSharedList(url.hash.slice(6))).toEqual({ name: 'Trip ideas', ids: ['wd-q243', 'historical-95', 'west-lake'] })
  const field = share.locator('input[readonly]')
  await field.click()
  await expect.poll(() => field.evaluate((node: HTMLInputElement) => [node.selectionStart, node.selectionEnd])).toEqual([0, url.href.length])
  await page.getByRole('button', { name: 'Change selection' }).click()
  await picker.getByRole('button', { name: 'Clear' }).click()
  await picker.getByRole('button', { name: 'Cancel' }).click()
  await expect(share.locator('input[readonly]')).toHaveValue(url.href)
  expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key)!), SAVED_PLANS_KEY)).toEqual(record)
})
