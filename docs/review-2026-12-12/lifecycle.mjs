// Compare retained main-frame objects after the same number of theme/explorer switches.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
const browser = await chromium.launch({
	channel: process.env.PLAYWRIGHT_CHROMIUM_CHANNEL || 'chrome',
	args: ['--enable-unsafe-swiftshader'],
})
try {
	const page = await browser.newPage({ viewport: { width: 1360, height: 900 }, reducedMotion: 'reduce' })
	const cdp = await page.context().newCDPSession(page)
	await page.route('https://tiles.openfreemap.org/**', (route) =>
		route.fulfill({ json: { version: 8, sources: {}, layers: [{ id: 'background', type: 'background' }] } }),
	)
	await page.goto((process.argv[2] || 'http://127.0.0.1:4173') + '/?theme=west-lake-ten&lang=en')
	const member = page.locator('[data-member]').first()
	await member.locator('.atlas-row').click()
	await member.locator('button[aria-pressed=false]').click()
	const id = await member.getAttribute('data-member')
	for (let turn = 1; turn <= 40; turn++) {
		const tab = turn % 2 ? 'Saved' : 'Themes'
		await page.locator('nav:visible').getByRole('link', { name: tab, exact: true }).click()
		await page.locator('nav:visible [aria-current=page]').filter({ hasText: tab }).waitFor()
		if (tab === 'Saved') await page.locator('[data-place-id="' + id + '"]').waitFor()
		else await member.locator('button[aria-pressed=true]').waitFor()
		await page.locator('.map-section[data-map-status=ready]:visible canvas.maplibregl-canvas').waitFor()
		const canvases = await page.locator('canvas.maplibregl-canvas').count()
		assert.equal(canvases, 1)
		if (turn % 10 === 0) {
			await page.waitForTimeout(1200)
			await cdp.send('HeapProfiler.collectGarbage')
			const { usedSize } = await cdp.send('Runtime.getHeapUsage')
			const counters = await cdp.send('Memory.getDOMCounters')
			console.log(JSON.stringify({ turn, canvases, MiB: +(usedSize / 1048576).toFixed(2), ...counters }))
		}
	}
} finally {
	await browser.close()
}
