import { expect, test, type Page } from '@playwright/test'

async function openCity(page: Page, region: string, city: string) {
	await page.route('https://tiles.openfreemap.org/**', (route) =>
		route.fulfill({
			json: {
				version: 8,
				sources: {},
				layers: [{ id: 'background', type: 'background' }],
			},
		}),
	)
	await page.goto('/?' + new URLSearchParams({ view: 'explore', region, city, lang: 'zh' }))
	await expect(page.locator('.app-shell')).toHaveAttribute('data-catalog-state', 'ready')
	const tab = page.locator('button[aria-controls="place-results"]')
	if ((await tab.isVisible()) && (await tab.getAttribute('aria-expanded')) !== 'true') await tab.click()
	await expect(page.locator('.outing-options')).toBeVisible()
	return page.locator('#place-results [data-place-id]')
}

test('switching language keeps the same Guilin highlights in the same order', async ({ page }) => {
	const cards = await openCity(page, 'guangxi', '桂林市')
	await expect(cards).toHaveCount(8)
	const readIds = () => cards.evaluateAll((buttons) => buttons.map((button) => button.getAttribute('data-place-id')))
	const selected = await readIds()
	expect(selected).toContain('li-river')
	expect(selected).toContain('elephant-trunk-hill')
	await page.locator('.language-button:visible').click()
	await expect(page.locator('.app-shell')).toHaveAttribute('data-language', 'en')
	await expect(page.locator('[data-place-id="li-river"]')).toContainText('Li River')
	expect(await readIds()).toEqual(selected)
})

test('Suizhou keeps reservoirs available in the full city list without filling its highlights', async ({ page }) => {
	const cards = await openCity(page, 'hubei', '随州市')
	await expect(cards.filter({ hasText: '随州博物馆' })).toHaveCount(1)
	await expect(cards.filter({ hasText: '随州文化公园' })).toHaveCount(1)
	await expect(cards.filter({ hasText: '水库' })).toHaveCount(0)
	await page
		.locator('.outing-options')
		.getByRole('button', { name: /全部旅行地点/ })
		.click()
	await expect(page.locator('[data-place-id="osm-r2201185"]')).toContainText('吴山水库')
})
