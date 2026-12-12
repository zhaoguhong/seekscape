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
