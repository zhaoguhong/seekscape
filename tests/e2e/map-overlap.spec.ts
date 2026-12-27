import { expect, test, type Page } from '@playwright/test'
import { FAVORITES_KEY } from '../../src/lib/favorites.ts'
import { emptyExplorerSnapshot } from '../../src/lib/navigation.ts'

// Three different Hangzhou listings share this exact position, even at maximum zoom.
const places = ['wikivoyage-6d6f4bf583c6328f', 'wikivoyage-3646264452c6e0f6', 'wikivoyage-28fb4287475c88d9']
async function openOverlap(page: Page, mobile: boolean, mode: 'names' | 'numbers') {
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
	const snapshot = {
		...emptyExplorerSnapshot('saved'),
		sheetExpanded: false,
		mapMode: mode,
		camera: { center: [120.1022782, 30.2213981], zoom: 16, bearing: 0, pitch: 0 },
	}
	await page.addInitScript(
		({ ids, key, snapshot }) => {
			localStorage.setItem(key, JSON.stringify(ids))
			history.replaceState({ seekscape: { version: 2, view: 'saved', snapshot } }, '')
		},
		{ ids: places, key: FAVORITES_KEY, snapshot },
	)
	await page.goto('/?view=saved&lang=' + (mode === 'names' ? 'zh' : 'en'))
	await expect(page.locator('.app-shell')).toHaveAttribute('data-catalog-state', 'ready')
	await expect(page.locator('[data-map-status="ready"]')).toHaveAttribute('data-display-mode', mode)
	const map = page.locator('.map-canvas')
	await expect(map).toHaveAttribute('data-map-zoom', '16.00')
	await expect(page.locator('.map-context-count')).toHaveText(/^3 /)
	const canvas = map.locator('canvas.maplibregl-canvas')
	const picker = page.getByRole('dialog', { name: mode === 'names' ? '选择地点' : 'Choose a place' })
	// Map readiness precedes the asynchronous GeoJSON worker's first frame.
	await expect(async () => {
		if (!(await picker.isVisible())) {
			if (mobile) await canvas.tap()
			else await canvas.click()
		}
		await expect(picker).toBeVisible({ timeout: 750 })
	}).toPass({ timeout: 8000, intervals: [500] })
	await expect(picker.locator('li')).toHaveCount(3)
	expect(await picker.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true)
	return { map, canvas, picker }
}

test('choose one overlapping name and recenter a dragged map without adding history', async ({ page, isMobile }) => {
	const { map, canvas, picker } = await openOverlap(page, !!isMobile, 'names')
	await expect(picker).toContainText('共用同一组坐标')
	const items = picker.locator('li button')
	await expect(items.first()).toBeFocused()
	await page.keyboard.press('ArrowDown')
	await expect(items.nth(1)).toBeFocused()
	await picker.getByRole('button', { name: /龙井茶园/ }).press('Enter')
	await expect(picker).toHaveCount(0)
	await expect(page).toHaveURL(new RegExp('place=' + places[2]))
	const heading = page.locator('.mobile-place-preview h2:visible, .area-detail h2:visible')
	await expect(heading).toHaveText('龙井茶园')
	const back = page.getByRole('button', { name: '回到该地点' })
	await expect(back).toBeInViewport()
	if (isMobile) await expect(map).not.toHaveAttribute('data-map-center', '120.1023,30.2214')
	const center = (await map.getAttribute('data-map-center'))!
	const bounds = (await canvas.boundingBox())!
	const x = bounds.x + bounds.width / 2
	const y = bounds.y + bounds.height / 2
	await page.mouse.move(x, y)
	await page.mouse.down()
	await page.mouse.move(x - 110, y + 30, { steps: 12 })
	await page.mouse.up()
	await expect(map).not.toHaveAttribute('data-map-center', center)
	await back.click()
	await expect(map).toHaveAttribute('data-map-center', center)
	await expect(map).toHaveAttribute('data-map-zoom', '16.00')
	await expect(heading).toHaveText('龙井茶园')
	await page.goBack()
	await expect(page).not.toHaveURL(/place=/)
	await expect(picker).toHaveCount(0)
	await expect(map).toHaveAttribute('data-map-center', '120.1023,30.2214')
	await expect(page.locator('[data-place-id="' + places[2] + '"]')).toBeAttached()
})

test('unclustered number markers offer a localized picker and Escape restores map focus', async ({
	page,
	isMobile,
}) => {
	const { canvas, picker } = await openOverlap(page, !!isMobile, 'numbers')
	await expect(picker).toContainText('share coordinates')
	await expect(picker.locator('li').first()).toContainText('Saved')
	await page.keyboard.press('Escape')
	await expect(picker).toHaveCount(0)
	await expect(canvas).toBeFocused()
	await expect(page).not.toHaveURL(/place=/)
	expect(await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!), FAVORITES_KEY)).toEqual(places)
})

async function phoneThemeMap(page: Page) {
	await page.setViewportSize({ width: 390, height: 844 })
	// Force local glyph fallback so we exercise real label placement without external fonts or basemap text.
	await page.route('https://tiles.openfreemap.org/**', (route) =>
		route.request().url().endsWith('/styles/liberty')
			? route.fulfill({
					json: {
						version: 8,
						glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
						sources: {},
						layers: [{ id: 'background', type: 'background' }],
					},
				})
			: route.fulfill({ status: 503 }),
	)
}

test('the western label of the English West Lake overview stays clear of the phone edge', async ({ page }) => {
	await phoneThemeMap(page)
	await page.goto('/?theme=west-lake-ten&lang=en')
	await expect(page.locator('[data-map-status="ready"]')).toBeVisible()
	await expect(page.locator('.atlas-members [data-member]')).toHaveCount(10)
	// Sample the western marker and its text, away from the title and controls.
	// Require ink beyond a single pin to avoid passing on a blank or still-loading map.
	await expect
		.poll(async () => {
			const png = await page.screenshot({ clip: { x: 0, y: 155, width: 150, height: 170 }, scale: 'css' })
			return page.evaluate(async (url) => {
				const img = new Image()
				img.src = url
				await img.decode()
				const canvas = document.createElement('canvas')
				canvas.width = img.width
				canvas.height = img.height
				const ctx = canvas.getContext('2d')!
				ctx.drawImage(img, 0, 0)
				const data = ctx.getImageData(0, 0, img.width, img.height).data
				let ink = 0,
					edge = 0
				for (let i = 0; i < data.length; i += 4) {
					if (data[i] < 160 && data[i + 1] < 180 && data[i + 2] < 170) {
						ink++
						if ((i / 4) % img.width < 8) edge++
					}
				}
				return { painted: ink > 240, edge }
			}, 'data:image/png;base64,' + png.toString('base64'))
		})
		.toEqual({ painted: true, edge: 0 })
})

test('theme names stay readable and tappable when the selected halo moves between West Lake pins', async ({
	page,
	isMobile,
}) => {
	await phoneThemeMap(page)
	await page.goto('/?theme=west-lake-ten&lang=zh')
	await expect(page.locator('[data-map-status="ready"]')).toBeVisible()
	const active = page.locator('.atlas-row[aria-expanded=true]')
	await page.locator('.atlas-row').filter({ hasText: '三潭印月' }).click()
	await expect(active).toContainText('三潭印月')
	// The unselected name has four 12px glyphs. Require ink in each cell and a
	// painted selection, so a missing name or a stale frame cannot pass.
	async function checkLabel(left: number, top: number, pinX: number, pinY: number) {
		await expect
			.poll(async () => {
				const png = await page.screenshot({ clip: { x: 0, y: 280, width: 360, height: 80 }, scale: 'css' })
				return page.evaluate(
					async ({ url, left, top, pinX, pinY }) => {
						const image = new Image()
						image.src = url
						await image.decode()
						const canvas = document.createElement('canvas')
						canvas.width = image.width
						const ctx = canvas.getContext('2d')!
						ctx.drawImage(image, 0, 0)
						const [r, g, b] = ctx.getImageData(pinX, pinY - 280, 1, 1).data
						const glyphs = Array.from({ length: 4 }, (_, i) => {
							const data = ctx.getImageData(left + i * 12, top - 280, 12, 14).data
							let ink = 0
							for (let j = 0; j < data.length; j += 4) {
								if (data[j] < 160 && data[j] < data[j + 1] && data[j + 2] < 170) ink++
							}
							return ink > 10
						})
						return { selected: r > 170 && g < 160 && b < 110, glyphs }
					},
					{ url: 'data:image/png;base64,' + png.toString('base64'), left, top, pinX, pinY },
				)
			})
			.toEqual({ selected: true, glyphs: [true, true, true, true] })
	}
	const tap = (x: number, y: number) => (isMobile ? page.touchscreen.tap(x, y) : page.mouse.click(x, y))
	await checkLabel(294, 302, 218, 315)
	await tap(316, 309)
	await expect(active).toContainText('柳浪闻莺')
	await checkLabel(194, 328, 278, 309)
	await tap(236, 335)
	await expect(active).toContainText('三潭印月')
	await checkLabel(294, 302, 218, 315)
})
