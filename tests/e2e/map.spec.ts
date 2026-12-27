import { expect, test, type Page } from '@playwright/test'

const style = {
  version: 8, glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
  sources: {}, layers: [{ id: 'background', type: 'background' }],
}
const styleUrl = 'https://tiles.openfreemap.org/styles/liberty'

test.beforeEach(async ({ page }) => {
  await page.route('https://tiles.openfreemap.org/**', route => route.request().url() === styleUrl
    ? route.fulfill({ json: style }) : route.fulfill({ body: Buffer.alloc(0) }))
})

test('the map worker decodes a vector tile and the renderer paints it', async ({ page }) => {
  // Synthetic MVT layer "fixture" with one square covering [0, 4096] on both axes.
  const tile = Buffer.from('GiR4AQoHZml4dHVyZSiAIBIUEgAYAyIOCQAAGoBAAACAQP8/AA8=', 'base64')
  await page.route(styleUrl, route => route.fulfill({ json: {
    ...style,
    sources: { test: { type: 'vector', tiles: ['https://tiles.openfreemap.org/test/{z}/{x}/{y}.pbf'], maxzoom: 5 } },
    layers: [...style.layers, { id: 'fixture', type: 'fill', source: 'test', 'source-layer': 'fixture',
      paint: { 'fill-color': '#ee1155' } }],
  } }))
  await page.route('https://tiles.openfreemap.org/test/**', route => route.fulfill({ body: tile }))
  await page.goto('/?view=saved&lang=en')
  await expect(page.locator('[data-map-status="ready"]')).toBeVisible()
  // A loaded background alone would not exercise decoding or the fill shader.
  await expect.poll(async () => {
    const png = await page.screenshot()
    return page.evaluate(async url => {
      const image = new Image()
      image.src = url
      await image.decode()
      const context = document.createElement('canvas').getContext('2d')!
      context.drawImage(image, 0, 0, 80, 60)
      const pixels = context.getImageData(0, 0, 80, 60).data
      let filled = 0
      for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i] > 220 && pixels[i + 1] < 40 && Math.abs(pixels[i + 2] - 85) < 20) filled++
      }
      return filled
    }, 'data:image/png;base64,' + png.toString('base64'))
  }).toBeGreaterThan(100)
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

test('nearby results identify both sides of the Yellow River across the province boundary', async ({ page, context }) => {
  await context.grantPermissions(['geolocation'])
  await context.setGeolocation({ longitude: 110.445, latitude: 36.127, accuracy: 25 })
  await page.goto('/?view=explore&lang=zh&region=shaanxi')
  await expect(page.locator('.map-section')).toHaveAttribute('data-map-status', 'ready')
  const results = page.locator('button[aria-controls="place-results"]:visible')
  if (await results.count() && await results.getAttribute('aria-expanded') === 'true') await results.tap()
  await page.locator('.nearby-map-tool').click()
  await page.getByRole('button', { name: '查看附近全部地点' }).click()
  for (const [bank, city] of [['shaanxi', '延安市'], ['shanxi', '临汾市']]) {
    const card = page.locator('[data-place-id="hukou-waterfalls-' + bank + '-huang-he-hu-kou-pu-bu-lv"]')
    await expect(card).toContainText(city)
    await expect(card).toContainText('直线约')
  }
  expect(page.url()).not.toMatch(/110\.445|36\.127/)
})

test('nearby search keeps one side of a tile boundary usable while the other retries', async ({ page, context }) => {
  await context.grantPermissions(['geolocation'])
  await context.setGeolocation({ longitude: 120, latitude: 30.25, accuracy: 25 })
  let offline = true
  await page.route(/near-120-30\.json/, route => offline ? route.fulfill({ status: 503 }) : route.continue())
  await page.goto('/?view=explore&lang=zh&region=zhejiang&city=杭州市')
  await expect(page.locator('.map-section')).toHaveAttribute('data-map-status', 'ready')
  const results = page.locator('button[aria-controls="place-results"]:visible')
  if (await results.count() && await results.getAttribute('aria-expanded') === 'true') await results.tap()
  await page.locator('.nearby-map-tool').click()
  await page.getByRole('button', { name: '查看附近全部地点' }).click()
  const shell = page.locator('.app-shell')
  const label = page.locator('.results-heading h2 span')
  await expect(shell).toHaveAttribute('data-catalog-state', 'partial-error')
  await expect(label).toHaveText(/^[1-9][\d,]*\+$/)
  const partial = Number((await label.innerText()).replace(/[,\+]/g, ''))
  const card = page.locator('[data-place-id]').first()
  await expect(card).toContainText('直线约')
  const place = await card.getAttribute('data-place-id')
  offline = false
  await page.locator('.catalog-notice button').click()
  await expect(shell).toHaveAttribute('data-catalog-state', 'ready')
  await expect(page.locator('.catalog-notice')).toHaveCount(0)
  expect(Number((await label.innerText()).replaceAll(',', ''))).toBeGreaterThan(partial)
  await expect(page.locator('[data-place-id="' + place + '"]')).toHaveCount(1)
  expect(page.url()).not.toContain('30.25')
})

async function holdBasemapTiles(page: Page) {
  let release!: () => void
  const gate = new Promise<void>(resolve => { release = resolve })
  await page.route(styleUrl, route => route.fulfill({ json: {
    ...style,
    sources: { base: { type: 'vector', tiles: ['https://tiles.openfreemap.org/test/{z}/{x}/{y}.pbf'], maxzoom: 5 } },
    layers: [...style.layers, { id: 'fixture', type: 'fill', source: 'base', 'source-layer': 'fixture' }],
  } }))
  await page.route('https://tiles.openfreemap.org/test/**', async route => {
    await gate
    await route.fulfill({ body: Buffer.alloc(0) })
  })
  await page.clock.install()
  return release
}

test('delayed basemap tiles report progress without blocking theme markers and recover after a slow load', async ({ page }) => {
  const release = await holdBasemapTiles(page)
  await page.goto('/?theme=five-peaks&lang=zh')
  const map = page.locator('[data-map-status="ready"]')
  const notice = map.locator('.map-network')
  await expect(notice).toContainText('正在加载底图')
  await expect(notice).toBeInViewport()
  await expect(notice).toHaveCSS('pointer-events', 'none')
  await page.locator('[data-member="mount-tai"] .atlas-row').click()
  await expect(page).toHaveURL(/member=mount-tai/)
  await page.clock.fastForward(20_000)
  await expect(notice).toContainText('底图加载超时')
  await expect(notice.getByRole('button')).toBeInViewport()
  const box = (await notice.boundingBox())!
  const fit = (await page.locator('.atlas-fit').boundingBox())!
  const canvas = (await map.locator('.map-canvas').boundingBox())!
  expect(box.x + box.width).toBeLessThan(fit.x)
  expect(box.y + box.height).toBeLessThan(canvas.y + 84)
  release()
  await expect(notice).toHaveCount(0)
  await expect(map.locator('.map-context')).toContainText('五岳')
  await expect(page.locator('[data-member="mount-tai"] .atlas-member-body')).toBeVisible()
})

test('leaving a pending basemap keeps search usable and late tiles cannot change the new map', async ({ page, isMobile }) => {
  const release = await holdBasemapTiles(page)
  await page.goto('/?theme=five-peaks&lang=en')
  await expect(page.locator('.map-network')).toContainText('Loading basemap')
  await page.locator('.atlas-back').click()
  const input = page.locator('.atlas-search input')
  await input.fill('西湖十景')
  await expect(page.locator('[data-theme="west-lake-ten"]')).toBeVisible()
  await page.unroute(styleUrl)
  await page.getByRole('link', { name: 'Saved', exact: true }).click()
  await expect(page).toHaveURL(/view=saved/)
  const map = page.locator('[data-map-status="ready"]')
  await expect(map.locator('.map-layers')).toBeVisible()
  release()
  await page.clock.fastForward(20_000)
  await expect(map.locator('.map-network')).toHaveCount(0)
  // Empty saved lists initially cover the zoom controls on phones.
  if (isMobile) await page.getByRole('button', { name: 'Hide', exact: true }).click()
  const canvas = map.locator('.map-canvas')
  const zoom = await canvas.getAttribute('data-map-zoom')
  await map.getByRole('button', { name: 'Zoom in' }).click()
  await expect(canvas).not.toHaveAttribute('data-map-zoom', zoom!)
})
