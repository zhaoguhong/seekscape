import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import tls from 'node:tls'
import { recorder } from './lib/provenance.mjs'

// Hunan's servers negotiate P-256. Pin the exact documents used for the review.
tls.DEFAULT_ECDH_CURVE = 'prime256v1'
const review = await recorder.json('scripts/data/municipal-city-followup.json')
for (const source of review.sources) {
  const extension = source.url.endsWith('.pdf') ? '.pdf' : '.html'
  await recorder.acquire({
    path: '.cache/data/municipal-followup-' + source.id + extension,
    url: source.url, sourceId: 'municipal-followup-references', sourceVersion: source.url,
    refresh: process.argv.includes('--refresh'),
    validate(bytes) {
      assert.equal(createHash('sha256').update(bytes).digest('hex'), source.sha256, source.id)
    },
  })
}
