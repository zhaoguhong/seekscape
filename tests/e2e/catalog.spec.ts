import { expect, test } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.route('https://tiles.openfreemap.org/**', route => route.fulfill({ status: 503 }))
})

test('joined spellings, international locations and full street or museum names select the intended place', async ({ page }) => {
  await page.goto('/')
  const input = page.locator('input[type=search]:visible').first()
  for (const [term, slug] of [
    ['hangzhouxihu', 'osm-r2308774'], ['Paris', 'wd-q243'], ['法国', 'wd-q243'],
    ['南京路步行街', 'osm-w27041875'], ['吉林省博物院', 'osm-w235016362'],
  ]) {
    await input.fill(term)
    await expect(page.locator('[data-search-place]').first()).toHaveAttribute('data-search-place', slug)
  }
})

test('national and unrelated city failures leave the local search result available', async ({ page }) => {
  let blocked = false
  await page.route('**/data/local/v2/shanghai-*.json*', route => {
    blocked = true
    return route.fulfill({ status: 503 })
  })
  await page.route('**/data/catalog-seed.json*', route => route.fulfill({ status: 503 }))
  await page.goto('/?view=explore&q=杭州西湖')
  await expect(page.locator('.app-shell')).toHaveAttribute('data-catalog-state', 'partial-error')
  await expect(page.locator('[data-place-id]').first()).toHaveAttribute('data-place-id', 'west-lake')
  await expect.poll(() => blocked).toBe(true)
})

test('a saved city-less ID is searchable by its verified city and the new bilingual copy is credited', async ({ page }) => {
  await page.goto('/?region=taiwan&city=高雄市&q=历史博物馆&lang=zh')
  const museum = page.locator('[data-place-id="osm-w203122000"]')
  await expect(museum).toContainText('高雄')
  await museum.click()
  if (page.viewportSize()!.width < 600) await page.locator('.mobile-place-preview .primary-button').click()
  await expect(page.locator('.area-detail .place-description[lang=zh]')).toContainText('盐埕区')
  await expect(page.locator('.place-description[lang=zh] a[href*="en.wikipedia.org"][href*="oldid"]')).toBeVisible()
})

test('the Jinan profile keeps its exact source revision and language when opened from a saved ID', async ({ page }) => {
  await page.goto('/?place=osm-w39517928&lang=zh')
  if (page.viewportSize()!.width < 600) await page.locator('.mobile-place-preview .primary-button').click()
  for (const [lang, text] of [['zh', '济南千佛山'], ['en', 'Qianfo Mountain']]) {
    if (lang === 'en') await page.locator('.language-button:visible').click()
    const description = page.locator(`.area-detail .place-description[lang="${lang}"]`)
    await expect(description).toContainText(text)
    await expect(description.locator('a[href="https://en.wikivoyage.org/w/index.php?oldid=5405851"]')).toBeVisible()
    await expect(description.getByRole('link', { name: 'CC BY-SA 4.0' })).toBeVisible()
    if (lang === 'zh') await expect(description).toContainText('译写 Seekscape')
  }
})

test('the original Daming Mountain ID opens without a site rating or directions to a disputed point', async ({ page }) => {
  await page.goto('/?place=osm-n4171015213&lang=zh')
  if (page.viewportSize()!.width < 600) {
    const preview = page.locator('.mobile-place-preview')
    await expect(preview.locator('.preview-caution')).toHaveText('地图位置待核实。')
    await expect(preview.locator('.area-grade')).toHaveCount(0)
    await preview.locator('.primary-button').click()
  }
  const detail = page.locator('.area-detail')
  await expect(detail.locator('h2')).toHaveText('大明山风景区')
  await expect(page).toHaveURL(/[?&]place=osm-n4171015213(?:&|$)/)
  await expect(detail.getByRole('paragraph').filter({ hasText: /^地图位置待核实。$/ })).toBeVisible()
  await detail.locator('.detail-source-record summary').click()
  await expect(detail.locator('.coordinate-value')).toHaveText('地图位置待核实。')
  await expect(detail).toContainText('未收录 A 级评级')
  await expect(detail).not.toContainText('4A')
  await expect(detail.locator('.place-map-links, .explore-around')).toHaveCount(0)
})

test('rebuild after a corrupt third IndexedDB chunk without clearing personal data', async ({ page }) => {
  test.setTimeout(90_000)
  await page.goto('/?view=explore&q=___')
  const shell = page.locator('.app-shell')
  await expect(shell).toHaveAttribute('data-catalog-state', 'ready', { timeout: 35_000 })
  await page.evaluate(() => localStorage.setItem('seekscape:favorites:v1', '["west-lake"]'))
  const cache = (corrupt: boolean) => page.evaluate(change => new Promise<boolean>((resolve, reject) => {
    const request = indexedDB.open('seekscape:catalog-cache')
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const db = request.result
      if (!db.objectStoreNames.contains('catalog')) { db.close(); resolve(false); return }
      const tx = db.transaction('catalog', change ? 'readwrite' : 'readonly')
      const store = tx.objectStore('catalog')
      // The first two batches have already been staged when this one fails.
      // A static-file retry must discard those rows before rebuilding.
      const data = store.get(2)
      let valid = false
      data.onsuccess = () => {
        valid = typeof data.result?.[0]?.city_zh === 'string'
        if (change && valid) {
          delete data.result[0].city_zh
          store.put(data.result, 2)
        }
      }
      tx.oncomplete = () => { db.close(); resolve(valid) }
      tx.onabort = () => { db.close(); reject(tx.error) }
    }
  }), corrupt)
  await expect.poll(() => cache(true)).toBe(true)
  expect(await cache(false)).toBe(false)
  await page.reload()
  await expect(shell).toHaveAttribute('data-catalog-state', 'ready', { timeout: 35_000 })
  await expect.poll(() => cache(false)).toBe(true)
  expect(await page.evaluate(() => localStorage.getItem('seekscape:favorites:v1'))).toBe('["west-lake"]')
})
