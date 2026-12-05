import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import tls from 'node:tls'
import { recorder } from './lib/provenance.mjs'

// The Hunan forestry server negotiates P-256 successfully.
tls.DEFAULT_ECDH_CURVE = 'prime256v1'

async function acquireProfile(row, refresh = false) {
  const { bytes } = await recorder.acquire({
    path: '.cache/data/visitor-local-' + row.slug + '.html', url: row.url,
    sourceId: 'regional-visitor-evidence', sourceVersion: row.provider + ' · ' + row.url, refresh,
    validate(bytes) {
      const matches = ['utf-8', 'gb18030'].some(encoding => {
        const article = new TextDecoder(encoding).decode(bytes)
        return article.includes(row.marker) && article.includes(row.fact)
      })
      assert(matches, 'Review evidence for ' + row.name)
    },
  })
  return createHash('sha256').update(bytes).digest('hex')
}

for (const row of await recorder.json('scripts/data/regional-visitor-profiles.json')) {
  assert.equal(await acquireProfile(row, process.argv.includes('--refresh')), row.sha256, row.name)
}
