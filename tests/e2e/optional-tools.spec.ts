import { expect, test } from '@playwright/test'
import { FAVORITES_KEY } from '../../src/lib/favorites.ts'
import { SAVED_PLANS_KEY } from '../../src/lib/saved-plans.ts'

test.beforeEach(async ({ page }) => {
	await page.route('https://tiles.openfreemap.org/**', (route) => route.abort())
})

test('a failed comparison or save download leaves the current selection editable', async ({ page }) => {
	await page.route(/\/(?:ComparePlaces|SaveSelection)(?:-[\w-]+\.js|\.tsx)(?:\?.*)?$/, (route) => route.abort())
	await page.goto('/?theme=suzhou-gardens&lang=zh')
	await page.locator('.planner-open').click()
	await page.locator('.planner-choices button').first().click()
	const picked = page.locator('.planner-members input:checked')
	await expect(picked).toHaveCount(3)
	for (const button of ['.planner-compare', '.planner-actions .primary-button']) {
		await page.locator(button).click()
		const error = page.locator('.tool-unavailable')
		await expect(error).toContainText('暂时无法加载')
		await error.getByRole('button').click()
		await expect(error).toHaveCount(0)
		await expect(picked).toHaveCount(3)
	}
	await picked.first().uncheck()
	await expect(picked).toHaveCount(2)
	for (const key of [FAVORITES_KEY, SAVED_PLANS_KEY]) {
		expect(await page.evaluate((k) => localStorage.getItem(k), key)).toBeNull()
	}
})

test('missing suggestions, trip ideas and further reading do not block themes or details', async ({ page }) => {
	await page.route(/\/(?:HomePlaceSearch|ThemePlanner|RelatedReading)(?:-[\w-]+\.js|\.tsx)(?:\?.*)?$/, (route) =>
		route.abort(),
	)
	await page.goto('/?lang=en')
	const input = page.locator('.atlas-search input')
	await input.fill('West Lake')
	await expect(page.locator('.home-places')).toContainText('Place suggestions could not load.')
	await expect(page.locator('.home-places a')).toHaveAttribute('href', /q=West\+Lake/)
	await input.fill('西湖十景')
	await input.press('Enter')
	await expect(page.locator('[data-member]')).toHaveCount(10)
	await page.locator('.planner-open').click()
	await page.locator('.tool-unavailable button').click()
	await expect(page.locator('.planner-open')).toBeFocused()
	await page.locator('.atlas-row').first().click()
	await expect(page.locator('.atlas-member-body p')).toBeVisible()
	await page.locator('.atlas-member-actions a').last().click()
	await expect(page.locator('.area-detail h2')).toBeVisible()
	await expect(page.locator('.app-recovery')).toHaveCount(0)
})
