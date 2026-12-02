import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { pinyin } from 'pinyin-pro'
import { recorder } from './lib/provenance.mjs'
import { acquireGroup, groups } from './acquire-world-landmarks.mjs'

const refresh = process.argv.includes('--refresh')
const countries = {
  FR:'Q142', JP:'Q17', IT:'Q38', AE:'Q878', CA:'Q16', EG:'Q79', MX:'Q96', PE:'Q419', JO:'Q810',
  GR:'Q41', AT:'Q40', ES:'Q29', DE:'Q183', GB:'Q145', US:'Q30', NL:'Q55', KH:'Q424', TR:'Q43',
  ID:'Q252', VA:'Q237', AU:'Q408', AR:'Q414', BR:'Q155', ZM:'Q953', ZW:'Q954', IS:'Q189',
  TZ:'Q924', CH:'Q39', IN:'Q668',
}
const localLanguages = { FR:'fr', JP:'ja', IT:'it', AE:'ar', EG:'ar', MX:'es', PE:'es', JO:'ar', GR:'el', AT:'de',
  ES:'es', DE:'de', NL:'nl', KH:'km', TR:'tr', ID:'id', AR:'es', BR:'pt', IS:'is', TZ:'sw', CH:'de', IN:'hi' }
function statements(entity, key) {
  const valid = (entity.claims[key] ?? []).filter(s => s.rank !== 'deprecated' && s.mainsnak.datavalue)
  const preferred = valid.filter(s => s.rank === 'preferred')
  return (preferred.length ? preferred : valid).map(s => s.mainsnak.datavalue.value)
}
const places = []
const audit = { accepted: [], unresolved: [], rejected: [] }
for (const [group, section] of Object.entries(groups)) {
  const { entities, path, downloadedAt } = await acquireGroup(group, section.places, refresh)
  // Keep article evidence local. The published notes are original bilingual descriptions.
  const params = new URLSearchParams({ action:'query', format:'json', formatversion:'2', prop:'extracts|info',
    explaintext:'1', exintro:'1', exlimit:'max', inprop:'url', titles:section.places.map(p => p.title).join('|') })
  const url = 'https://en.wikipedia.org/w/api.php?' + params
  const articlePath = '.cache/data/world-articles-' + group + '-' + createHash('sha256').update(url).digest('hex').slice(0,12) + '.json'
  const { bytes } = await recorder.acquire({ path:articlePath, url, sourceId:'world-article-evidence', refresh,
    headers:{'User-Agent':'Seekscape/1.0 (https://github.com/zhaoguhong/seekscape; travel reference verification)' },
    sourceVersion:'MediaWiki page and last revision IDs in response', validate(data) { assert.ok(JSON.parse(data).query?.pages?.length) } })
  const articles = JSON.parse(bytes).query.pages
  for (const row of section.places) {
    const entity = entities.find(e => e.id === row.qid)
    const article = articles.find(a => a.title === row.title)
    try {
      assert.equal(entity?.sitelinks?.enwiki?.title, row.title, 'Unresolved title or mismatched identity')
      assert.ok(article?.extract?.length > 40 && article.lastrevid && article.canonicalurl, 'Missing article evidence')
      assert.deepEqual(statements(entity,'P17').map(v => v.id).sort(), row.countries.map(c => countries[c]).sort(), 'Country mismatch')
      const coordinates = statements(entity,'P625').filter(v => v.globe?.endsWith('/Q2'))
      assert.ok(coordinates.length && coordinates.every(v => Math.abs(v.latitude-row.position[0]) < .25 && Math.abs(v.longitude-row.position[1]) < .25), 'Coordinate outside reviewed vicinity')
      const { latitude, longitude, precision } = coordinates[0]
      const slug = 'wd-' + row.qid.toLowerCase()
      const guide_links = {}
      for (const language of ['zh','en']) {
        const title = entity.sitelinks[language + 'wiki']?.title
        if (title) guide_links[language] = { language, kind:'encyclopedia', provider:'Wikipedia',
          url:'https://' + language + '.wikipedia.org/wiki/' + encodeURIComponent(title.replaceAll(' ','_')) }
      }
      const localNames = row.countries.map(code => entity.labels[localLanguages[code] ?? 'en']?.value)
      const aliases = [...new Set([row.title, ...row.aliases, ...localNames, entity.labels.en?.value, entity.sitelinks.zhwiki?.title].filter(Boolean))]
      const sourceUrl = 'https://www.wikidata.org/wiki/' + row.qid
      const reference = { source_language:'en', ...(row.reference ?? { provider:'Wikipedia', url:'https://en.wikipedia.org/w/index.php?oldid=' + article.lastrevid }) }
      places.push({ slug, name_zh:row.zh, name_en:row.en ?? row.title, country_codes:row.countries, province_zh:'', province_en:'',
        city_zh:row.city ?? '', city_en:row.cityEn ?? '', pinyin:pinyin(row.zh,{toneType:'none'}), aliases,
        latitude, longitude, coordinate_precision:precision, coordinate_source:'wikidata', coordinate_source_url:sourceUrl + '?oldid=' + entity.lastrevid,
        grade:null, scope:'site', categories:[section.category], guide_links, source_id:'wikidata', wikidata_id:row.qid,
        source_url:sourceUrl, source_snapshot:entity.modified, profile_url:'', guide_url:'', has_guide:true,
        description_zh:row.note.zh, description_en:row.note.en, description_sources:{zh:reference,en:reference} })
      audit.accepted.push({ slug, title:row.title, entityRevision:entity.lastrevid, articleRevision:article.lastrevid, path, articlePath, downloadedAt })
    } catch (error) {
      audit.unresolved.push({ title:row.title, id:row.qid, reason:error.message })
    }
  }
}
await recorder.atomic('.cache/data/world-landmark-review.json', JSON.stringify(audit,null,2))
assert.deepEqual(audit.unresolved, [], 'See world-landmark-review.json for unresolved identities')
assert.equal(new Set(places.map(p => p.slug)).size, places.length, 'Duplicate world place ID')
await recorder.atomic('public/data/world-places.json', JSON.stringify(places) + '\n')
console.log('Verified ' + places.length + ' landmark identities, coordinates, countries and reference pages.')
