import { readFile, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { recorder } from './lib/provenance.mjs'
const cache = new URL('../.cache/osm/', import.meta.url)
const places = JSON.parse(await readFile(new URL('zhejiang-candidates.json', cache), 'utf8')).places
const tagged = places.filter((p) => p.tags.wikipedia?.startsWith('zh:'))
const keyTitles = ['九溪十八涧', '宝石山', '南高峰', '北高峰', '云栖竹径', '虎跑泉']
const titles = [...new Set([...tagged.map((p) => p.tags.wikipedia.slice(3)), ...keyTitles])]
const pages = new Map()
const aliases = new Map()
for (let i = 0; i < titles.length; i += 40) {
  const query = new URLSearchParams({ action: 'query', format: 'json', formatversion: '2', redirects: '1', converttitles: '1', titles: titles.slice(i, i + 40).join('|'), prop: 'pageprops|langlinks', lllang: 'en', lllimit: 'max' })
  const url = `https://zh.wikipedia.org/w/api.php?${query}`
  const path = new URL(`wiki-links-response-${createHash('sha256').update(url).digest('hex').slice(0,16)}.json`, cache)
  const response = await recorder.acquire({ path, url, sourceId: 'wikipedia', refresh: process.argv.includes('--refresh'), headers: { 'User-Agent': 'SeekscapeDataImporter/0.3' }, validate: bytes => { if (!JSON.parse(bytes).query?.pages) throw new Error('Missing Wikipedia pages') } })
  const data = JSON.parse(response.bytes)
  for (const page of data.query.pages) if (!page.missing && !('disambiguation' in (page.pageprops || {}))) pages.set(page.title, page)
  for (const redirect of [...(data.query.redirects || []), ...(data.query.normalized || []), ...(data.query.converted || [])]) aliases.set(redirect.from, redirect.to)
}
const patches = {}
for (const place of places) {
  const taggedTitle = place.tags.wikipedia?.startsWith('zh:') && place.tags.wikipedia.slice(3)
  const name = place.tags.name
  const nearWestLake = place.point[0] > 120.03 && place.point[0] < 120.2 && place.point[1] > 30.15 && place.point[1] < 30.3
  let title = taggedTitle || (nearWestLake && keyTitles.includes(name) ? name : null)
  if (!title) continue
  const seen = new Set()
  while (aliases.has(title) && !seen.has(title)) { seen.add(title); title = aliases.get(title) }
  const page = pages.get(title)
  if (!page) continue
  const links = { zh: { url: `https://zh.wikipedia.org/wiki/${encodeURIComponent(page.title)}`, language: 'zh', provider: 'Wikipedia', kind: 'encyclopedia' } }
  if (page.langlinks?.[0]?.title) links.en = { url: `https://en.wikipedia.org/wiki/${encodeURIComponent(page.langlinks[0].title.replaceAll(' ', '_'))}`, language: 'en', provider: 'Wikipedia', kind: 'encyclopedia' }
  patches[place.id] = { guide_links: links, aliases: [...aliases].filter(([, to]) => to === title).map(([from]) => from) }
  if (name === '九溪烟树' && nearWestLake) patches[place.id].categories = ['water', 'attraction']
}
await writeFile(new URL('verified-place-links.json', cache), JSON.stringify({ retrievedAt: new Date().toISOString(), patches }))
console.log(`Verified ${Object.keys(patches).length} Zhejiang encyclopedia matches; ${Object.values(patches).filter((p) => p.guide_links.en).length} have English counterparts`)
