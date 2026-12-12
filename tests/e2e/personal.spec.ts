import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { FAVORITES_KEY } from '../../src/lib/favorites.ts'
import { SAVED_PLANS_KEY } from '../../src/lib/saved-plans.ts'
import { encodeSharedList } from '../../src/lib/shared-list.ts'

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

test('v2 imports restore visits, GPX and KML omit pending points, print keeps the place', async ({ page }) => {
  const order = ['west-lake', 'wuling-mountains', 'wd-q243']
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
  await page.evaluate(() => { window.print = () => {} })
  await page.getByRole('button', { name: 'Print list' }).click()
  await page.emulateMedia({ media: 'print' })
  await expect(page.locator('.travel-print section')).toHaveCount(4)
  await expect(page.locator('.travel-print section').nth(1)).toContainText('Map location awaiting verification.')
  await expect(page.locator('.travel-print section').first()).toContainText('Private · west-lake')
})
