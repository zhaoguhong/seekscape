import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'

const collection = 'rated-visitor-profiles'
const license = 'CC BY-SA 4.0'
const credits = {
  wikipedia: { zh: '维基百科编者', en: 'Wikipedia contributors' },
  wikivoyage: { zh: '维基导游编者', en: 'Wikivoyage contributors' },
}

// Like the other reviewed supplements, the decisions replay offline from the
// checklist. If a raw response is available, require the exact reviewed bytes.
async function reviewedPages({ pages, inputs }) {
  const files = new Map()
  for (const [path, expected] of Object.entries(inputs)) {
    assert.match(expected, /^[0-9a-f]{64}$/)
    const bytes = await readFile(path).catch(error => { if (error.code !== 'ENOENT') throw error })
    if (!bytes) continue
    assert.equal(createHash('sha256').update(bytes).digest('hex'), expected, path)
    files.set(path, JSON.parse(bytes).query.pages)
  }
  const bodies = new Map()
  for (const [key, page] of Object.entries(pages)) {
    const { path, language, source, title, pageId, revision, url } = page
    assert(Object.hasOwn(inputs, path) && Object.hasOwn(credits, source), key)
    assert(['zh', 'en'].includes(language) && title && Number.isInteger(pageId) && Number.isInteger(revision), key)
    assert.equal(url, `https://${language}.${source}.org/w/index.php?oldid=${revision}`, key)
    if (!files.has(path)) continue
    const raw = files.get(path).find(p => p.pageid === pageId)
    assert.equal(raw?.title, title, key)
    assert(!raw.missing && raw.pageprops?.disambiguation === undefined, key)
    if (source === 'wikivoyage') {
      const article = raw.revisions.find(r => r.revid === revision)
      assert(article?.slots.main.content, key)
      bodies.set(key, article.slots.main.content)
    } else {
      assert.equal(raw.lastrevid, revision, key)
      assert.equal(raw.pagelanguage, language, key)
      assert(raw.extract, key)
      bodies.set(key, raw.extract)
    }
  }
  return bodies
}

export async function applyRatedProfiles({ review, byId, patches, grades, details }) {
  const bodies = await reviewedPages(review)
  const seen = new Set(review.held.map(item => item.slug))
  for (const row of review.records) {
    const { slug, name, province, city, district, coordinates, officialName, page, markers } = row
    assert(!seen.has(slug), 'Held or duplicate profile: ' + slug)
    seen.add(slug)
    const place = byId.get(slug)
    assert(place && !place.duplicate_of && !place.coordinate_status, slug)
    assert.deepEqual([place.name_zh, place.province_zh, place.city_zh, place.district_zh], [name, province, city, district], slug)
    assert.deepEqual([place.longitude, place.latitude], coordinates, slug)
    assert.equal(grades[slug]?.grade_official_name, officialName, slug)
    assert(row.match && markers.length >= 2, slug)
    if (bodies.has(page)) for (const marker of markers) assert(marker && bodies.get(page).includes(marker), slug)
    const { language, source, url, revision, title } = review.pages[page]
    const extra = await details(place)
    const patch = patches[slug] ??= {}
    for (const lang of ['zh', 'en']) {
      const field = 'description_' + lang
      assert(row[lang].trim(), slug)
      // Protect both the compact catalog and separate OSM details from replacement.
      for (const entry of [place, patch, extra]) {
        const prior = entry.description_sources?.[lang]
        if (!entry[field] && !prior) continue
        assert(prior?.collection === collection && prior.url === url, 'Conflicting profile: ' + slug)
      }
      patch[field] = row[lang]
      const sources = patch.description_sources ??= { ...place.description_sources }
      const provider = credits[source][lang] + (lang === 'zh' ? '（改写）' : ' (adapted)')
      sources[lang] = { provider, url, revision, title, source_language: language, collection, license,
        license_url: 'https://creativecommons.org/licenses/by-sa/4.0/',
        ...(language === lang ? {} : { translation_by: 'Seekscape' }) }
    }
  }
  return review.records.length
}
