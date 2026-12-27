import { expect, test, type Page } from '@playwright/test'
import { FAVORITES_KEY } from '../../src/lib/favorites.ts'
import { SAVED_PLANS_KEY } from '../../src/lib/saved-plans.ts'
import { decodeSharedList } from '../../src/lib/shared-list.ts'

const nearby = ['osm-w468359738', 'osm-w44679451', 'osm-w492151336']
async function record(page: Page) {
	return page.evaluate(
		([f, p]) => ({
			favorites: JSON.parse(localStorage.getItem(f) ?? '[]'),
			plans: JSON.parse(localStorage.getItem(p) ?? 'null'),
		}),
		[FAVORITES_KEY, SAVED_PLANS_KEY],
	)
}

test.beforeEach(async ({ page }) => {
	await page.route('https://tiles.openfreemap.org/**', (route) =>
		route.request().url().endsWith('/styles/liberty')
			? route.fulfill({
					json: {
						version: 8,
						sources: {},
						layers: [{ id: 'background', type: 'background' }],
						glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
					},
				})
			: route.fulfill({ body: Buffer.alloc(0) }),
	)
})

test('pick three gardens, share the public subset and open the new list in its own map view', async ({ page }) => {
	await page.goto('/?lang=zh')
	await page.locator('.question-toggle').click()
	await page.locator('[data-question="suzhou-gardens"]').click()
	const toolbar = page.locator('.planner-toolbar')
	await expect(toolbar).toContainText('21.4 公里')
	await page.getByRole('button', { name: /相邻三园/ }).click()
	await expect(toolbar).toContainText('1.3 公里')
	await expect(page.locator('.planner-members input:checked')).toHaveCount(3)
	await expect(page.locator('.map-context-count')).toContainText('3 个地点')
	await page.locator('.planner-actions .primary-button').click()
	const dialog = page.locator('.selection-dialog')
	await dialog.getByLabel('清单名称').fill('私人周末')
	await dialog.getByRole('button', { name: '复制分享链接' }).click()
	await expect(dialog.locator('.share-link-field')).toBeVisible()
	const shared = new URL(await dialog.locator('.share-link-field').inputValue())
	expect(shared.search).toBe('?view=saved&lang=zh')
	expect(await decodeSharedList(shared.hash.slice(6))).toEqual({ name: '苏州古典园林九处遗产地', ids: nearby })
	expect(await record(page)).toEqual({ favorites: [], plans: null })
	await dialog.getByRole('button', { name: '保存并查看清单' }).click()
	await expect(page.locator('.saved-collection-select option:checked')).toHaveText('私人周末 (3)')
	await expect(page.locator('[data-place-id]')).toHaveCount(3)
	await expect
		.poll(async () => Number(await page.locator('.map-canvas').getAttribute('data-map-zoom')))
		.toBeGreaterThan(10)
	const { favorites, plans } = await record(page)
	expect(favorites).toEqual(nearby)
	expect(plans.collections[0].order).toEqual(nearby)
	expect(new URL(page.url()).search).toBe('?view=saved&lang=zh')
	await page.goBack()
	await expect(toolbar).toContainText('1.3 公里')
	await page.getByRole('button', { name: '返回主题' }).click()
	await expect(page.locator('.planner-open')).toBeFocused()
})

test('adding to a mounted list keeps order, visits and private notes, and blocked writes roll back', async ({
	page,
}) => {
	const favorites = ['west-lake', nearby[1]]
	const plans = {
		version: 1,
		collections: [{ id: 'old', name: 'Old trip', order: favorites }],
		visited: ['west-lake'],
		places: Object.fromEntries(favorites.map((id) => [id, { note: 'Private', collectionIds: ['old'] }])),
	}
	await page.addInitScript(
		({ favorites, plans, f, p }) => {
			localStorage.setItem(f, JSON.stringify(favorites))
			localStorage.setItem(p, JSON.stringify(plans))
		},
		{ favorites, plans, f: FAVORITES_KEY, p: SAVED_PLANS_KEY },
	)
	await page.goto('/?view=saved&lang=zh')
	await expect(page.locator('.saved-collection-select')).toBeVisible()
	await page.locator('.nav-button').filter({ hasText: '主题地图' }).click()
	await page.locator('[data-theme="suzhou-gardens"]').click()
	await page.locator('.planner-open').click()
	await page.getByRole('button', { name: /相邻三园/ }).click()
	await page.locator('.planner-actions .primary-button').click()
	const dialog = page.locator('.selection-dialog')
	await dialog.locator('select').selectOption('old')
	await page.evaluate((key) => {
		const write = Storage.prototype.setItem
		Storage.prototype.setItem = function (k, value) {
			if (key === k) {
				Storage.prototype.setItem = write
				throw new DOMException('Full', 'QuotaExceededError')
			}
			write.call(this, k, value)
		}
	}, SAVED_PLANS_KEY)
	await dialog.locator('.primary-button').click()
	await expect(dialog.getByRole('alert')).toContainText('未能保存')
	expect(await record(page)).toEqual({ favorites, plans })
	await dialog.locator('.primary-button').click()
	await expect(page.locator('.saved-collection-select option:checked')).toHaveText('Old trip (4)')
	const saved = await record(page)
	expect(saved.plans.collections[0].order).toEqual([...favorites, nearby[0], nearby[2]])
	expect(saved.plans.visited).toEqual(plans.visited)
	expect(saved.plans.places[nearby[1]].note).toEqual('Private')
})

test('picking works in English without preset choices or member notes and cancellation writes nothing', async ({
	page,
}) => {
	await page.route('**/theme-notes/five-peaks.json*', (route) => route.fulfill({ status: 503 }))
	await page.goto('/?theme=five-peaks&lang=en')
	await page.getByRole('button', { name: 'Pick places' }).click()
	await expect(page.locator('.planner-choices')).toHaveCount(0)
	await page.getByRole('button', { name: 'Clear', exact: true }).click()
	const add = page.getByRole('button', { name: 'Add to list' })
	await expect(add).toBeDisabled()
	await page.locator('[data-choice="mount-tai"] input').check()
	await add.click()
	await page.keyboard.press('Escape')
	await expect(page.locator('.selection-dialog')).toHaveCount(0)
	await expect(page.locator('.planner-members input:checked')).toHaveCount(1)
	expect(await record(page)).toEqual({ favorites: [], plans: null })
})
