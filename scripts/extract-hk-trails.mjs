import assert from 'node:assert/strict'
import { recorder } from './lib/provenance.mjs'

const layer = 'https://portal.csdi.gov.hk/server/rest/services/common/afcd_rcd_1665568199103_4360/MapServer/0'
const fields = ['TRAIL_ID','TRAIL_NAME_EN','TRAIL_NAME_TC','SECTION_NO','STARTpt_EN','STARTpt_TC','FINISHpt_EN','FINISHpt_TC','WEBSITE','OBJECTID']
const options = new URLSearchParams({where:'1=1',outFields:fields.join(','),outSR:'4326',returnGeometry:'true',orderByFields:'OBJECTID',f:'json'})
const url = layer+'/query?'+options
const { bytes } = await recorder.acquire({
  sourceId:'hk-afcd-trails',sourceVersion:'CSDI hiking trails; individual feature IDs, undated geometry',
  path:'.cache/additional/hk-afcd-trails-query.json',url,refresh:process.argv.includes('--refresh'),
  validate(raw) {
    const data = JSON.parse(raw)
    assert.equal(data.spatialReference?.wkid,4326)
    assert(!data.exceededTransferLimit && data.features?.length > 100,'Incomplete hiking trail response')
    const ids = new Set()
    for (const f of data.features) {
      assert(f.attributes.TRAIL_ID && !ids.has(f.attributes.OBJECTID) && f.geometry?.paths?.length)
      ids.add(f.attributes.OBJECTID)
    }
  },
})
console.log('Retrieved or reused',JSON.parse(bytes).features.length,'trail features from AFCD')
