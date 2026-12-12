import { expect, test } from '@playwright/test'

test('theme text fills an empty detail without repeating an attributed introduction', async ({ page }) => {
  await page.route('https://tiles.openfreemap.org/**', route => route.abort())
  const detail = page.locator('.area-detail')
  const mobile = page.viewportSize()!.width < 600
  await page.goto('/?place=osm-n1468743791&lang=zh')
  if (mobile) await page.locator('.mobile-place-preview .primary-button').click()
  await expect(detail.locator('.theme-context p')).toBeVisible()
  await expect(detail.locator('.theme-context')).toHaveCount(1)
  await expect(detail.locator('.detail-note', { hasText: '暂无中文游玩简介' })).toHaveCount(0)

  await page.goto('/?place=wd-q243&lang=en')
  if (mobile) await page.locator('.mobile-place-preview .primary-button').click()
  const source = detail.locator('.place-description a[href*="toureiffel.paris"]')
  await expect(detail.locator('.theme-context-links')).toBeVisible()
  await expect(source).toBeVisible()
  await expect(detail.locator('.theme-context p')).toHaveCount(0)
  await page.locator('.language-button:visible').click()
  await expect(detail.locator('.place-description[lang=zh]')).toBeVisible()
  await expect(source).toBeVisible()
  await expect(detail.locator('.theme-context p')).toHaveCount(0)
})
