import { getCategories, type ScenicArea } from './scenic.ts'
import { withWorldCounts } from './catalog-assembly.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile, mkdtemp, mkdir, writeFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gunzipSync } from 'node:zlib'
import { createCatalogSeedAsset, createThemeAssets, compressStaticAssets } from '../../scripts/lib/startup-assets.ts'

test('startup package compresses existing seed data without dropping IDs, ratings or language links', async () => {
  const directory = fileURLToPath(new URL('../../public/data/', import.meta.url))
  const asset = await createCatalogSeedAsset(directory)
  assert.equal(gunzipSync(asset.compressed).toString(), asset.source)
  const combined = JSON.parse(asset.source)
  const files = { base: 'scenic-areas.json', extra: 'open-places.json', world: 'world-places.json', enrichments: 'enrichments.json', metadata: 'metadata.json' }
  const themeAtlas = JSON.parse(await readFile(join(directory, 'theme-atlas.json'), 'utf8'))
  const startupIds = [...combined.base, ...combined.extra, ...combined.world, ...combined.preview].map((p: { slug: string }) => p.slug)
  assert.equal(new Set(startupIds).size, startupIds.length)
  for (const slug of Object.keys(themeAtlas.places)) assert.ok(startupIds.includes(slug), slug)
  const dawn = combined.preview.find((p: { slug: string }) => p.slug === 'osm-n1468743791')
  assert.equal(dawn.name_zh, '苏堤春晓')
  assert.equal(dawn.grade, null)
  for (const place of combined.preview) assert.ok(!place.description_sources && !place.description_zh && !place.description_en)
  let originalSize = 0
  for (const [key, file] of Object.entries(files)) {
    const bytes = await readFile(`${directory}${file}`)
    originalSize += bytes.length
    const original = JSON.parse(bytes.toString())
    assert.deepEqual(combined[key], key === 'metadata' ? withWorldCounts(original, combined.world.length) : original)
  }
  assert.ok(asset.compressed.length < originalSize * .2, 'seed transfer shrinks by at least 80%')
})

test('static compression preserves script, stylesheet and nested worker bytes without recompressing data', async () => {
  const root = await mkdtemp(join(tmpdir(), 'seekscape-assets-'))
  try {
    await mkdir(join(root, 'workers'))
    const assets = { 'entry.js': 'console.log("寻境")', 'style.css': 'body { color: green }', 'workers/map.js': 'self.onmessage = () => postMessage("ready")' }
    for (const [file, source] of Object.entries(assets)) await writeFile(join(root, file), source)
    await writeFile(join(root, 'existing.gz'), 'keep compressed data')
    await compressStaticAssets(root)
    await compressStaticAssets(root)
    for (const [file, source] of Object.entries(assets)) {
      assert.equal(await readFile(join(root, file), 'utf8'), source)
      assert.equal(gunzipSync(await readFile(join(root, `${file}.gz`))).toString(), source)
    }
    assert.equal((await readdir(root)).includes('existing.gz.gz'), false)
  } finally { await rm(root, { recursive: true, force: true }) }
})

test('small theme packages reconstruct every member note and use the same IDs as the directory', async () => {
  const directory = fileURLToPath(new URL('../../public/data/', import.meta.url))
  const atlas = JSON.parse(await readFile(join(directory, 'theme-atlas.json'), 'utf8'))
  const assets = await createThemeAssets(directory)
  const summary = JSON.parse(assets.get('theme-directory.json')!.source)
  const seed = JSON.parse((await createCatalogSeedAsset(directory)).source)
  const places: ScenicArea[] = [...seed.base, ...seed.extra, ...seed.world, ...seed.preview]
  const byId = new Map(places.map(p => [p.slug, p]))
  assert.deepEqual(summary.places['osm-r11814655'].categories, ['hiking'])
  const text = JSON.parse(gunzipSync(assets.get('theme-text.json')!.compressed).toString())
  assert.deepEqual(Object.keys(text), Object.keys(atlas.places))
  assert.ok(assets.get('theme-text.json')!.compressed.length < 70_000)
  const memberships = JSON.parse(assets.get('theme-memberships.json')!.source)
  assert.deepEqual(memberships, atlas.themes.map(({ id, name, members, source }: typeof atlas.themes[number]) =>
    JSON.parse(JSON.stringify({ id, name, members, source }))))
  assert.deepEqual(summary.themes, atlas.themes)
  assert.equal(summary.preview, undefined)
  for (const theme of atlas.themes) {
    const notes = JSON.parse(gunzipSync(assets.get('theme-notes/' + theme.id + '.json')!.compressed).toString())
    assert.deepEqual(Object.keys(notes), theme.members)
    for (const id of theme.members) {
      const expected = { ...atlas.places[id], categories: getCategories(byId.get(id)!) }
      assert.deepEqual({ ...summary.places[id], ...notes[id] }, expected)
      assert.deepEqual(text[id], [notes[id].description_zh, notes[id].description_en])
      assert.ok(!summary.places[id].description_zh && !summary.places[id].description_en)
    }
  }
})
