import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mergeWikidataEnrichment } from './base-enrichment.mjs'

test('refreshing a base identity preserves other coordinate and publisher evidence', () => {
  const publisher = { provider: 'Lore Routes', url: 'https://loreroutes.com/destinations/5a/site/' }
  const old = { latitude: 31.30, longitude: 116.76, coordinate_source: 'openstreetmap', aliases: ['旧名'],
    wikidata_id: 'Q1', guide_links: { zh: publisher, en: { provider: 'Wikipedia', url: 'https://en.wikipedia.org/wiki/Old' } } }
  const en = { provider: 'Wikipedia', url: 'https://en.wikipedia.org/wiki/New' }
  const site = { latitude: 31.30, longitude: 116.76, coordinate_source: 'openstreetmap' }
  assert.deepEqual(mergeWikidataEnrichment(old, { wikidata_id: 'Q2', guide_links: { en } }),
    { ...site, wikidata_id: 'Q2', guide_links: { zh: publisher, en } })
  assert.deepEqual(mergeWikidataEnrichment(old, {}), { ...site, guide_links: { zh: publisher } })
})
