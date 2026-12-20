import { expect, test, type Page } from '@playwright/test'
import { FAVORITES_KEY } from '../../src/lib/favorites.ts'
import { SAVED_PLANS_KEY, type SavedPlans } from '../../src/lib/saved-plans.ts'

const ids = ['west-lake', 'wd-q243', 'funiu-mountains', 'taihang-mountains', 'not-yet-indexed']
const plan: SavedPlans = {
  version: 1, visited: ['wd-q243'],
  collections: [{ id: 'one', name: 'Weekend', order: ['wd-q243', 'west-lake'] }, { id: 'two', name: 'Later' }],
  places: {
    'west-lake': { note: 'Keep this private', collectionIds: ['one', 'two'] },
    'wd-q243': { note: 'Tower note', collectionIds: ['one'] },
  },
}
const read = (page: Page) => page.evaluate(key => JSON.parse(localStorage.getItem(key)!) as SavedPlans, SAVED_PLANS_KEY)
async function start(page: Page) {
  await page.goto('/?view=saved&lang=en')
  await page.evaluate(({ ids, plan, f, p }) => {
    localStorage.setItem(f, JSON.stringify(ids))
    localStorage.setItem(p, JSON.stringify(plan))
  }, { ids, plan, f: FAVORITES_KEY, p: SAVED_PLANS_KEY })
  await page.reload()
  await page.locator('.saved-collection-select select').selectOption('one')
  await expect(page.locator('.app-shell')).toHaveAttribute('data-catalog-state', 'ready')
}
test.beforeEach(async ({ page }) => {
  await page.route('https://tiles.openfreemap.org/**', route => route.abort())
})

test('create a list from the destination without losing the note or accepting a duplicate', async ({ page }) => {
  await page.goto('/?place=west-lake&lang=zh')
  if (page.viewportSize()!.width < 600) await page.locator('.mobile-place-preview .primary-button').click()
  await page.locator('.area-detail .detail-actions .primary-button').click()
  const editor = page.locator('.saved-place-editor')
  await editor.locator('textarea').fill('测试备注')
  const input = editor.locator('.saved-collection-form input')
  await input.fill(' 周末 ABC ')
  await input.press('Enter')
  await expect(editor.getByRole('checkbox', { name: '周末 ABC' })).toBeChecked()
  await input.fill('周末 Ａｂｃ')
  await editor.getByRole('button', { name: '新建并加入' }).click()
  await expect(editor.getByRole('alert')).toContainText('已有同名清单')
  const record = await read(page)
  expect(record.collections).toHaveLength(1)
  expect(record.places['west-lake']).toEqual({ note: '测试备注', collectionIds: [record.collections[0].id] })
  await page.reload()
  await expect(editor.getByRole('checkbox', { name: '周末 ABC' })).toBeChecked()
  await expect(editor.locator('textarea')).toHaveValue('测试备注')
})

test('batch changes keep click order across filters and cancel leaves no changes', async ({ page }) => {
  await start(page)
  const edit = page.locator('.edit-members')
  const modal = page.getByRole('dialog', { name: 'Weekend' })
  await edit.click()
  await modal.getByRole('checkbox', { name: /West Lake/ }).uncheck()
  await page.keyboard.press('Escape')
  await expect(modal).not.toBeVisible()
  expect(await read(page)).toEqual(plan)
  await edit.click()
  const search = modal.getByRole('searchbox')
  await search.fill('hangzhouxihu')
  await modal.getByRole('checkbox', { name: /West Lake/ }).uncheck()
  await search.fill('八泉峡')
  await modal.getByRole('checkbox').check()
  await search.fill('伏牛山老界岭')
  await modal.getByRole('checkbox', { name: /awaiting verification/ }).check()
  await search.fill('not-yet-indexed')
  await modal.getByRole('checkbox').check()
  await expect(modal).toContainText('Selected 4 · Adding 3 · Removing 1')
  await modal.getByRole('button', { name: 'Save changes' }).click()
  const record = await read(page)
  expect(record.collections[0].order).toEqual(['wd-q243', 'taihang-mountains', 'funiu-mountains', 'not-yet-indexed'])
  expect(record.visited).toEqual(plan.visited)
  expect(record.places['west-lake']).toEqual({ note: 'Keep this private', collectionIds: ['two'] })
  expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key)!), FAVORITES_KEY)).toEqual(ids)
  await page.reload()
  await page.locator('.collection-order summary').click()
  await expect(page.locator('.collection-order li')).toHaveCount(4)
  await expect(page.locator('.collection-order li').last()).toHaveText(/not-yet-indexed/)
})

test('an interrupted list write can be retried without altering the last persisted version', async ({ page }) => {
  await start(page)
  await page.evaluate(key => {
    const set = Storage.prototype.setItem
    Storage.prototype.setItem = function (k, v) {
      if (k === key) {
        Storage.prototype.setItem = set
        throw new DOMException('Test quota', 'QuotaExceededError')
      }
      set.call(this, k, v)
    }
  }, SAVED_PLANS_KEY)
  await page.locator('.edit-members').click()
  await page.locator('.member-dialog').getByRole('checkbox', { name: /West Lake/ }).uncheck()
  await page.getByRole('button', { name: 'Save changes' }).click()
  const retry = page.getByRole('button', { name: 'Retry save' })
  await expect(retry).toBeVisible()
  expect(await read(page)).toEqual(plan)
  await retry.click()
  await expect(retry).toHaveCount(0)
  expect((await read(page)).places['west-lake']).toEqual({ note: 'Keep this private', collectionIds: ['two'] })
})

test('backup note review supports cancel, cross-tab changes, selective merging and safe retry', async ({ page }) => {
  await start(page)
  const backup = { version: 1, favorites: ['west-lake', 'wd-q243', 'new-id'], plans: {
    version: 1, collections: [], places: {
      'west-lake': { note: 'Backup paragraph', collectionIds: [] },
      'wd-q243': { note: 'A different tower', collectionIds: [] },
    },
  } }
  const upload = () => page.locator('input[type=file]').setInputFiles({
    name: 'sample.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)),
  })
  const modal = page.locator('.backup-conflicts')
  const keep = modal.getByRole('checkbox', { name: /West Lake/ })
  const merge = modal.getByRole('button', { name: 'Merge backup' })
  await upload()
  await expect(modal).toBeVisible()
  await expect(modal.getByText('Backup paragraph', { exact: true })).toBeHidden()
  await modal.locator('summary').filter({ hasText: 'West Lake' }).click()
  await expect(modal).toContainText('Keep this private')
  await expect(modal.getByText('Backup paragraph', { exact: true })).toBeVisible()
  await keep.check()
  await modal.getByRole('button', { name: 'Cancel' }).click()
  expect(await read(page)).toEqual(plan)
  expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key)!), FAVORITES_KEY)).toEqual(ids)
  await upload()
  await expect(keep).not.toBeChecked()
  await keep.check()
  const other = await page.context().newPage()
  await other.route('https://tiles.openfreemap.org/**', route => route.abort())
  await other.goto(new URL('/?view=saved', page.url()).href)
  await other.evaluate(key => {
    const local = JSON.parse(localStorage.getItem(key)!)
    local.places['west-lake'].note = 'Changed elsewhere'
    localStorage.setItem(key, JSON.stringify(local))
  }, SAVED_PLANS_KEY)
  await other.close()
  await modal.getByRole('button', { name: 'Review again' }).click()
  await expect(keep).not.toBeChecked()
  await expect(modal).toContainText('Changed elsewhere')
  await keep.check()
  await page.evaluate(key => {
    const set = Storage.prototype.setItem
    Storage.prototype.setItem = function (k, v) {
      if (k === key) {
        Storage.prototype.setItem = set
        throw new DOMException('Test quota', 'QuotaExceededError')
      }
      set.call(this, k, v)
    }
  }, SAVED_PLANS_KEY)
  await merge.click()
  await expect(modal.getByRole('alert')).toContainText('Could not save')
  expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key)!), FAVORITES_KEY)).toEqual(ids)
  await merge.click()
  await expect(modal).toHaveCount(0)
  const saved = await read(page)
  expect(saved.places['west-lake'].note).toBe('Changed elsewhere\n\nBackup paragraph')
  expect(saved.places['wd-q243'].note).toBe('Tower note')
  expect(saved.visited).toEqual(plan.visited)
  expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key)!), FAVORITES_KEY)).toEqual([...ids, 'new-id'])
  await upload()
  await expect(modal.locator('summary')).toHaveCount(1)
  await merge.click()
  await expect(modal).toHaveCount(0)
  expect(await read(page)).toEqual(saved)
})
