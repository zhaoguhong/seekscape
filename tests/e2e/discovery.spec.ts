import { expect, test, type Page } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.route('https://tiles.openfreemap.org/**', route => route.fulfill({ json: {
    version: 8, sources: {}, layers: [{ id: 'background', type: 'background' }],
  } }))
})

async function showFilters(page: Page) {
  const control = page.locator('button[aria-controls="place-filters"]:visible, .desktop-filters-toggle:visible')
  if (await control.getAttribute('aria-expanded') !== 'true') await control.click()
}
async function showResults(page: Page) {
  const tab = page.locator('button[aria-controls="place-results"]')
  if (await tab.isVisible() && await tab.getAttribute('aria-expanded') !== 'true') await tab.click()
}

test('combine region, city, category, level and grade, then reload', async ({ page }) => {
  await page.goto('/?view=explore&lang=zh')
  await showFilters(page)
  await page.locator('.filter-row .region-select select').selectOption('zhejiang')
  await page.locator('.city-filter-row select').selectOption('杭州市')
  await page.locator('.category-select select').selectOption('water')
  await page.locator('.rating-select select').selectOption('5A')
  if (!await page.locator('.scope-select select').isVisible()) await page.locator('.more-filters-button').click()
  await page.locator('.scope-select select').selectOption('site')
  await showResults(page)
  const westLake = page.locator('[data-place-id="west-lake"]')
  await expect(westLake).toBeVisible()
  await expect.poll(() => Object.fromEntries(new URL(page.url()).searchParams)).toMatchObject({
    region: 'zhejiang', city: '杭州市', type: 'water', grade: '5A', scope: 'site',
  })
  await page.reload()
  await showResults(page)
  await expect(westLake).toBeVisible()
  await expect(page.locator('.active-filters button')).toHaveCount(5)
})

test('switch discovery depth and restore the map camera, second page, scroll and focus', async ({ page }) => {
  await page.goto('/?view=explore&region=zhejiang&city=杭州市&outings=all&lang=zh')
  await expect(page.locator('.app-shell')).toHaveAttribute('data-catalog-state', 'ready')
  const count = page.locator('.results-heading h2 span')
  const travel = await count.textContent()
  await showFilters(page)
  await page.locator('.discovery-switch button').last().click()
  await showResults(page)
  await expect(count).not.toHaveText(travel!)
  await showFilters(page)
  await page.locator('.discovery-switch button').first().click()
  await showResults(page)
  await expect(count).toHaveText(travel!)
  const listTab = page.locator('button[aria-controls="place-results"]')
  if (await listTab.isVisible()) await listTab.click()
  const map = page.locator('.map-canvas')
  await expect(map).toHaveAttribute('data-map-zoom', /\d/)
  const zoom = await map.getAttribute('data-map-zoom')
  await page.locator('.map-tools .map-tool').first().click()
  await expect(map).not.toHaveAttribute('data-map-zoom', zoom!)
  await page.locator('.map-search-view').click()
  await page.locator('.load-more').click()
  const card = page.locator('[data-place-id]').nth(38)
  await card.scrollIntoViewIfNeeded()
  await card.focus()
  const slug = await card.getAttribute('data-place-id')
  const position = () => page.locator('.results-scroll').evaluate(el => el.scrollTop)
  const offset = await position()
  expect(offset).toBeGreaterThan(0)
  const camera = () => map.evaluate(el => [el.dataset.mapCenter, el.dataset.mapZoom])
  const view = await camera()
  await card.click()
  const expand = page.locator('.mobile-place-preview .primary-button')
  if (page.viewportSize()!.width < 600) await expand.click()
  await expect(page.locator('.area-detail h2')).toBeVisible()
  await page.goBack()
  await expect.poll(camera).toEqual(view)
  await expect(page.locator('[data-place-id="' + slug + '"]')).toBeFocused()
  await expect.poll(async () => Math.abs(await position() - offset)).toBeLessThan(3)
  await expect(card).toHaveAttribute('data-place-id', slug!)
})

test('keyboard can return to the chosen theme and search a traditional name', async ({ page }) => {
  await page.goto('/?lang=zh')
  const topic = page.locator('[data-theme="west-lake-ten"]')
  await topic.click()
  await page.locator('.atlas-back').click()
  await expect(topic).toBeFocused()
  await page.keyboard.press('/')
  const input = page.locator('.atlas-search input')
  await expect(input).toBeFocused()
  await input.fill('蘇州博物館西館')
  const suggestion = page.locator('[data-search-place]').first()
  await expect(suggestion).toHaveAttribute('data-search-place', 'osm-r17918221')
  await input.press('ArrowDown')
  await expect(suggestion).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.locator('.area-detail h2')).toContainText('苏州博物馆西馆')
})

test('English shortcuts and first theme fit narrow, rotated and tablet views', async ({ page }) => {
  await page.goto('/?lang=en')
  for (const [width, height] of [[320, 568], [844, 390], [768, 1024]]) {
    await page.setViewportSize({ width, height })
    await expect(page.locator('[data-theme]').first()).toBeInViewport()
    await expect(page.locator('.atlas-shortcuts > *').last()).toBeInViewport({ ratio: 0.98 })
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
  }
})
