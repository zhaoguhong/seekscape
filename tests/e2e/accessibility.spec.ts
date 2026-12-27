import { test, expect } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'

test('theme, saved and search screens meet automated accessibility checks in both modes', async ({ page }) => {
  test.setTimeout(90_000)
  await page.route('https://tiles.openfreemap.org/**', route => route.fulfill({ json: {
    version: 8, sources: {}, layers: [{ id: 'background', type: 'background' }],
  } }))
  for (const query of ['?lang=en', '?view=saved&lang=en', '?q=杭州西湖&region=zhejiang&city=杭州市&lang=en']) {
    await page.goto('/' + query)
    // Contrast is measured against the settled palette of each appearance.
    await page.addStyleTag({ content: '*, *::before, *::after { transition: none !important }' })
    await page.locator('.map-section').waitFor()
    if (query.includes('city')) await page.locator('[data-place-id="west-lake"]').waitFor()
    for (const mode of ['light', 'dark']) {
      if (await page.locator('html').getAttribute('data-appearance') !== mode) await page.locator('.appearance-toggle:visible').click()
      await expect(page.locator('html')).toHaveAttribute('data-appearance', mode)
      const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()
      expect(result.violations.map(v => [v.id, v.nodes.map(n => n.target)]), query + ' ' + mode).toEqual([])
    }
  }
})

test('place details keep readable notices and the visible name of the save button', async ({ page }) => {
  await page.route('https://tiles.openfreemap.org/**', route => route.fulfill({ status: 503 }))
  await page.goto('/?lang=zh&place=wikivoyage-hainan-planning-exhibition-hall')
  await page.addStyleTag({ content: '*, *::before, *::after { transition: none !important }' })
  if (page.viewportSize()!.width < 600) await page.locator('.mobile-place-preview .primary-button').click()
  const save = page.locator('.detail-actions .primary-button')
  await expect(save).toHaveAccessibleName('加入想去')
  await expect(save).toHaveAccessibleDescription('海南省规划展览馆')
  await save.click()
  await expect(save).toHaveAccessibleName('已加入想去')
  await expect(save).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.area-detail .link-fallback')).toBeAttached()
  for (const mode of ['light', 'dark']) {
    if (await page.locator('html').getAttribute('data-appearance') !== mode) await page.locator('.appearance-toggle:visible').click()
    await expect(page.locator('html')).toHaveAttribute('data-appearance', mode)
    const result = await new AxeBuilder({ page }).include('.area-detail')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()
    expect(result.violations.map(v => [v.id, v.nodes.map(n => n.target)]), mode).toEqual([])
  }
})

test('a failed nationwide search has a readable retry notice and keeps the original query', async ({ page, isMobile }) => {
  test.setTimeout(65_000)
  await page.route('https://tiles.openfreemap.org/**', route => route.fulfill({ status: 503 }))
  const index = '**/data/osm-index.json*'
  await page.route(index, route => route.fulfill({ status: 503 }))
  await page.goto('/?view=explore&q=看海&lang=zh')
  await page.addStyleTag({ content: '*, *::before, *::after { transition: none !important }' })
  const sheet = page.locator('button[aria-controls=place-results]')
  if (isMobile && await sheet.getAttribute('aria-expanded') !== 'true') await sheet.click()
  await page.locator('.narrow-tools .outings-all').click()
  const retry = page.locator('.catalog-notice').getByRole('button', { name: '重新加载' })
  await expect(retry).toBeVisible()
  for (const mode of ['light', 'dark']) {
    if (await page.locator('html').getAttribute('data-appearance') !== mode) await page.locator('.appearance-toggle:visible').click()
    await expect(page.locator('html')).toHaveAttribute('data-appearance', mode)
    const result = await new AxeBuilder({ page }).include('.catalog-notice').withRules(['color-contrast']).analyze()
    expect(result.violations, mode).toEqual([])
  }
  await page.unroute(index)
  await retry.click()
  await expect(page.locator('.results-heading h2 span')).toHaveText('375', { timeout: 35_000 })
  await expect(page.locator('input[type=search]:visible').first()).toHaveValue('看海')
  await expect(retry).toHaveCount(0)
})
