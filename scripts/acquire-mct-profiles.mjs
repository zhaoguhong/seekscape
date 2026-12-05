import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { recorder } from './lib/provenance.mjs'

const rows = await recorder.json('scripts/data/mct-visitor-profiles.json')
const { sources } = await recorder.json('data-records/sources.json')
const directory = sources.find(source => source.id === 'review-wanfo')
const version = sources.find(source => source.id === 'mct-visitor-directory').version
const index = await recorder.acquire({ path: directory.rawPatterns[0], url: directory.url, sourceId: directory.id,
  sourceVersion: directory.version, validate(bytes) { assert(bytes.includes('万佛湖')) } })
for (const row of rows) {
  const record = index.bytes.toString().match(new RegExp('\\{id:' + row.id + ',grade:[^}]+\\}'))
  assert(record?.[0].includes(row.marker), row.name)
  const url = 'https://sjfw.mct.gov.cn/site/dataservice/culdetails?curId=10&id=' + row.id
  const source = row.sourceId && sources.find(item => item.id === row.sourceId)
  const { bytes } = await recorder.acquire({ path: source?.rawPatterns[0] ?? '.cache/data/mct-visitor-' + row.id + '.html', url, sourceId: source?.id ?? 'mct-visitor-directory',
    sourceVersion: source?.version ?? version + ' · record ' + row.id, refresh: process.argv.includes('--refresh'),
    validate(bytes) {
      assert(bytes.includes(row.marker) && bytes.includes(row.fact), 'Recheck evidence for ' + row.name)
    } })
  assert.equal(createHash('sha256').update(bytes).digest('hex'), row.sha256, 'Source changed; review ' + row.name)
}
