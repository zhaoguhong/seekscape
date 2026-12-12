import { chromium } from 'playwright'
const browser = await chromium.launch({
	channel: process.env.PLAYWRIGHT_CHROMIUM_CHANNEL || 'chrome',
	args: ['--enable-unsafe-swiftshader'],
})
try {
	for (let run = 0; run < 3; run++) {
		const page = await browser.newPage({ viewport: { width: 1360, height: 900 }, reducedMotion: 'reduce' })
		await page.route('https://tiles.openfreemap.org/**', (route) =>
			route.fulfill({ json: { version: 8, sources: {}, layers: [{ id: 'background', type: 'background' }] } }),
		)
		await page.addInitScript(() => {
			window.tasks = []
			new PerformanceObserver((l) => window.tasks.push(...l.getEntries().map((e) => Math.round(e.duration)))).observe({
				type: 'longtask',
				buffered: true,
			})
		})
		await page.goto('http://127.0.0.1:4173/?place=west-lake')
		await page.locator('.area-detail h2').waitFor()
		await page.waitForTimeout(900)
		await page.locator('.detail-back').click()
		await page.locator('[data-catalog-state=ready] [data-place-id]').first().waitFor({ timeout: 60000 })
		await page.waitForTimeout(1000)
		await page.locator('.map-search-view').click()

		await page.waitForTimeout(1000)
		const camera = await page.locator('.map-canvas').evaluate((el) => ({ ...el.dataset }))
		const cdp = await page.context().newCDPSession(page)
		await cdp.send('Performance.enable')
		const measure = async () =>
			Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]))
		const before = await measure()
		await page.evaluate(() => {
			window.tasks = []
		})
		for (let i = 0; i < 10; i++) {
			await page.mouse.move(800, 500)
			await page.mouse.down()
			await page.mouse.move(800 + (i % 2 ? 1 : -1) * 64, 510, { steps: 6 })
			await page.mouse.up()
			await page.waitForTimeout(300)
		}
		const after = await measure()
		console.log(
			JSON.stringify({
				run,
				camera,
				script: Math.round((after.ScriptDuration - before.ScriptDuration) * 1000),
				tasks: await page.evaluate(() => window.tasks),
				count: await page.locator('.results-heading h2').textContent(),
			}),
		)
		await page.context().close()
	}
} finally {
	await browser.close()
}
