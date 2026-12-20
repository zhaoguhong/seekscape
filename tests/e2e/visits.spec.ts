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

test('old Ligang and Xizaikou links have their reviewed coordinates and separate identity evidence', async ({ page }) => {
  for (const [id, coordinates, source, identity] of [
    ['overture-0d8b2392-cd2a-4042-88d7-4a98c406550e', '22.012501, 120.8777313', 'node/2066548966', 'www.taiwan.nps.gov.tw'],
    ['overture-d4940321-dfbb-48d3-837e-8f4ef6727f15', '22.785458, 120.4940909', 'way/750961253', 'yingtingshih.com'],
  ]) {
    await page.goto('/?place=' + id + '&lang=zh')
    if (page.viewportSize()!.width < 600) await page.locator('.mobile-place-preview .primary-button').click()
    await page.locator('.place-map-links summary').click()
    await expect(page.locator('.place-map-links code')).toHaveText(coordinates)
    const facts = page.locator('.detail-source-record')
    await facts.locator('summary').click()
    await expect(facts.locator('a[href="https://www.openstreetmap.org/' + source + '"]')).toBeVisible()
    await expect(facts.locator('a[href^="https://' + identity + '/"]')).toBeVisible()
  }
  await page.getByRole('button', { name: '查看同一地点的主条目' }).click()
  await expect(page).toHaveURL(/[?&]place=osm-w750961253(?:&|$)/)
  await expect(page.locator('.area-detail h2')).toHaveText('阿里港河堤公园')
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
  for (const [slug, latitude, longitude] of [['wuling-mountains', '29.49684', '107.567556'], ['hongze-lake', '33.2474', '118.32896']]) {
    await page.goto('/?place=' + slug + '&lang=en')
    if (page.viewportSize()!.width < 600) await more.click()
    await page.locator('.place-map-links summary').click()
    await expect(page.locator('.place-map-links code')).toHaveText(latitude + ', ' + longitude)
    await expect(page.locator('.place-map-links a', { hasText: 'OpenStreetMap' })).toHaveAttribute('href', new RegExp(latitude + '.*' + longitude))
  }
  await page.goto('/?place=funiu-mountains&lang=en')
  if (page.viewportSize()!.width < 600) await more.click()
  await expect(page.locator('.area-detail .detail-note').filter({ hasText: '46 km apart' })).toBeVisible()
  await expect(page.locator('.place-map-links')).toHaveCount(0)
  await page.getByRole('button', { name: 'Xixia Dinosaur Relics Park', exact: true }).click()
  await expect(page).toHaveURL(/[?&]place=osm-w1222536690(?:&|$)/)
  await expect(page.locator('.area-detail h2')).toHaveText('Xixia Dinosaur Relics Park')
  await expect(page.locator('.area-detail .area-grade')).toHaveCount(0)
  await expect(page.locator('.place-map-links')).toBeAttached()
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
  expect(file.features[0].properties).not.toHaveProperty('note')
  expect(JSON.stringify(file)).not.toContain('Private note')
  await page.evaluate(() => { window.print = () => {} })
  await page.getByRole('button', { name: 'Print list' }).click()
  await page.emulateMedia({ media: 'print' })
  await expect(page.locator('.travel-print')).toBeVisible()
  await expect(page.locator('.travel-print')).not.toContainText('Private note')
  await page.emulateMedia({ media: 'screen' })
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')))
  await expect(page.locator('.travel-print')).toHaveCount(0)
  const include = page.locator('.export-notes input')
  await include.check()
  await page.getByRole('button', { name: 'Print list' }).click()
  await expect(include).not.toBeChecked()
  await page.emulateMedia({ media: 'print' })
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

const municipalExamples = [
  ['beijing', '北京市', '安定门', 'geonames-1818103'],
  ['tianjin', '天津市', '滨海航母主题公园', 'overture-b1a6a737-121c-4d28-bc7f-355e31d92c7e'],
  ['shanghai', '上海市', '上海自然博物馆', 'wd-q1312291'],
  ['chongqing', '重庆市', '白居寺长江大桥', 'overture-f38b7b28-57f6-4ed2-940f-ed5f14ab4c02'],
]

test('city selectors include the newly verified places in all four municipalities', async ({ page }) => {
  const mobile = page.viewportSize()!.width < 600
  for (const [region, city, name, slug] of municipalExamples) {
    await page.goto('/?' + new URLSearchParams({ view: 'explore', region, q: name, lang: 'zh' }))
    const filters = mobile ? page.locator('button[aria-controls="place-filters"]') : page.locator('.desktop-filters-toggle')
    if (await filters.getAttribute('aria-expanded') !== 'true') await filters.click()
    const selector = page.getByLabel('按城市筛选')
    await selector.selectOption(city)
    if (mobile) await page.locator('button[aria-controls="place-results"]').click()
    await expect(page.locator('[data-place-id="' + slug + '"]').first()).toBeVisible()
    await expect.poll(() => new URL(page.url()).searchParams.get('city')).toBe(city)
  }
})

test('previously saved municipal IDs, notes and lists open after the city migration', async ({ page }) => {
  const ids = [...municipalExamples.map(example => example[3]), 'geonames-2035514']
  const plans = { version: 1, collections: [{ id: 'pre-change', name: '旧收藏' }],
    places: Object.fromEntries(ids.map(id => [id, { note: '原备注 ' + id, collectionIds: ['pre-change'] }])) }
  await page.addInitScript(({ ids, plans }) => {
    if (localStorage.getItem('seekscape:favorites:v1') !== null) return
    localStorage.setItem('seekscape:favorites:v1', JSON.stringify(ids))
    localStorage.setItem('seekscape:plans:v1', JSON.stringify(plans))
  }, { ids, plans })
  await page.goto('/?view=saved&lang=zh')
  await page.locator('.saved-collection-select select').selectOption('pre-change')
  for (const id of ids) await expect(page.locator('[data-place-id="' + id + '"]')).toHaveCount(1)
  await page.locator('[data-place-id="wd-q1312291"]').click()
  if (page.viewportSize()!.width < 600) await page.locator('.mobile-place-preview .primary-button').click()
  await expect(page.locator('.area-detail h2')).toContainText('上海自然博物馆')
  await expect(page.locator('.saved-place-editor textarea')).toHaveValue('原备注 wd-q1312291')
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('seekscape:favorites:v1')!))).toEqual(ids)
})

test('Xiangxi city selection opens the corrected township with its original ID and reviewed town position', async ({ page }) => {
  const slug = 'overture-50547d5f-5a30-4ad1-a4c1-b6ddf9ff79a7'
  const mobile = page.viewportSize()!.width < 600
  await page.goto('/?' + new URLSearchParams({ view: 'explore', region: 'hunan', q: '花垣县边城镇', lang: 'zh' }))
  const filters = mobile ? page.locator('button[aria-controls="place-filters"]') : page.locator('.desktop-filters-toggle')
  if (await filters.getAttribute('aria-expanded') !== 'true') await filters.click()
  await page.getByLabel('按城市筛选').selectOption('湘西土家族苗族自治州')
  if (mobile) await page.locator('button[aria-controls="place-results"]').click()
  await page.locator('[data-place-id="' + slug + '"]').first().click()
  if (mobile) await page.locator('.mobile-place-preview .primary-button').click()
  await expect(page.locator('.area-detail h2')).toContainText('花垣县边城镇')
  await expect(page.locator('.area-detail')).toContainText('湘西土家族苗族自治州')
  await page.locator('.detail-source-record summary').click()
  await expect(page.locator('.coordinate-value')).toHaveText('109.2747° E · 28.5048° N')
  await expect(page.locator('.area-detail a[href="https://www.openstreetmap.org/node/2167042542"]')).toBeVisible()
})
