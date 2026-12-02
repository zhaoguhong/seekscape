import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { recorder } from './lib/provenance.mjs'

export const groups = await recorder.json('scripts/data/world-landmarks.json')
const languages = 'en|zh|zh-hans|fr|it|ja|ar|es|de|nl|el|pt|tr|is|pl|hi|id|km|sw'
export async function acquireGroup(key, places, refresh) {
  const titles = places.map(place => place.title).join('|')
  const params = new URLSearchParams({ action: 'wbgetentities', format: 'json', sites: 'enwiki', titles,
    props: 'info|labels|descriptions|sitelinks|claims', languages, sitefilter: 'enwiki|zhwiki' })
  const url = 'https://www.wikidata.org/w/api.php?' + params
  const path = '.cache/data/world-entities-' + key + '-' + createHash('sha256').update(url).digest('hex').slice(0,12) + '.json'
  const result = await recorder.acquire({ path, url, sourceId: 'wikidata', refresh, headers: { 'User-Agent': 'Seekscape/1.0 (https://github.com/zhaoguhong/seekscape)' }, sourceVersion: 'Wikibase entity revisions in response',
    validate(bytes) { assert.ok(JSON.parse(bytes).entities, 'Missing entity response for ' + key) } })
  return { entities: Object.values(JSON.parse(result.bytes).entities), path, downloadedAt: result.downloadedAt }
}
