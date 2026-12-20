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
for (const source of sources) if (source.marker && source.id.startsWith('review-')) reviews[source.id] = source.marker
for (const [id, landmark] of Object.entries(reviews)) {
  const source = sources.find(item => item.id === id)
  await recorder.acquire({
    path: source.rawPatterns[0], url: source.url, sourceId: id, sourceVersion: source.version,
    timeout: 25000, refresh: process.argv.includes('--refresh'),
    validate(bytes) {
      // The procurement portal sometimes puts a street number in a
      // separate span. Only strip formatting for comparison, never storage.
      const contains = text => text.includes(landmark) || (source.rawPatterns[0].endsWith('.html') &&
        text.replace(/<\/?(?:span|u|b|strong|font)\b[^>]*>/gi, '').replace(/&nbsp;|\s/gi, '').includes(landmark))
      if (!contains(new TextDecoder().decode(bytes)) && !contains(new TextDecoder('gb18030').decode(bytes))) {
        throw Error('Missing expected evidence in '+source.url)
      }
    },
  })
}
