import { expect, test } from '@playwright/test'

const readingSites = /^https:\/\/(history|terraatlas)\.zhaoguhong\.com\//

test.beforeEach(async ({ page }) => {
	await page.route('https://tiles.openfreemap.org/**', (route) => route.abort())
})

test('theme reading keeps the original source and labels the Chinese pages in English', async ({ page }) => {
	const requests: string[] = []
	await page.route(readingSites, (route) => {
		requests.push(route.request().url())
		return route.abort()
	})
	await page.goto('/?theme=west-lake-ten&lang=zh')
	const panel = page.locator('#theme-panel')
	const nav = panel.locator('.related-reading')
	await expect(nav).toHaveAccessibleName('延伸阅读')
	await expect(panel.getByRole('link', { name: '主题参考' })).toHaveAttribute(
		'href',
		/^https:\/\/wgly\.hangzhou\.gov\.cn\//,
	)
	await expect(nav.getByRole('link', { name: /苏轼/ })).toHaveAttribute(
		'href',
		'https://history.zhaoguhong.com/events/sudi/',
	)
	await expect(nav.getByRole('link', { name: /茶山/ })).toHaveAttribute(
		'href',
		'https://terraatlas.zhaoguhong.com/topics/china-provinces/#province-zhejiang',
	)
	await page.locator('.language-button:visible').click()
	await expect(nav).toHaveAccessibleName('Further reading')
	const links = nav.getByRole('link')
	await expect(links).toHaveCount(2)
	for (const link of await links.all()) {
		await expect(link).toContainText('in Chinese')
		await expect(link).toHaveAttribute('hreflang', 'zh-CN')
		await expect(link).toHaveAttribute('target', '_blank')
		await expect(link).toHaveAttribute('rel', /noreferrer/)
		await link.scrollIntoViewIfNeeded()
		await expect(link).toBeInViewport()
		expect(await link.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true)
	}
	expect(requests).toEqual([])
})

test('place reading only opens on request and keeps the current URL private', async ({ context, page }) => {
	const requests: { url: string; referer?: string }[] = []
	await context.route(readingSites, (route) => {
		const request = route.request()
		requests.push({ url: request.url(), referer: request.headers().referer })
		return route.fulfill({ contentType: 'text/html', body: '<title>Reading</title>' })
	})
	await page.goto('/?place=osm-w412705835&lang=en&q=private#personal')
	if (page.viewportSize()!.width < 600) await page.locator('.mobile-place-preview .primary-button').click()
	const nav = page.locator('.area-detail .related-reading')
	await expect(nav.getByRole('link', { name: /Chengdu Plain/ })).toHaveAttribute(
		'href',
		'https://terraatlas.zhaoguhong.com/topics/china-provinces/#province-sichuan',
	)
	const history = nav.getByRole('link', { name: /Li Bing/ })
	await history.scrollIntoViewIfNeeded()
	expect(requests).toEqual([])
	const opened = context.waitForEvent('page')
	await history.click()
	const article = await opened
	await expect(article).toHaveTitle('Reading')
	expect(requests).toEqual([{ url: 'https://history.zhaoguhong.com/events/dujiangyan/', referer: undefined }])
	await article.close()
	await page.goto('/?place=osm-n868712336&fromTheme=qingcheng-dujiangyan&fromMember=osm-n868712336&lang=en')
	await expect(page.locator('.area-detail .theme-context-links')).toBeVisible()
	await expect(nav).toHaveCount(0)
})
