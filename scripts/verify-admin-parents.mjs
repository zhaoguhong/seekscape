import { readFile, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { recorder } from './lib/provenance.mjs'
const cache = new URL('../.cache/osm/', import.meta.url)
const parentFile = new URL('admin-parents.json', cache)
let parents = {}
try { if (!process.argv.includes('--refresh')) { parents = JSON.parse(await readFile(parentFile, 'utf8')); await recorder.reuse(parentFile, { sourceId: 'wikidata', representation: 'verified-P131-identities', request: { method: 'GET', url: 'https://www.wikidata.org/w/api.php' } }) } } catch { /* First import. */ }
const ids = new Set()
const provinceById = { Q865: 'taiwan', Q17269: 'tibet', Q41705: 'fujian', Q42200: 'hainan' }
const regions = JSON.parse(await readFile(new URL('regions.json', cache), 'utf8'))
const codes = ['BJ','TJ','HE','SX','NM','LN','JL','HL','SH','JS','ZJ','AH','FJ','JX','SD','HA','HB','HN','GD','GX','HI','CQ','SC','GZ','YN','XZ','SN','GS','QH','NX','XJ','TW','HK','MO']
for (const extract of ['china', 'taiwan', 'zhejiang']) {
  const data = JSON.parse(await readFile(new URL(`${extract}-candidates.json`, cache), 'utf8'))
  for (const { tags } of data.boundaries) {
    if (tags.wikidata) ids.add(tags.wikidata)
    const index = codes.indexOf(tags['ISO3166-2']?.replace('CN-', ''))
    if (index >= 0 && tags.wikidata) provinceById[tags.wikidata] = regions[index].id
  }
}
Object.keys(provinceById).forEach((id) => ids.add(id))
for (let depth = 0; depth < 4; depth++) {
  const needed = [...ids].filter((id) => /^Q\d+$/.test(id) && !parents[id])
  if (!needed.length) break
  const batches = []
  for (let i = 0; i < needed.length; i += 50) batches.push(needed.slice(i, i + 50))
  for (let i = 0; i < batches.length; i++) {
    const results = await Promise.all(batches.slice(i, i + 1).map(async (batch) => {
      const url = `https://www.wikidata.org/w/api.php?${new URLSearchParams({ action: 'wbgetentities', ids: batch.join('|'), props: 'labels|claims', languages: 'zh|en', format: 'json' })}`
      let data
      for (let attempt = 0; attempt < 6; attempt++) {
        try {
          const path = new URL(`admin-response-${createHash('sha256').update(url).digest('hex').slice(0,16)}.json`, cache)
          const response = await recorder.acquire({ path, url, sourceId: 'wikidata', refresh: process.argv.includes('--refresh'), headers: { 'User-Agent': 'SeekscapeDataImporter/0.3' }, validate: bytes => { if (!JSON.parse(bytes).entities) throw new Error('Missing entities') } })
          data = JSON.parse(response.bytes)
          if (!data.entities) throw new Error('Missing entities')
          break
        } catch (error) {
          if (attempt === 5) throw error
          const delay = error.message.includes('429') ? Math.min(60, 10 * (attempt + 1)) : 2
          if (delay > 2) console.log(`Wikidata rate limit; waiting ${delay}s before retry`)
          await new Promise((resolve) => setTimeout(resolve, delay * 1000))
        }
      }
      if (!data?.entities) throw new Error('Administrative verification exhausted retries')
      return Object.values(data.entities).map((e) => {
        let claims = (e.claims?.P131 || []).filter((c) => c.rank !== 'deprecated' && !c.qualifiers?.P582)
        const preferred = claims.filter((c) => c.rank === 'preferred')
        if (preferred.length) claims = preferred
        return [e.id, { name_zh: e.labels?.zh?.value, name_en: e.labels?.en?.value, parents: claims.map((c) => c.mainsnak.datavalue?.value?.id).filter(Boolean) }]
      })
    }))
    for (const rows of results) for (const [id, entry] of rows) parents[id] = entry
    await writeFile(parentFile, JSON.stringify(parents))
    if (i % 5 === 0 || i + 1 >= batches.length) console.log(`Administrative identities: ${Math.min((i + 1) * 50, needed.length)}/${needed.length}, depth ${depth + 1}`)
    await new Promise((resolve) => setTimeout(resolve, 1000))
  }
  for (const id of ids) for (const parent of parents[id]?.parents || []) if (!provinceById[parent]) ids.add(parent)
}
await writeFile(new URL('province-identities.json', cache), JSON.stringify(provinceById))
console.log(`Verified ${Object.keys(parents).length} administrative identities and ${Object.keys(provinceById).length} region identities`)
