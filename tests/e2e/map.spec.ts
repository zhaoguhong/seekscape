import { expect, test } from '@playwright/test'

const style = {
  version: 8, glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
  sources: {}, layers: [{ id: 'background', type: 'background' }],
}
const styleUrl = 'https://tiles.openfreemap.org/styles/liberty'

test.beforeEach(async ({ page }) => {
  await page.route('https://tiles.openfreemap.org/**', route => route.request().url() === styleUrl
    ? route.fulfill({ json: style }) : route.fulfill({ body: Buffer.alloc(0) }))
})

test('a missing map module leaves both the theme directory and place search usable', async ({ page }) => {
  await page.route(/\/TravelMap(?:-[\w-]+\.js|\.tsx)(?:\?.*)?$/, route => route.abort())
  await page.goto('/?theme=west-lake-ten&lang=en')
  await expect(page.locator('.map-status')).toContainText('Reload page')
  await expect(page.locator('[data-member]')).toHaveCount(10)
  await page.locator('[data-member] .atlas-row').first().click()
  await expect(page.locator('.atlas-member-body')).toBeVisible()

  await page.goto('/?view=explore&region=zhejiang&city=杭州市&lang=en')
  await expect(page.locator('.map-status')).toContainText('Reload page')
  await page.locator('input[type=search]:visible').first().fill('杭州西湖')
  const lake = page.locator('[data-place-id="west-lake"]')
  const save = lake.locator('..').locator('.card-save')
  await save.click()
  await expect(save).toHaveAttribute('aria-pressed', 'true')
  await lake.click()
  await expect(page.locator('.mobile-place-preview h2:visible, .area-detail h2:visible')).toContainText('West Lake')
  await expect(page.locator('.app-recovery')).toHaveCount(0)
})

test('style retry preserves details and Escape closes only the open map menu', async ({ page }) => {
  await page.route(styleUrl, route => route.fulfill({ status: 503 }))
  await page.goto('/?place=west-lake&lang=en')
  const map = page.locator('.map-section')
  const heading = page.locator('.mobile-place-preview h2:visible, .area-detail h2:visible')
  await expect(map).toHaveAttribute('data-map-status', 'error')
  await expect(heading).toContainText('West Lake')
  await page.unroute(styleUrl)
  await map.getByRole('button', { name: 'Reload map' }).click()
  await expect(map).toHaveAttribute('data-map-status', 'ready')
  await map.locator('.map-layers summary').click()
  await map.locator('.map-display-switch button').first().press('Escape')
  await expect(map.locator('.map-layers summary')).toBeFocused()
  await expect(map.locator('.map-display-switch')).toBeHidden()
  await expect(heading).toContainText('West Lake')
  await expect(page).toHaveURL(/place=west-lake/)
})

test('missing vector tiles and offline mode keep map controls and the camera available', async ({ page, context }) => {
  await page.route('https://tiles.openfreemap.org/missing/**', route => route.fulfill({ status: 503 }))
  await page.route(styleUrl, route => route.fulfill({ json: {
    ...style, sources: { base: { type: 'vector', tiles: ['https://tiles.openfreemap.org/missing/{z}/{x}/{y}.pbf'] } },
    layers: [...style.layers, { type: 'line', id: 'roads', source: 'base', 'source-layer': 'roads' }],
  } }))
  await page.goto('/?theme=west-lake-ten&lang=en')
  const map = page.locator('.map-section')
  await expect(map.locator('.map-network')).toContainText('Parts of the map')
  const zoom = map.getByRole('button', { name: 'Zoom out' })
  const canvas = map.locator('.map-canvas')
  const initialZoom = await canvas.getAttribute('data-map-zoom')
  await zoom.click()
  await expect(canvas).not.toHaveAttribute('data-map-zoom', initialZoom!)
  const changedZoom = await canvas.getAttribute('data-map-zoom')
  await page.unroute(styleUrl)
  await map.locator('.map-network button').click()
  await expect(map).toHaveAttribute('data-map-status', 'ready')
  await expect(map.locator('.map-network')).toHaveCount(0)
  await expect(canvas).toHaveAttribute('data-map-zoom', changedZoom!)
  await context.setOffline(true)
  await expect(map.locator('.map-network')).toContainText('Offline')
  await expect(zoom).toBeEnabled()
  await context.setOffline(false)
  await expect(map.locator('.map-network')).toHaveCount(0)
})

test('a restored WebGL context re-enables viewport filtering without losing the list', async ({ page }) => {
  await page.goto('/?view=explore&region=jiangsu&city=苏州市&lang=en')
  const map = page.locator('.map-section')
  const filter = page.locator('.viewport-filter input')
  const first = page.locator('[data-place-id]').first()
  await expect(first).toBeVisible()
  await expect(filter).toBeEnabled()
  const canvas = map.locator('canvas.maplibregl-canvas')
  const extension = await canvas.evaluateHandle((element: HTMLCanvasElement) => {
    const ext = element.getContext('webgl2')?.getExtension('WEBGL_lose_context')
    if (!ext) throw new Error('WebGL context loss simulation is unavailable')
    ext.loseContext()
    return ext
  })
  await expect(map).toHaveAttribute('data-map-status', 'error')
  await expect(first).toBeVisible()
  await expect(filter).toBeDisabled()
  await extension.evaluate(ext => ext.restoreContext())
  await expect(map).toHaveAttribute('data-map-status', 'ready')
  await expect(canvas).toHaveCount(1)
  await expect(filter).toBeEnabled()
  await expect(first).toBeVisible()
})

test('location is requested once on demand and its coordinates stay out of the URL', async ({ page, context }) => {
  await context.grantPermissions(['geolocation'])
  await context.setGeolocation({ longitude: 120.1442, latitude: 30.2468, accuracy: 45 })
  let calls = 0
  await page.exposeFunction('recordRequest', () => { calls++ })
  await page.addInitScript(() => {
    const original = navigator.geolocation.getCurrentPosition.bind(navigator.geolocation)
    navigator.geolocation.getCurrentPosition = (...args) => {
      void (window as Window & { recordRequest?: () => void }).recordRequest?.()
      original(...args)
    }
  })
  await page.goto('/?view=explore&lang=en')
  await expect(page.locator('.map-section')).toHaveAttribute('data-map-status', 'ready')
  expect(calls).toBe(0)
  await page.locator('.nearby-map-tool').click()
  await expect(page.locator('.user-location-dot')).toHaveCount(1)
  await expect(page.locator('.nearby-options')).toBeVisible()
  await expect(page.locator('[data-place-id]').first()).toBeVisible()
  expect(calls).toBe(1)
  expect(page.url()).not.toMatch(/120\.1442|30\.2468/)
})

test('portrait maps and bottom sheets work in WebViews without range queries or :has()', async ({ page }) => {
  await page.setViewportSize({ width: 376, height: 710 })
  await page.route('**/*.css', async route => {
    const response = await route.fetch()
    // Simulate the rules an older engine drops, even when the test browser is current.
    const body = (await response.text()).replace(/@media[^{]*[<>][^{]*\{/gi, '@media not all{')
      .replaceAll(':has(', ':unsupported-has(')
    await route.fulfill({ response, body })
  })
  await page.goto('/?theme=west-lake-ten&lang=zh')
  await expect(page.locator('.atlas-map')).toHaveCSS('width', '376px')
  await expect(page.locator('.atlas-panel .sheet-grabber')).toBeInViewport()
  await expect(page.locator('.atlas-map .panel-edge')).toBeHidden()

  await page.goto('/?view=explore&lang=zh')
  await page.locator('button[aria-controls="place-filters"]').click()
  await expect(page.locator('.filter-row .region-select select')).toBeInViewport({ ratio: 0.95 })
  await page.goto('/?place=west-lake&lang=zh')
  const expand = page.locator('.mobile-place-preview .primary-button')
  await expect(expand).toBeInViewport({ ratio: 0.95 })
  await expand.click()
  await expect(page.locator('.area-detail h2')).toBeInViewport()
})
