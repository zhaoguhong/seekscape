import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { recorder } from './lib/provenance.mjs'
const destination = new URL('../public/data/', import.meta.url)
const cache = new URL('../.cache/data/', import.meta.url)
await mkdir(cache, { recursive: true })
async function text(url) {
  const file = new URL(`publisher-${createHash('sha256').update(url).digest('hex').slice(0,16)}.txt`, cache)
  return (await recorder.acquire({ path: file, url, sourceId: 'lore-routes', refresh: process.argv.includes('--refresh'), timeout: 20000, headers: { 'User-Agent': 'Seekscape/0.2 travel-map importer' } })).bytes.toString()
}
const index = await text('https://loreroutes.com/sitemap-index.xml')
const sitemapUrls = [...index.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1])
const pageLinks = new Map()
const validPublisherUrl = (url) => { try { const parsed = new URL(url); return parsed.protocol === 'https:' && parsed.hostname === 'loreroutes.com' } catch { return false } }
for (const url of sitemapUrls) {
  if (!validPublisherUrl(url)) throw new Error('Unexpected sitemap host')
  const xml = await text(url)
  for (const match of xml.matchAll(/<url>([\s\S]*?)<\/url>/g)) {
    const block = match[1]
    const loc = block.match(/<loc>([^<]+)<\/loc>/)?.[1]
    if (!loc || !validPublisherUrl(loc)) continue
    const translations = {}
    for (const link of block.matchAll(/<xhtml:link\s+([^>]+)\/?\s*>/g)) {
      const attributes = Object.fromEntries([...link[1].matchAll(/([\w:-]+)="([^"]*)"/g)].map((entry) => [entry[1], entry[2].replaceAll('&amp;', '&')]))
      const language = attributes.hreflang === 'zh-Hans' ? 'zh' : attributes.hreflang === 'en' ? 'en' : null
      if (language && validPublisherUrl(attributes.href)) translations[language] = attributes.href
    }
    pageLinks.set(loc, translations)
  }
}
const base = JSON.parse(await readFile(new URL('scenic-areas.json', destination), 'utf8'))
const enrichments = JSON.parse(await readFile(new URL('enrichments.json', destination), 'utf8'))
let count = 0
for (const area of base) {
  const guide = area.guide_url && pageLinks.get(area.guide_url)
  const profile = pageLinks.get(area.profile_url)
  const link = guide?.zh ? guide : profile?.zh ? profile : null
  if (!link) continue
  const record = enrichments[area.slug] ?? {}
  record.guide_links ??= {}
  for (const language of ['zh', 'en']) if (link[language]) record.guide_links[language] = { url: link[language], language, provider: 'Lore Routes', kind: link === guide ? 'travelGuide' : 'sourceInfo' }
  enrichments[area.slug] = record
  count++
}
// Pages absent from the sitemap can still advertise a published translation.
// Keep only exact alternate links returned by the publisher; never rewrite a path.
const remaining = base.filter((area) => !enrichments[area.slug]?.guide_links?.zh || !enrichments[area.slug]?.guide_links?.en)
let extraCount = 0
for (let offset = 0; offset < remaining.length; offset += 6) {
  await Promise.all(remaining.slice(offset, offset + 6).map(async (area) => {
    const file = new URL(`publisher-page-${createHash('sha256').update(area.profile_url).digest('hex').slice(0,16)}.json`, cache)
    let record
    try {
      if (!process.argv.includes('--refresh')) { try { record = JSON.parse(await readFile(file, 'utf8')); await recorder.reuse(file, { sourceId: 'lore-routes', request: { method: 'GET', url: area.profile_url }, representation: 'extracted-alternate-links' }) } catch { /* Fetch this page. */ } }
      if (!record) {
        const response = await recorder.acquire({ path: new URL(`publisher-html-${createHash('sha256').update(area.profile_url).digest('hex').slice(0,16)}.txt`, cache), url: area.profile_url, sourceId: 'lore-routes', refresh: process.argv.includes('--refresh'), timeout: 15000, headers: { 'User-Agent': 'Seekscape/0.2 travel-map importer' }, allowHttpErrors: true })
        record = { status: response.status, links: {} }
        if (response.status >= 200 && response.status < 300) {
          const html = response.bytes.toString()
          for (const tag of html.matchAll(/<link\s+([^>]+)>/g)) {
            const attrs = Object.fromEntries([...tag[1].matchAll(/([\w:-]+)="([^"]*)"/g)].map((entry) => [entry[1], entry[2].replaceAll('&amp;', '&')]))
            const language = attrs.hreflang === 'zh-Hans' ? 'zh' : attrs.hreflang === 'en' ? 'en' : null
            if (attrs.rel === 'alternate' && language && validPublisherUrl(attrs.href)) record.links[language] = attrs.href
          }
        }
        await writeFile(file, JSON.stringify(record))
      }
      if (record.links.zh) {
        const enrichment = enrichments[area.slug] ?? {}
        enrichment.guide_links ??= {}
        for (const language of ['zh', 'en']) if (record.links[language]) enrichment.guide_links[language] = { url: record.links[language], language, provider: 'Lore Routes', kind: 'sourceInfo' }
        enrichments[area.slug] = enrichment
        extraCount++
      } else if (record.status === 404 || record.status === 410) {
        // Do not offer a publisher profile that has actually been removed.
        enrichments[area.slug] = { ...enrichments[area.slug], profile_url: '' }
      }
    } catch { /* A transient publisher outage must not erase a previously verified link. */ }
  }))
  console.log(`Checked remaining publisher profiles ${Math.min(offset + 6, remaining.length)}/${remaining.length}`)
}
await writeFile(new URL('enrichments.json', destination), JSON.stringify(enrichments))
console.log(`Resolved ${count} bilingual publisher pages from published sitemap alternate-language links. No URL language paths were guessed.`)
console.log(`Additional translations from page metadata: ${extraCount}`)
console.log(`Existing 5A places with a verified Chinese link: ${Object.values(enrichments).filter((row) => row.guide_links?.zh).length}/${base.length}`)
