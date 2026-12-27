import { expect, test, type Page } from '@playwright/test'
import { FAVORITES_KEY } from '../../src/lib/favorites.ts'
import { SAVED_PLANS_KEY } from '../../src/lib/saved-plans.ts'

const memberships = /\/data\/theme-memberships\.json(?:\.gz)?(?:\?|$)/

async function openSaved(page: Page, visited: string[]) {
	await page.route('https://tiles.openfreemap.org/**', (route) =>
		route.fulfill({
			json: {
				version: 8,
				sources: {},
				layers: [{ id: 'background', type: 'background' }],
			},
		}),
	)
	await page.addInitScript(
		({ visited, plans, saved }) => {
			localStorage.setItem(plans, JSON.stringify({ version: 1, visited, collections: [], places: {} }))
			localStorage.setItem(saved, JSON.stringify(['mount-hua']))
		},
		{ visited, plans: SAVED_PLANS_KEY, saved: FAVORITES_KEY },
	)
	await page.goto('/?view=saved&lang=zh')
	await expect(page.locator('.app-shell')).toHaveAttribute('data-catalog-state', 'ready')
	return page.locator('.footprints > summary')
}

test('only visits count and the first unmarked theme member opens in the selected language', async ({ page }) => {
	const requests: string[] = []
	page.on('request', (request) => {
		if (memberships.test(request.url())) requests.push(request.url())
	})
	const summary = await openSaved(page, ['mount-tai', 'osm-r2308774'])
	expect(requests).toHaveLength(0)
	await summary.click()
	const mountains = page.locator('[data-visited-theme="five-peaks"]')
	await expect(mountains).toContainText('去过 1/5')
	await expect(page.locator('[data-visited-theme]')).toHaveCount(1)
	await summary.click()
	await summary.click()
	await page.locator('.language-button:visible').click()
	await expect(mountains).toContainText('Visited 1/5')
	expect(requests).toHaveLength(1)
	await mountains.click()
	await expect(page.locator('[data-member="mount-hua"] .atlas-member-body')).toBeVisible()
	expect(Object.fromEntries(new URL(page.url()).searchParams)).toMatchObject({
		lang: 'en',
		theme: 'five-peaks',
		member: 'mount-hua',
	})
})

test('completed themes open without selecting a member and extra themes can be expanded', async ({ page }) => {
	const summary = await openSaved(page, [
		'mount-tai',
		'mount-hua',
		'mount-heng-hunan',
		'osm-n4023416424',
		'geonames-1793993',
		'wd-q243',
	])
	await summary.click()
	const links = page.locator('[data-visited-theme]')
	await expect(links).toHaveCount(2)
	await page.locator('.footprint-themes-heading button').click()
	await expect(links).toHaveCount(3)
	const completed = page.locator('[data-visited-theme="five-peaks"]')
	await expect(completed).toContainText('去过 5/5')
	await completed.click()
	await expect(page.locator('[data-member]')).toHaveCount(5)
	expect(new URL(page.url()).searchParams.has('member')).toBe(false)
})

test('an invalid theme file leaves region visits intact and supports retry', async ({ page }) => {
	await page.route(memberships, (route) => route.fulfill({ json: [{ id: 'broken' }] }))
	const summary = await openSaved(page, ['west-lake'])
	await summary.click()
	await expect(page.locator('.footprint-retry')).toBeVisible()
	await expect(page.locator('.footprint-grid button')).toHaveCount(35)
	await page.getByRole('button', { name: /浙江.*去过 1/ }).click()
	await expect(page.locator('.footprints li a')).toContainText('西湖')
	await page.unroute(memberships)
	await page.locator('.footprint-retry').click()
	await expect(page.locator('[data-visited-theme="jiangnan-lakes"]')).toContainText('去过 1/3')
	await expect(page.locator('.footprints li a')).toContainText('西湖')
})

test('saved places alone never request theme progress', async ({ page }) => {
	const requests: string[] = []
	page.on('request', (request) => {
		if (memberships.test(request.url())) requests.push(request.url())
	})
	const summary = await openSaved(page, [])
	await summary.click()
	await page.getByRole('button', { name: /浙江.*去过 0/ }).click()
	await expect(page.locator('.footprint-themes')).toHaveCount(0)
	expect(requests).toHaveLength(0)
})
