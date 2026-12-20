// Production-only browser sampling. Keep HTTP cache enabled, including worker requests.
// Optional paired runs, using the same build and ROUNDS for each command:
// MEMORY_CHECK=1 node docs/review-2026-12-12/perf.mjs dist > memory.jsonl
// MEMORY_CHECK=isolated node docs/review-2026-12-12/perf.mjs dist > memory-isolated.jsonl
// Compare stage=ready (900 ms after the UI became ready) with stage=postGC.
// Only isolated adds a GC immediately after the warm navigation. Both modes
// keep the same page and IndexedDB. The ordinary warm summary then reports
// heap after collection, so use default runs for uninstrumented timings.
// NATIONAL_ONLY=1 limits ordinary runs to the national search. Use a
// separate MEMORY_CHECK=peak run for frame samples of the page JS heap.
// These samples exclude worker heaps and can miss between-frame spikes.
import { chromium } from 'playwright'
import { createServer } from 'node:http'
import { readFile, stat } from 'node:fs/promises'
import { extname, resolve, sep } from 'node:path'
import { once } from 'node:events'

const root = resolve(process.argv[2] || 'dist')
const types = {
	'.html': 'text/html; charset=utf-8',
	'.js': 'text/javascript',
	'.css': 'text/css',
	'.gz': 'application/gzip',
	'.json': 'application/json',
	'.svg': 'image/svg+xml',
}
let requests = []
const server = createServer(async (request, response) => {
	try {
		const path = new URL(request.url, 'http://localhost').pathname
		const file = resolve(root, '.' + path + (path.endsWith('/') ? 'index.html' : ''))
		if (!file.startsWith(root + sep) || !types[extname(file)]) throw Error('Unavailable')
		const zipped = /\.(css|js)$/.test(path)
		const bytes = await readFile(file + (zipped ? '.gz' : ''))
		response.setHeader('Content-Type', types[extname(file)])
		response.setHeader('Cache-Control', path.startsWith('/assets/') ? 'public,max-age=31536000,immutable' : 'no-cache')
		if (zipped) response.setHeader('Content-Encoding', 'gzip')
		requests.push({ path, bytes: bytes.length })
		response.end(bytes)
	} catch {
		response.writeHead(404).end()
	}
})
await stat(resolve(root, 'index.html'))
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const host = 'http://127.0.0.1:' + server.address().port
const quickOpen = process.env.QUICK_OPEN === '1'
const memoryMode = quickOpen ? undefined : process.env.MEMORY_CHECK
const measureMemory = memoryMode === '1' || memoryMode === 'isolated'
const samplePeak = memoryMode === 'peak'
const nationalOnly = quickOpen || measureMemory || samplePeak || process.env.NATIONAL_ONLY === '1'
const scenarios = {
	home: ['/', '[data-theme="five-peaks"]'],
	theme: ['/themes/west-lake-ten/', '[data-member]'],
	place: ['/?place=west-lake', '.area-detail h2'],
	city: ['/?region=zhejiang&city=杭州市&q=杭州西湖', '[data-place-id="west-lake"]'],
	national: ['/?q=苏州博物馆西馆', '[data-place-id="osm-r17918221"]'],
}
const browser = await chromium.launch({
	channel: process.env.PLAYWRIGHT_CHROMIUM_CHANNEL || 'chrome',
	args: ['--enable-unsafe-swiftshader', '--host-resolver-rules=MAP tiles.openfreemap.org ~NOTFOUND',
		...(samplePeak ? ['--enable-precise-memory-info'] : [])],
})
try {
	for (let run = 1; run <= Number(process.env.ROUNDS || 3); run++) {
		for (const [scenario, [path, selector]] of Object.entries(scenarios)) {
			if (nationalOnly && scenario !== 'national') continue
			const context = await browser.newContext({
				viewport: { width: 1360, height: 900 },
				reducedMotion: 'reduce',
				locale: 'zh-CN',
			})
			const page = await context.newPage()
			const cdp = await context.newCDPSession(page)
			await cdp.send('Emulation.setCPUThrottlingRate', { rate: 3 })
			await page.addInitScript(
				({ selector, quickOpen, samplePeak }) => {
					if (quickOpen) document.addEventListener('click', () => performance.mark('result-click'), {capture: true, once: true})
					window.tasks = []
					new PerformanceObserver((list) =>
						window.tasks.push(...list.getEntries().map((e) => Math.round(e.duration))),
					).observe({ type: 'longtask', buffered: true })
					const original = window.fetch
					window.fetch = (input, options) =>
						String(input.url || input).startsWith('https://tiles.openfreemap.org/')
							? Promise.resolve(
									Response.json({ version: 8, sources: {}, layers: [{ id: 'background', type: 'background' }] }),
								)
							: original(input, options)
					function check() {
						if (samplePeak) window.peak = Math.max(window.peak || 0, performance.memory.usedJSHeapSize)
						const element = document.querySelector(selector)
						if (!window.first && element?.getClientRects().length) window.first = Math.round(performance.now())
						if (!window.mapTime && document.querySelector('[data-map-status="ready"]'))
							window.mapTime = Math.round(performance.now())
						if (!window.allTime && document.querySelector('[data-catalog-state="ready"]'))
							window.allTime = Math.round(performance.now())
						if (!window.first || !window.mapTime || (!window.allTime && location.search.includes('q=')))
							requestAnimationFrame(check)
					}
					requestAnimationFrame(check)
				},
				{ selector, quickOpen, samplePeak },
			)
			for (const visit of ['cold', 'warm']) {
				// Runtime heap/total are the used/allocated page JS heap in MiB.
				// DOM counters include documents, nodes and JS event listeners.
				const sample = async (stage, collect = false) => {
					if (collect) await cdp.send('HeapProfiler.collectGarbage')
					const { usedSize, totalSize } = await cdp.send('Runtime.getHeapUsage')
					console.log(JSON.stringify({
						stage, run, visit,
						heap: Math.round(usedSize / 1048576),
						total: Math.round(totalSize / 1048576),
						...await cdp.send('Memory.getDOMCounters'),
					}))
				}
				requests = []
				await page.goto(host + path, { waitUntil: 'domcontentloaded' })
				if (measureMemory) {
					await sample('navigation')
					if (visit === 'warm' && memoryMode === 'isolated') await sample('clean-navigation', true)
				}
				if (quickOpen) {
					// Start on the first rendered frame. Playwright's default locator
					// polling can otherwise consume much of the time before a click.
					await page.waitForFunction(() => window.first)
					await page.waitForTimeout(305)
					await page.locator(selector).click()
					await page.locator('.area-detail h2').waitFor()
					await page.waitForTimeout(1300)
					console.log(JSON.stringify({
						run,
						title: await page.locator('.area-detail h2').innerText(),
						clickAfter: await page.evaluate(() => Math.round(performance.getEntriesByType('mark').find(m => m.name === 'result-click').startTime - window.first)),
						bytes: requests.reduce((sum, r) => sum + r.bytes, 0),
						national: requests.some(r => r.path.includes('catalog-seed')),
						osm: requests.some(r => r.path.includes('osm-index')),
					}))
					break
				}
				await page.waitForFunction(
					(needCatalog) => window.first && window.mapTime && (!needCatalog || window.allTime),
					path.includes('q='),
					{ timeout: 90000 },
				)
				await page.waitForTimeout(900)
				if (measureMemory) {
					await sample('ready')
					if (visit === 'warm') await sample('postGC', true)
				}
				const entry = await page.evaluate(() => ({
					first: window.first,
					map: window.mapTime,
					ready: window.allTime,
					...(window.peak && { peakMiB: Math.round(window.peak / 1048576) }),
					longest: Math.max(0, ...window.tasks),
					tasks: window.tasks.length,
					dom: document.getElementsByTagName('*').length,
				}))
				const heap = Math.round((await cdp.send('Runtime.getHeapUsage')).usedSize / 1048576)
				const bytes = requests.reduce((n, req) => n + req.bytes, 0)
				const input = []
				if (scenario === 'national') {
					for (const [word, slug] of [
						['杭州西湖', 'west-lake'],
						['苏州博物馆西馆', 'osm-r17918221'],
						['巴黎铁塔', 'wd-q243'],
					]) {
						const start = await page.evaluate(() => performance.now())
						await page.locator('input[type=search]:visible').first().fill(word)
						await page.waitForFunction((id) => document.querySelector('[data-place-id]')?.dataset.placeId === id, slug)
						input.push(Math.round((await page.evaluate(() => performance.now())) - start))
					}
				}
				if (measureMemory) await sample('post-queries')
				console.log(
					JSON.stringify({
						browser: browser.version(),
						run,
						scenario,
						visit,
						...entry,
						heap,
						bytes,
						requests: requests.length,
						input,
					}),
				)
			}
			await context.close()
		}
	}
} finally {
	await browser.close()
	server.close()
}
