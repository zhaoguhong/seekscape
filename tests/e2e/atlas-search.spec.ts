import { expect, test } from '@playwright/test'
import { lookupShard } from '../../src/lib/local-catalog.ts'

test.beforeEach(async ({ page }) => {
	await page.route('https://tiles.openfreemap.org/**', (route) => route.abort())
})

test('a matching theme leads its namesake and Enter opens the full set without a national search', async ({
	page,
	context,
}) => {
	const unnecessary: string[] = []
	context.on('request', (request) => {
		const path = new URL(request.url()).pathname
		if (/\/data\/(catalog-seed|osm-index|additional-places|theme-text)\.json/.test(path)) unnecessary.push(path)
	})
	await page.clock.install()
	await page.goto('/?lang=zh')
	const input = page.locator('.atlas-search input')
	const peaks = page.locator('[data-theme="five-peaks"]')
	await expect(peaks).toBeAttached()
	await input.fill('五岳')
	const namesake = page.locator('[data-search-place="osm-n11583408615"]')
	await expect(namesake).toContainText('五岳')
	await input.press('ArrowDown')
	await expect(peaks).toBeFocused()
	await page.keyboard.press('ArrowDown')
	await expect(namesake).toBeFocused()

	const lookup = page.waitForEvent('requestfinished', (request) => request.url().includes('/local/v2/names-'))
	await input.fill('西湖十景')
	await expect(page.locator('[data-theme="west-lake-ten"]')).toHaveAttribute('aria-current', 'true')
	await expect(namesake).toHaveCount(0)
	// Pass the idle delay that normally starts a national fuzzy search.
	await lookup
	await page.clock.fastForward(1000)
	await input.press('Enter')
	await expect(page).toHaveURL(/[?&]theme=west-lake-ten(?:&|$)/)
	await expect(page.locator('.atlas-members [data-member]')).toHaveCount(10)
	await expect(page.locator('.atlas-row[aria-expanded=true]')).toHaveCount(0)
	expect(unnecessary).toEqual([])
})

test('museum searches keep the city filter and distinguish the venue named Hangzhou Museum', async ({ page }) => {
	await page.goto('/?lang=zh')
	const input = page.locator('.atlas-search input')
	const city = page.locator('[data-search-city]')
	const museum = page.locator('[data-search-place="osm-w433830824"]')
	await page.getByRole('button', { name: '博物馆', exact: true }).click()
	await input.fill('杭州')
	await expect(city).toHaveAttribute('href', /[?&]type=museum(?:&|$)/)
	await expect(museum).toContainText('良渚博物院')
	await expect(page.locator('[data-search-place="west-lake"]')).toHaveCount(0)
	await expect(page.locator('[data-theme="hangzhou-crafts"]')).toBeVisible()
	await input.fill('杭州看展')
	await page.locator('.atlas-active button').click()
	await expect(city).toContainText('杭州市的博物馆')
	await input.fill('看展')
	await expect(page.locator('.interest-results')).toHaveAttribute('href', /[?&]type=museum(?:&|$)/)
	await input.fill('杭州博物馆')
	await expect(page.locator('[data-search-place]').first()).toHaveAttribute('data-search-place', 'osm-w1443017854')

	await page.locator('.language-button:visible').click()
	await input.fill('Museums in Hangzhou')
	await expect(museum).toContainText('Liangzhu Museum')
	await expect(city).toContainText('in Hangzhou')
	await input.press('Enter')
	await expect
		.poll(() => Object.fromEntries(new URL(page.url()).searchParams))
		.toMatchObject({
			city: '杭州市',
			region: 'zhejiang',
			type: 'museum',
		})
})

test('searching the notes opens the chosen second match and Back restores its focus', async ({ page }) => {
	await page.goto('/?lang=zh')
	const input = page.locator('.atlas-search input')
	await input.fill('苏州 假山')
	await expect(page.locator('[data-theme="suzhou-gardens"] .atlas-excerpt')).toContainText('假山')
	await expect(page.locator('[data-theme="jiangnan-gardens"]')).toHaveCount(0)
	// An exact place can arrive between pointerdown and pointerup and push
	// the second note out from under the pointer. Check both sides of that lookup.
	const shard = '**/local/v2/names-' + lookupShard('白堤') + '.json*'
	let release!: () => void
	const wait = new Promise<void>((resolve) => {
		release = resolve
	})
	await page.route(shard, (route) => wait.then(() => route.continue()))
	const lookup = page.waitForRequest(shard)
	await input.fill('白堤')
	await lookup
	const bridge = page.locator('[data-theme-member="osm-n1468743794"]')
	const premature = await bridge.count()
	release()
	expect(premature).toBe(0)
	await expect(page.locator('[data-search-place]').first()).toContainText('白堤')
	const first = page.locator('[data-theme="west-lake-ten"]')
	await expect(first.locator('.atlas-match')).toContainText('平湖秋月')
	await expect(first.locator('.atlas-excerpt')).toContainText('白堤')
	await expect(bridge).toHaveText('断桥残雪')
	await bridge.click()
	await expect(page.locator('.atlas-row[aria-expanded=true]')).toContainText('断桥残雪')
	await expect(page.locator('.atlas-member-body p')).toContainText('白堤')
	await page.goBack()
	await expect(input).toHaveValue('白堤')
	await expect(bridge).toBeFocused()
})

test('a pasted title can be submitted while the theme directory is still in flight', async ({ page }) => {
	let release!: () => void
	const wait = new Promise<void>((resolve) => {
		release = resolve
	})
	await page.route('**/theme-directory.json*', async (route) => {
		await wait
		await route.continue()
	})
	await page.goto('/?lang=zh', { waitUntil: 'domcontentloaded' })
	const input = page.locator('.atlas-search input')
	await input.fill('西湖十景')
	await input.press('Enter')
	release()
	await expect(page.locator('.atlas-members [data-member]')).toHaveCount(10)
	await expect(page).toHaveURL(/theme=west-lake-ten/)
})

test('text matches can be picked as a group and restore their exact search action', async ({ page }) => {
	await page.goto('/?lang=zh')
	const input = page.locator('.atlas-search input')
	await input.fill('苏州 假山')
	const pick = page.locator('[data-theme-pick="suzhou-gardens"]')
	await expect(pick).toContainText('挑选这 3 处')
	await expect(page.locator('.map-context-count')).toContainText('3 个地点')
	await pick.click()
	const chosen = page.locator('.planner-members input:checked')
	await expect(chosen).toHaveCount(3)
	expect(await chosen.evaluateAll((rows) => rows.map((r) => r.getAttribute('aria-label')))).toEqual([
		'环秀山庄',
		'狮子林',
		'耦园',
	])
	await page.goBack()
	await expect(input).toHaveValue('苏州 假山')
	await expect(pick).toBeFocused()
})

test('regional queries use the current theme directory and distinguish Jilin Province from Jilin City', async ({
	page,
}) => {
	const downloads: string[] = []
	page.on('request', (request) => {
		const path = new URL(request.url()).pathname
		if (path.startsWith('/data/') && !/\/(theme-directory|directory)\.json/.test(path)) downloads.push(path)
	})
	await page.goto('/?lang=zh')
	const input = page.locator('.atlas-search input')
	for (const [query, id] of [
		['浙江', 'zhejiang'],
		['香港', 'hong-kong'],
		['澳門', 'macao'],
		['臺灣', 'taiwan'],
		['吉林', 'jilin'],
	]) {
		await input.fill(query)
		await expect(page.locator('[data-search-region]')).toHaveAttribute('data-search-region', id)
		await expect(page.locator('[data-search-place]').first()).toBeVisible()
	}
	await expect(page.locator('[data-search-city]')).toHaveText(/只看吉林市/)
	expect(downloads).toEqual([])
	await input.press('Enter')
	await expect(page).toHaveURL(/region=jilin/)
	expect(new URL(page.url()).searchParams.get('city')).toBeNull()
})

test('regional activities and venue searches do not start the national catalog', async ({ page }) => {
	const national: string[] = []
	page.on('request', (request) => {
		const path = new URL(request.url()).pathname
		if (/\/data\/(?:catalog-seed|osm-index|additional-places|local\/v2\/taiwan-[\w-]+)\.json/.test(path))
			national.push(path)
	})
	await page.goto('/?lang=zh')
	const input = page.locator('.atlas-search input')
	await input.fill('香港 遠足')
	await expect(page.locator('[data-search-region]')).toHaveAttribute('href', /region=hong-kong.*type=hiking/)
	await expect(page.locator('[data-search-place]').first()).toHaveText(/径第/)
	await input.fill('台湾博物馆')
	await expect(page.locator('[data-search-place]').first()).toContainText('国立台湾博物馆')
	await expect(page.locator('[data-search-place]').first()).toHaveAttribute('href', /region=taiwan/)
	await input.fill('Taiwan Museum')
	await expect(page.locator('[data-search-place]').first()).toHaveAttribute('data-search-place', 'wd-q706692')
	expect(national).toEqual([])
})
