import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { cachedCatalog } from './catalog-build-cache.ts'

test('build cache binds file names and compressed bytes to the input version and recovers from damage', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'seekscape-build-'))
  t.after(() => rm(directory, {recursive: true, force: true}))
  const file = join(directory, 'catalog.bin')
  let calls = 0
  const generate = async () => {
    calls++
    return new Map(['v1/directory', 'v2/directory', 'v2/ids-0'].map(part => {
      const source = JSON.stringify({ part, calls, name: '寻境' })
      return ['local/' + part + '.json', { source, compressed: gzipSync(source) }]
    }))
  }
  const first = await cachedCatalog(file, 'a', generate)
  assert.deepEqual(await cachedCatalog(file, 'a', generate), first)
  assert.equal(calls, 1)
  await cachedCatalog(file, 'b', generate)
  assert.equal(calls, 2)
  for (const damage of ['index', 'gzip']) {
    const bytes = await readFile(file)
    bytes[damage === 'index' ? bytes.indexOf('ids-0') + 4 : bytes.length - 10] ^= 1
    await writeFile(file, bytes)
    const repaired = await cachedCatalog(file, 'b', generate)
    assert.deepEqual(await cachedCatalog(file, 'b', generate), repaired)
  }
  assert.equal(calls, 4)
  await assert.rejects(cachedCatalog(file, 'c', async () => { throw Error('invalid catalog') }), /invalid catalog/)
  await cachedCatalog(file, 'b', generate)
  assert.equal(calls, 4)
})
