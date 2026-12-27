import { test, expect, type Page } from '@playwright/test'

type SimulatedLocation = typeof window & { locationCalls: number; finishRequest: (approved: boolean) => void }
const calls = (page: Page) => page.evaluate(() => (window as SimulatedLocation).locationCalls)
const finish = (page: Page, approved: boolean) =>
	page.evaluate((value) => (window as SimulatedLocation).finishRequest(value), approved)

test.beforeEach(async ({ page }) => {
	await page.route('https://tiles.openfreemap.org/**', (route) =>
		route.request().url().endsWith('/styles/liberty')
			? route.fulfill({ json: { version: 8, sources: {}, layers: [{ id: 'background', type: 'background' }] } })
			: route.fulfill({ body: Buffer.alloc(0) }),
	)
	await page.addInitScript(() => {
		const device = window as SimulatedLocation
		device.locationCalls = 0
		Object.defineProperty(navigator, 'geolocation', {
			value: {
				getCurrentPosition(success: PositionCallback, fail: PositionErrorCallback) {
					device.locationCalls++
					device.finishRequest = (approved) => {
						if (approved)
							success({ coords: { longitude: 120.1442, latitude: 30.2468, accuracy: 45 } } as GeolocationPosition)
						else fail({ code: 1 } as GeolocationPositionError)
					}
				},
			},
		})
	})
})

test('an empty search offers working examples using the keyboard or touch without moving themes down', async ({
	page,
	isMobile,
}) => {
	await page.goto('/?lang=zh')
	const first = page.locator('[data-theme]').first()
	await expect(first).toBeVisible()
	const top = await first.evaluate((el) => el.getBoundingClientRect().y)
	const input = page.locator('.atlas-search input')
	if (isMobile) await input.tap()
	else await input.focus()
	const examples = page.locator('[data-search-example]')
	await expect(examples).toHaveCount(3)
	await expect(examples.last()).toBeInViewport({ ratio: 0.98 })
	expect(Math.abs((await first.evaluate((el) => el.getBoundingClientRect().y)) - top)).toBeLessThan(2)
	if (isMobile) await examples.nth(1).tap()
	else {
		await input.press('ArrowDown')
		await expect(examples.first()).toBeFocused()
		await page.keyboard.press('ArrowDown')
		await page.keyboard.press('Enter')
	}
	await expect(input).toHaveValue('杭州西湖附近')
	await expect(page.locator('[data-search-around]')).toHaveAttribute('data-search-around', 'west-lake')
	await expect(examples).toHaveCount(0)
	expect(await calls(page)).toBe(0)
})

test('a city offers landmarks and a shared name offers cities before searching nearby', async ({ page }) => {
	await page.goto('/?lang=zh')
	const input = page.locator('.atlas-search input')
	await input.fill('上海周边')
	await input.press('Enter')
	const choices = page.locator('[data-search-around]')
	await expect(choices.first()).toBeFocused()
	await expect(choices).toHaveCount(3)
	await expect(choices.first()).toContainText('东方明珠')
	await expect(page.locator('.home-places .search-city')).toContainText('上海')
	await input.fill('西湖附近')
	await expect(choices.first()).toContainText('杭州市')
	await expect(choices.filter({ hasText: '福州市' })).toHaveCount(1)
	await input.press('Enter')
	await expect(choices.first()).toBeFocused()
	await choices.first().click()
	await expect(page.locator('.nearby-range')).toContainText('西湖风景名胜区')
	expect(await calls(page)).toBe(0)
})

for (const view of ['themes', 'explore']) {
	test(view + ' asks for location only by button and ignores a response after changing the query', async ({ page }) => {
		const large: string[] = []
		page.on('request', (req) => {
			// The worker may be cancelled before its first data request.
			if (/\/(catalog\.worker-|osm-index\.json)/.test(req.url())) large.push(req.url())
		})
		await page.goto(view === 'themes' ? '/?lang=zh' : '/?view=explore&lang=zh')
		const input = page.locator('input[type=search]:visible').first()
		const action = page.locator('[data-search-here]')
		await input.fill('附近 3 公里的公园')
		await input.press('Enter')
		await expect(action).toBeFocused()
		await expect(action).toContainText('公园 · 3 km')
		expect(await calls(page)).toBe(0)
		await action.click()
		await expect(action).toBeDisabled()
		if (view === 'explore') await expect(page.locator('#place-results')).toHaveAttribute('aria-busy', 'false')
		await input.fill('杭州公园')
		await finish(page, true)
		await expect(input).toHaveValue('杭州公园')
		if (view === 'explore') await expect(page.locator('.search-destinations')).toContainText('杭州')
		await expect(page.locator('.nearby-range')).toHaveCount(0)
		await input.fill('附近 3 公里的公园')
		await action.click()
		await finish(page, false)
		await expect(page.locator('.location-search')).toContainText('未获定位权限')
		await page.locator('.location-search .text-button').click()
		await expect(page.locator('dialog.destination-picker')).toContainText('公园')
		await page.keyboard.press('Escape')
		await action.click()
		await finish(page, true)
		await expect(page.locator('.nearby-range select')).toHaveValue('3')
		await expect(page.locator('.nearby-interests button[aria-pressed=true]')).toHaveText('公园')
		await expect(page.locator('.user-location-dot')).toHaveCount(1)
		await expect(page.locator('.map-location-status')).toContainText('45')
		expect(Object.fromEntries(new URL(page.url()).searchParams)).toEqual({ view: 'explore', lang: 'zh' })
		expect(await calls(page)).toBe(3)
		await page.reload()
		await expect(page.locator('.nearby-range select')).toHaveValue('3')
		await expect(page.locator('.user-location-dot')).toHaveCount(1)
		expect(await calls(page)).toBe(0)
		expect(large).toEqual([])
	})
}
