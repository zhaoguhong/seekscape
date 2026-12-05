import { recorder } from './lib/provenance.mjs'

const reviews = {
  'review-guan-gong': '关公故里文化旅游景区',
  'shennongjia-landmarks': '官门山',
  'gulangyu-landmarks': '菽庄花园',
  'review-wanfo': '万佛湖',
  'review-wuling': '武陵山大裂谷',
  'review-nancuiping': '%PDF',
  'review-tianjin-science': 'Universal Theatre',
  'review-feng-baiju': '冯白驹',
  'review-zhenshan': '镇山村',
}
const { sources } = await recorder.json('data-records/sources.json')
for (const [id, landmark] of Object.entries(reviews)) {
  const source = sources.find(item => item.id === id)
  await recorder.acquire({
    path: source.rawPatterns[0], url: source.url, sourceId: id, sourceVersion: source.version,
    timeout: 25000, refresh: process.argv.includes('--refresh'),
    validate(bytes) {
      const utf8 = new TextDecoder().decode(bytes)
      if (!utf8.includes(landmark) && !new TextDecoder('gb18030').decode(bytes).includes(landmark)) {
        throw Error('Missing expected evidence in '+source.url)
      }
    },
  })
}
