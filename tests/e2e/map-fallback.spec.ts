import { expect, test } from '@playwright/test'
import { FAVORITES_KEY } from '../../src/lib/favorites.ts'

const styleUrl = 'https://tiles.openfreemap.org/styles/liberty'

test('failed styles leave interactive theme pins and retry restores the renderer', async ({ page }) => {
	let failed = true
	await page.route('https://tiles.openfreemap.org/**', (route) => {
		if (route.request().url() !== styleUrl) return route.fulfill({ body: Buffer.alloc(0) })
		if (failed) return route.fulfill({ status: 503 })
		return route.fulfill({
			json: {
				version: 8,
				sources: {},
				layers: [{ id: 'background', type: 'background' }],
				glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
			},
		})
	})
	await page.goto('/?theme=five-peaks&lang=zh')
	const sketch = page.getByRole('group', { name: '位置简图' })
	await expect(sketch).toContainText('无底图或路线')
	await expect(sketch).toContainText('5 个地点')
	const point = sketch.locator('[data-sketch-id="mount-tai"]')
	await expect(point).toBeInViewport({ ratio: 0.95 })
	await point.press('Enter')
	await expect(page).toHaveURL(/member=mount-tai/)
	await expect(point).toHaveAttribute('aria-pressed', 'true')
	await expect(page.locator('[data-member="mount-tai"] .atlas-member-body')).toBeVisible()
	const retry = page.getByRole('button', { name: '重新加载地图' })
	failed = false
	await retry.click()
	await expect(page.locator('.map-section')).toHaveAttribute('data-map-status', 'ready')
	await expect(sketch).toHaveCount(0)
	await expect(page).toHaveURL(/member=mount-tai/)
})

test('a missing map module keeps crowded world landmarks accessible through a native chooser', async ({ page }) => {
	await page.route(/\/TravelMap(?:-[\w-]+\.js|\.tsx)(?:\?.*)?$/, (route) => route.abort())
	await page.goto('/?theme=world-icons&lang=en')
	const sketch = page.getByRole('group', { name: 'Location sketch' })
	await expect(sketch).toContainText('Not to scale')
	await expect(page.locator('.map-status')).toContainText('Reload page')
	const group = sketch.locator('select').filter({ has: page.locator('option[value="wd-q243"]') })
	await expect(group).toBeInViewport()
	await group.selectOption('wd-q243')
	await expect(page).toHaveURL(/member=wd-q243/)
	await expect(page.locator('.atlas-row[aria-expanded=true]')).toContainText('Eiffel Tower')
	await expect(page.locator('.map-status button')).toBeInViewport()
})

test('unverified locations remain outside the sketch and saved places still open by touch or mouse', async ({
	page,
}) => {
	await page.route('https://tiles.openfreemap.org/**', (route) => route.abort())
	await page.addInitScript(
		(key) => localStorage.setItem(key, JSON.stringify(['funiu-mountains', 'west-lake'])),
		FAVORITES_KEY,
	)
	await page.goto('/?view=saved&lang=en')
	await expect(page.locator('.app-shell')).toHaveAttribute('data-catalog-state', 'ready')
	const sketch = page.locator('.map-fallback')
	await expect(sketch).toContainText('1 place')
	await expect(sketch.locator('.sketch-pin')).toHaveCount(1)
	await sketch.locator('[data-sketch-id="west-lake"]').click()
	await expect(page).toHaveURL(/place=west-lake/)
	await expect(page.locator('.mobile-place-preview h2:visible, .area-detail h2:visible')).toContainText('West Lake')
	await expect(page.getByRole('button', { name: 'Reload map' })).toBeInViewport()
})

test('an unavailable sketch never blocks retries or a working basemap', async ({ page }) => {
	let requested = false
	let failStyle = true
	await page.route(/\/MapFallback-[\w-]+\.js/, (route) => {
		requested = true
		return route.abort()
	})
	await page.route('https://tiles.openfreemap.org/**', (route) => {
		if (route.request().url() !== styleUrl) return route.fulfill({ body: Buffer.alloc(0) })
		if (failStyle) return route.fulfill({ status: 503 })
		return route.fulfill({
			json: {
				version: 8,
				sources: {},
				layers: [{ id: 'bg', type: 'background' }],
				glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
			},
		})
	})
	await page.goto('/?theme=five-peaks&lang=zh')
	await expect.poll(() => requested).toBe(true)
	await expect(page.locator('.map-fallback')).toHaveCount(0)
	await expect(page.locator('.atlas-row')).toHaveCount(5)
	failStyle = false
	await page.getByRole('button', { name: '重新加载地图' }).click()
	await expect(page.locator('.map-section')).toHaveAttribute('data-map-status', 'ready')
	await page.reload()
	await expect(page.locator('.map-section')).toHaveAttribute('data-map-status', 'ready')
})
