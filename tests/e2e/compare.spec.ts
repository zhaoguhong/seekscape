import { expect, test } from '@playwright/test'
import { FAVORITES_KEY } from '../../src/lib/favorites.ts'
import { SAVED_PLANS_KEY } from '../../src/lib/saved-plans.ts'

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

const guilin = '/?view=explore&lang=zh&region=guangxi&city=桂林市'

test('short mobile search keeps comparison reachable without hiding the first result', async ({ page }) => {
	await page.setViewportSize({ width: 320, height: 568 })
	await page.goto('/?view=explore&lang=en&region=zhejiang&city=杭州市&q=西湖')
	const start = page.getByRole('button', { name: 'Compare', exact: true })
	const leading = page.locator('[data-place-id="west-lake"]')
	const handle = page.locator('.sheet-resize')
	await expect(handle).toBeVisible()
	expect(
		await handle.evaluate((button) => {
			const thumb = button.querySelector('span')!.getBoundingClientRect()
			const arrow = button.querySelector('svg')!.getBoundingClientRect()
			return arrow.left - thumb.right
		}),
	).toBeGreaterThan(4)
	for (const [width, height] of [
		[320, 568],
		[568, 320],
		[390, 844],
	]) {
		await page.setViewportSize({ width, height })
		await expect(start).toHaveCount(1)
		await expect(start).toBeInViewport()
		await expect(leading).toBeInViewport()
		await start.click()
		await leading.click()
		await expect(page.locator('.compare-picked button')).toHaveCount(1)
		await page.locator('.compare-actions .text-button').click()
		await expect(start).toBeFocused()
		await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
	}
})

test('compare across cities, inspect the map and save the exact selection in click order', async ({ page }) => {
	await page.goto(guilin)
	const li = page.locator('[data-place-id="li-river"]')
	await expect(li).toContainText('喀斯特峰林')
	await page.locator('.compare-start').click()
	await expect(page.locator('.compare-actions .text-button')).toBeFocused()
	await li.click()
	const compare = page.locator('.compare-actions .primary-button')
	await expect(compare).toBeDisabled()
	const filters = page.locator('button[aria-controls="place-filters"]:visible, .desktop-filters-toggle:visible')
	if ((await filters.getAttribute('aria-expanded')) !== 'true') await filters.click()
	await page.locator('.filter-row .region-select select').selectOption('zhejiang')
	await page.locator('.city-filter-row select').selectOption('杭州市')
	const results = page.locator('button[aria-controls="place-results"]')
	if ((await results.isVisible()) && (await results.getAttribute('aria-expanded')) !== 'true') await results.click()
	await page.locator('[data-place-id="west-lake"]').click()
	await expect(page.locator('.compare-picked button')).toHaveCount(2)
	await expect(page.locator('[data-map-status=ready]')).toBeVisible()
	await compare.click()
	const dialog = page.locator('dialog.place-comparison')
	await expect(dialog.locator('.comparison-distances div')).toHaveCount(1)
	await expect(dialog.locator('[data-compare-place=li-river]')).toContainText('喀斯特峰林')
	await expect(dialog.locator('[data-compare-place=li-river] .comparison-grade')).toContainText(/5A.*\d{4}-\d{2}/)
	await dialog.locator('footer .text-button').click()
	await expect(page.locator('.map-context-count')).toHaveText('2 个地点')
	await expect(page.locator('.map-pair-close')).toBeFocused()
	await page.locator('.map-pair-close').click()
	await expect(compare).toBeVisible()
	await expect.poll(() => page.evaluate((key) => localStorage.getItem(key), FAVORITES_KEY)).toBeNull()
	await compare.click()
	await dialog.locator('footer .primary-button').click()
	await page.locator('.selection-dialog .primary-button').click()
	await expect(page.locator('.saved-collection-select option:checked')).toContainText('挑选的地点')
	expect(
		await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!).collections[0].order, SAVED_PLANS_KEY),
	).toEqual(['li-river', 'west-lake'])
	await expect(page.locator('.compare-controls')).toHaveCount(0)
})

test('four is the limit, removes a single entry and keeps English selection accessible after dialog dismissal', async ({
	page,
}) => {
	await page.goto(guilin)
	await page.locator('.compare-start').click()
	const cards = page.locator('[data-place-id]')
	for (let i = 0; i < 4; i++) await cards.nth(i).click()
	await expect(cards.nth(4)).toBeDisabled()
	await expect(cards.first()).toHaveAttribute('aria-pressed', 'true')
	await page.locator('.language-button:visible').click()
	await page.locator('.compare-actions .primary-button').click()
	const dialog = page.getByRole('dialog', { name: 'Compare places' })
	await expect(dialog.locator('.comparison-distances div')).toHaveCount(6)
	expect(await dialog.locator('.comparison-body').evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
	await page.keyboard.press('Escape')
	await expect(dialog).not.toBeVisible()
	await expect(page.locator('.compare-picked button')).toHaveCount(4)
	await page.locator('.compare-picked button').first().click()
	await expect(page.locator('.compare-picked button').first()).toBeFocused()
	await expect(cards.first()).toHaveAttribute('aria-pressed', 'false')
	await expect(cards.nth(4)).toBeEnabled()
	await page.locator('.compare-actions .text-button').click()
	await expect(page.locator('.compare-start')).toBeFocused()
	expect(await page.evaluate((key) => localStorage.getItem(key), FAVORITES_KEY)).toBeNull()
})

test('changing a comparison next to the map leaves the old preview and restores its camera', async ({ page }) => {
	await page.goto(guilin)
	const cards = page.locator('[data-place-id]')
	await expect(page.locator('[data-map-status=ready]')).toBeVisible()
	await page.locator('.compare-start').click()
	await cards.nth(0).click()
	await cards.nth(1).click()
	const canvas = page.locator('.map-canvas')
	await expect(canvas).toHaveAttribute('data-map-center', /\d/)
	const center = await canvas.getAttribute('data-map-center')
	await page.locator('.compare-actions .primary-button').click()
	await page.locator('.place-comparison footer .text-button').click()
	const close = page.locator('.map-pair-close')
	await expect(close).toBeInViewport()
	const results = page.locator('button[aria-controls="place-results"]')
	if ((await results.isVisible()) && (await results.getAttribute('aria-expanded')) !== 'true') await results.click()
	await page.locator('.compare-picked button').first().click()
	await expect(page.locator('.compare-picked button')).toHaveCount(1)
	await expect(close).toHaveCount(0)
	await expect(canvas).toHaveAttribute('data-map-center', center!)
})

test('pick a place from its details or compare a themed selection without altering it', async ({ page }) => {
	const requests: string[] = []
	page.on('request', (request) => {
		const path = new URL(request.url()).pathname
		if (/\/data\/(catalog-seed|osm-index|additional-places)\.json/.test(path)) requests.push(path)
	})
	await page.goto('/?place=west-lake&lang=zh')
	if (page.viewportSize()!.width < 768) await page.locator('.mobile-place-preview .primary-button').click()
	await page.locator('.compare-detail').click()
	await expect(page.locator('.compare-picked')).toContainText('西湖')
	await expect(page.locator('.active-filters')).toContainText('杭州市')
	await expect(page.locator('.outing-options')).toBeVisible()
	expect(requests).toEqual([])
	await page.goto('/?theme=suzhou-gardens&lang=zh')
	await page.locator('.planner-open').click()
	await page.locator('.planner-choices button').first().click()
	await page.locator('.planner-compare').click()
	await expect(page.locator('[data-compare-place]')).toHaveCount(3)
	await expect(page.locator('.comparison-grid')).toContainText('湖石堆叠')
	await page.keyboard.press('Escape')
	await expect(page.locator('.planner-members input:checked')).toHaveCount(3)
})
