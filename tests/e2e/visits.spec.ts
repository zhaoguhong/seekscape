import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'

test.beforeEach(async ({ page }) => {
  await page.route('https://tiles.openfreemap.org/**', route => {
    if (route.request().url().endsWith('/styles/liberty')) return route.fulfill({ json: {
      version: 8, glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
      sources: {}, layers: [{ id: 'background', type: 'background' }],
    } })
    return route.fulfill({ body: Buffer.alloc(0) })
  })
})

test('theme member opens in explorer and survives back and reload', async ({ page }) => {
  await page.goto('/')
  await page.locator('[data-theme="west-lake-ten"]').click()
  const member = page.locator('[data-member]').first()
  await member.locator('.atlas-row').click()
  await member.locator('a[href*="fromTheme"]').click()
  await expect(page.locator('.area-detail h2')).toBeVisible()
  await page.goBack()
  await expect(member.locator('.atlas-member-body')).toBeVisible()
  await page.reload()
  await expect(member.locator('.atlas-member-body')).toBeVisible()
})

test('search ranks exact destinations first', async ({ page }) => {
  await page.goto('/')
  const input = page.locator('input[type=search]:visible').first()
  for (const [name, id] of [['杭州西湖', 'west-lake'], ['苏州博物馆西馆', 'osm-r17918221']]) {
    await input.fill(name)
    await expect(page.locator('[data-search-place]').first()).toHaveAttribute('data-search-place', id)
  }
})

test('language and appearance persist', async ({ page }) => {
  await page.goto('/')
  await page.locator('.language-button:visible').click()
  await page.locator('.appearance-toggle:visible').click()
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await expect(page.locator('html')).toHaveAttribute('data-appearance', 'dark')
})

test('location denial offers regional browsing', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'geolocation', {
    value: { getCurrentPosition: (_: unknown, fail: (error: {code: number}) => void) => fail({ code: 1 }) },
  }))
  await page.goto('/?view=explore&lang=en')
  await page.locator('.nearby-map-tool').click()
  await page.getByRole('button', { name: 'Choose a region or city' }).click()
  await expect(page.locator('.explorer-panel select:visible').first()).toBeVisible()
})

test('legacy IDs and backup import open the same place', async ({ page }) => {
  await page.goto('/?place=west-lake')
  await expect(page.locator('.area-detail h2')).toContainText('西湖')
  await page.goto('/?view=saved')
  await page.locator('.saved-tools input[type=file]').setInputFiles({
    name: 'legacy.json', mimeType: 'application/json', buffer: Buffer.from('["west-lake"]'),
  })
  await expect(page.locator('[data-place-id="west-lake"]')).toBeVisible()
})

test('saved notes and lists round-trip through downloaded backup', async ({ page }) => {
  await page.goto('/?view=saved&lang=en')
  await page.locator('.saved-tools-manage > summary').click()
  await page.getByRole('textbox', { name: 'List name' }).fill('Weekend')
  await page.getByRole('button', { name: 'Create list' }).click()
  await page.goto('/?view=explore&region=zhejiang&city=杭州市&q=西湖&lang=en')
  const card = page.locator('[data-place-id="west-lake"]')
  await card.locator('..').locator('.card-save').click()
  await card.click()
  if (page.viewportSize()!.width < 600) await page.getByRole('button', { name: 'View details' }).click()
  await page.locator('.saved-place-editor textarea').fill('Meet at noon')
  await page.getByRole('checkbox', { name: 'Weekend' }).check()
  await page.goto('/?view=saved&lang=en')
  await page.locator('.saved-tools-manage > summary').click()
  const pending = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export backup' }).click()
  const download = await pending
  const contents = await readFile((await download.path())!)
  await page.evaluate(() => localStorage.clear())
  await page.reload()
  await page.locator('input[type=file]').setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: contents })
  await expect(page.locator('[data-place-id="west-lake"]')).toBeVisible()
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('seekscape:plans:v1')!).places['west-lake'].note)).toBe('Meet at noon')
  await expect(page.locator('.saved-collection-select')).toContainText('Weekend (1)')
})

test('theme and explorer switch ten times with one live map and shared favorites', async ({ page }) => {
  await page.goto('/?theme=west-lake-ten&lang=en')
  const member = page.locator('[data-member]').first()
  await member.locator('.atlas-row').click()
  await member.locator('button[aria-pressed=false]').click()
  const slug = await member.getAttribute('data-member')
  for (let i = 0; i < 10; i++) {
    const name = i % 2 === 0 ? 'Saved' : 'Themes'
    await page.locator('nav:visible').getByRole('link', { name, exact: true }).click()
    await expect(page.locator('nav:visible [aria-current=page]')).toHaveText(name)
    await expect(page.locator('.map-section:visible')).toHaveAttribute('data-map-status', 'ready')
    await expect(page.locator('canvas.maplibregl-canvas')).toHaveCount(1)
    if (name === 'Saved') await expect(page.locator('[data-place-id="' + slug + '"]')).toBeVisible()
  }
  await expect(member.locator('button[aria-pressed=true]')).toBeVisible()
})

test('static theme page and random discovery resolve to sourced member details', async ({ page, request }) => {
  const html = await (await request.get('/themes/west-lake-ten/')).text()
  expect(html).toMatch(/property="og:title" content="[^"]*西湖十景/)
  await page.goto('/themes/west-lake-ten/?lang=en')
  await expect(page.locator('[data-member]')).toHaveCount(10)
  await page.goto('/?lang=en')
  await page.getByRole('button', { name: 'Discover a random place' }).click()
  await expect(page.locator('[data-member] .atlas-member-body p').first()).toBeVisible()
})

test('place details expose representative maps only for verified coordinates', async ({ page }) => {
  await page.goto('/?place=west-lake&lang=en')
  const more = page.getByRole('button', { name: 'View details', exact: true })
  if (page.viewportSize()!.width < 600) await more.click()
  await page.locator('.place-map-links summary').click()
  await expect(page.locator('.place-map-links a', { hasText: 'Amap' })).toHaveAttribute('href', /coordinate=wgs84/)
  await expect(page.locator('.place-map-links a', { hasText: 'OpenStreetMap' })).toHaveAttribute('href', /openstreetmap.org/)
  await page.getByRole('button', { name: 'Copy coordinates' }).click()
  await expect(page.locator('.place-map-links [role=status]')).toBeVisible()
  await page.goto('/?place=wuling-mountains&lang=en')
  await expect(page.locator('.area-detail h2')).toBeAttached()
  await expect(page.locator('.place-map-links')).toHaveCount(0)
})

test('exports and prints selected places and shares a read-only list without private notes', async ({ page, browser }) => {
  await page.goto('/?view=saved&lang=en')
  const backup = { version: 1, favorites: ['west-lake'], plans: { version: 1,
    collections: [{ id: 'weekend', name: 'Weekend' }], places: { 'west-lake': { note: 'Private note', collectionIds: ['weekend'] } } } }
  await page.locator('input[type=file]').setInputFiles({ name: 'trip.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) })
  await page.locator('.saved-collection-select select').selectOption('weekend')
  await page.locator('.saved-tools-manage > summary').click()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export list' }).click()
  const file = JSON.parse(await readFile((await (await download).path())!, 'utf8'))
  expect(file.features.map((f: {id: string}) => f.id)).toEqual(['west-lake'])
  expect(file.features[0].properties.attribution).toContain('CC BY-SA')
  await page.evaluate(() => { window.print = () => {} })
  await page.getByRole('button', { name: 'Print list' }).click()
  await page.emulateMedia({ media: 'print' })
  await expect(page.locator('.travel-print')).toBeVisible()
  await expect(page.locator('.travel-print')).toContainText('Private note')
  await page.emulateMedia({ media: 'screen' })
  await page.locator('.share-list summary').click()
  await page.getByRole('button', { name: 'Copy share link' }).click()
  const field = page.locator('.share-list input[readonly]')
  await expect(field).toBeVisible()
  const shareURL = await field.inputValue()
  const guest = await browser.newPage()
  try {
    await guest.route('https://tiles.openfreemap.org/**', route => route.abort())
    await guest.goto(shareURL)
    const preview = guest.getByRole('dialog')
    await expect(preview).toContainText('West Lake')
    await expect(preview).not.toContainText('Private note')
    expect(await guest.evaluate(() => localStorage.getItem('seekscape:favorites:v1'))).toBeNull()
    await preview.getByRole('button', { name: 'Save to my lists' }).click()
    await expect(guest.locator('[data-place-id="west-lake"]')).toBeVisible()
    await expect(guest.locator('.saved-collection-select')).toContainText('Weekend (1)')
  } finally { await guest.close() }
})

test('visited places and a custom nearby radius survive reload', async ({ page }) => {
  await page.goto('/?place=west-lake&lang=en')
  if (page.viewportSize()!.width < 600) await page.getByRole('button', { name: 'View details', exact: true }).click()
  await page.getByRole('button', { name: 'Mark as visited' }).click()
  await page.locator('.explore-around').click()
  await page.getByLabel('Straight-line radius').selectOption('3')
  await expect.poll(() => page.evaluate(() => history.state?.seekscape?.snapshot?.nearbyView?.radius)).toBe(3)
  await page.reload()
  await expect(page.getByLabel('Straight-line radius')).toHaveValue('3')
  await page.goto('/?view=saved&lang=en')
  await page.locator('.footprints summary').click()
  await page.getByRole('button', { name: /Zhejiang.*Visited 1/ }).click()
  await expect(page.locator('.footprints li')).toHaveText('West Lake')
  expect(await page.evaluate(() => localStorage.getItem('seekscape:favorites:v1'))).toBeNull()
})

test('collection order is shared by the map, exported files and saved backup', async ({ page }) => {
  const ids = ['west-lake', 'wd-q243']
  const backup = { version: 1, favorites: ids, plans: { version: 1, collections: [{ name: 'Stops', id: 'stops' }],
    places: Object.fromEntries(ids.map(id => [id, { note: '', collectionIds: ['stops'] }])) } }
  await page.goto('/?view=saved&lang=en')
  await page.locator('input[type=file]').setInputFiles({ name: 'stops.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) })
  await page.locator('.saved-collection-select select').selectOption('stops')
  await page.locator('.collection-order summary').click()
  await page.getByRole('button', { name: 'Move up · Eiffel Tower' }).click()
  await expect(page.locator('.collection-order li').first()).toContainText('Eiffel Tower')
  await expect(page.locator('.collection-order li').last()).toContainText('km')
  await page.getByRole('button', { name: 'Show connections on map' }).click()
  await expect(page.locator('.collection-order button[aria-pressed]')).toHaveAttribute('aria-pressed', 'true')
  await page.reload()
  const resultsTab = page.locator('button[aria-controls="place-results"]:visible')
  if (page.viewportSize()!.width < 600) {
    await resultsTab.waitFor()
    if (await resultsTab.getAttribute('aria-expanded') !== 'true') await resultsTab.click()
  }
  await expect(page.locator('.saved-collection-select select')).toHaveValue('stops')
  await page.locator('.collection-order summary').click()
  await expect(page.locator('.collection-order li').first()).toContainText('Eiffel Tower')
  await page.locator('.saved-tools-manage > summary').click()
  const downloading = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export list' }).click()
  const file = JSON.parse(await readFile((await (await downloading).path())!, 'utf8'))
  expect(file.features.map((f: {id: string}) => f.id)).toEqual(['wd-q243', 'west-lake'])
})
