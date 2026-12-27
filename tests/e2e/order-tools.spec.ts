import { expect, test, type Page } from '@playwright/test'
import { FAVORITES_KEY } from '../../src/lib/favorites.ts'
import { SAVED_PLANS_KEY } from '../../src/lib/saved-plans.ts'

const members = ['west-lake', 'mount-tai', 'mount-heng-hunan', 'mount-hua']

async function openOrder(page: Page, ids: string[], language = 'en') {
	await page.route('https://tiles.openfreemap.org/**', (route) =>
		route.request().url() === 'https://tiles.openfreemap.org/styles/liberty'
			? route.fulfill({
					json: {
						version: 8,
						glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
						sources: {},
						layers: [{ id: 'background', type: 'background' }],
					},
				})
			: route.fulfill({ body: Buffer.alloc(0) }),
	)
	await page.addInitScript(
		({ ids, favorites, plans }) => {
			localStorage.setItem(favorites, JSON.stringify(ids))
			localStorage.setItem(
				plans,
				JSON.stringify({
					version: 1,
					collections: [{ id: 'trip', name: 'Weekend', order: ids }],
					places: Object.fromEntries(ids.map((id) => [id, { collectionIds: ['trip'], note: 'Private note' }])),
				}),
			)
		},
		{ ids, favorites: FAVORITES_KEY, plans: SAVED_PLANS_KEY },
	)
	await page.goto('/?view=saved&lang=' + language)
	await expect(page.locator('.app-shell')).toHaveAttribute('data-catalog-state', 'ready')
	await page.locator('.saved-collection-select select').selectOption('trip')
	const panel = page.locator('.collection-order')
	await panel.locator('summary').click()
	return panel
}

const savedOrder = (page: Page) =>
	page.evaluate((key) => JSON.parse(localStorage.getItem(key)!).collections[0].order, SAVED_PLANS_KEY)

test('preview a move, undo and redo multiple steps, then replace the redo branch', async ({ page }) => {
	const panel = await openOrder(page, members)
	const edit = panel.getByRole('button', { name: 'Move by number' })
	const undo = panel.getByRole('button', { name: 'Undo' })
	const redo = panel.getByRole('button', { name: 'Redo' })
	await edit.click()
	const to = panel.getByLabel('To', { exact: true })
	await to.fill('3')
	const distances = panel.locator('.order-comparison dd')
	await expect(distances).toHaveText([/km$/, /km$/])
	const [before, after] = await distances.allTextContents()
	expect(before).not.toBe(after)
	expect(await savedOrder(page)).toEqual(members)
	await to.press('Enter')
	const first = [members[1], members[2], members[0], members[3]]
	await expect.poll(() => savedOrder(page)).toEqual(first)
	await panel.locator('li').first().getByRole('button').last().click()
	const second = [members[2], members[1], members[0], members[3]]
	await expect.poll(() => savedOrder(page)).toEqual(second)
	await expect(redo).toBeDisabled()
	await page.keyboard.press('Control+z')
	await expect.poll(() => savedOrder(page)).toEqual(first)
	await undo.click()
	await expect.poll(() => savedOrder(page)).toEqual(members)
	await expect(edit).toBeFocused()
	await page.keyboard.press('Control+Shift+z')
	await expect.poll(() => savedOrder(page)).toEqual(first)
	await redo.click()
	await expect.poll(() => savedOrder(page)).toEqual(second)
	await undo.click()
	await panel.locator('li').last().getByRole('button').first().click()
	await expect(redo).toBeDisabled()
	await expect.poll(() => savedOrder(page)).toEqual([members[1], members[2], members[3], members[0]])
	await expect(panel).not.toContainText('Private note')
	expect(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
})

test('moving a missing stop changes the number of known segments without bridging gaps', async ({ page }) => {
	const ids = [members[0], 'not-yet-indexed', members[1], members[2]]
	const panel = await openOrder(page, ids, 'zh')
	await panel.getByRole('button', { name: '按序号移动' }).click()
	await panel.getByLabel('原序号').fill('2')
	await panel.getByLabel('新序号').fill('4')
	const preview = panel.locator('.order-comparison')
	await expect(preview).toContainText('已知 1/3 段')
	await expect(preview).toContainText('已知 2/3 段')
	await expect(preview).toContainText('无法比较')
	await expect(panel.locator('.collection-gap')).toHaveCount(0)
	await panel.getByLabel('新序号').press('Escape')
	expect(await savedOrder(page)).toEqual(ids)
})

test('view the farthest adjacent pair on the map without changing the saved order', async ({ page }) => {
	const panel = await openOrder(page, members, 'zh')
	await expect(page.locator('[data-map-status="ready"]')).toBeVisible()
	await expect(panel.locator('.collection-gap')).toContainText('第 2 处与第 3 处')
	const count = page.locator('.map-context-count')
	await expect(count).toHaveText('4 个地点')
	const canvas = page.locator('.map-canvas')
	await expect(canvas).toHaveAttribute('data-map-center', /\d/)
	const center = await canvas.getAttribute('data-map-center')
	await panel.getByRole('button', { name: '在地图上看这两处' }).click()
	await expect(count).toHaveText('2 个地点')
	await expect(page.locator('.map-context')).toContainText(/直线约 [\d,.]+ 公里/)
	await expect(canvas).not.toHaveAttribute('data-map-center', center!)
	const close = page.locator('.map-pair-close')
	await expect(close).toBeInViewport()
	await close.click()
	await expect(count).toHaveText('4 个地点')
	await expect(close).toHaveCount(0)
	expect(await savedOrder(page)).toEqual(members)
})
