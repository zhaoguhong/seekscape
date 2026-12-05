import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { dataVersion } from '../../scripts/lib/data-version.ts'

test('published data versions change with bytes and nested files, not timestamps or creation order', async () => {
  const root = await mkdtemp(join(tmpdir(), 'seekscape-data-version-'))
  const first = join(root, 'first')
  const second = join(root, 'second')
  try {
    for (const directory of [first, second]) await mkdir(join(directory, 'osm-details'), { recursive: true })
    const assets = [['metadata.json', '{"version":1}'], ['osm-details/zhejiang.json', '["lake"]'], ['osm-details/zhejiang.json.gz', 'gzip bytes']] as const
    for (const [name, bytes] of assets) await writeFile(join(first, name), bytes)
    for (const [name, bytes] of [...assets].reverse()) await writeFile(join(second, name), bytes)
    const rule = join(root, 'rule.ts')
    await writeFile(rule, 'rule v1')
    const { pathToFileURL } = await import('node:url')
    const beforeRule = await dataVersion(first, [pathToFileURL(rule)])
    await writeFile(rule, 'rule v2')
    assert.notEqual(await dataVersion(first, [pathToFileURL(rule)]), beforeRule)
    const initial = await dataVersion(first)
    assert.match(initial, /^[a-f0-9]{64}$/)
    assert.equal(await dataVersion(second), initial)
    await utimes(join(first, 'metadata.json'), new Date(0), new Date(0))
    await writeFile(join(first, 'LICENSE.txt'), 'Attribution only')
    assert.equal(await dataVersion(first), initial)

    await writeFile(join(first, 'metadata.json'), '{"version":2}')
    assert.notEqual(await dataVersion(first), initial, 'same-length changes must invalidate cache')
    await writeFile(join(first, 'metadata.json'), assets[0][1])
    assert.equal(await dataVersion(first), initial)
    await writeFile(join(first, 'osm-details/zhejiang.json.gz'), 'new gzip bytes')
    assert.notEqual(await dataVersion(first), initial, 'compressed files also define the version')
    await writeFile(join(first, 'osm-details/zhejiang.json.gz'), assets[2][1])
    await writeFile(join(first, 'osm-details/hainan.json'), '[]')
    const added = await dataVersion(first)
    assert.notEqual(added, initial)
    await rm(join(first, 'osm-details/hainan.json'))
    assert.equal(await dataVersion(first), initial)
    await rm(join(first, 'osm-details/zhejiang.json'))
    assert.notEqual(await dataVersion(first), initial, 'removed files must invalidate cache')
  } finally { await rm(root, { recursive: true, force: true }) }
})

test('only data dictionary dependency versions affect the catalog', async () => {
  const { dictionaryVersions } = await import('../../scripts/lib/data-version.ts')
  const packages = { 'node_modules/opencc-js': { version: '1' }, 'node_modules/pinyin-pro': { version: '3' } }
  const input = dictionaryVersions(packages)
  assert.equal(dictionaryVersions({ ...packages, 'node_modules/vite': { version: '99' } }), input)
  assert.notEqual(dictionaryVersions({ ...packages, 'node_modules/opencc-js': { version: '2' } }), input)
})
