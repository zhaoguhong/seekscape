// The Wikidata importer replaces its identity and Wikipedia links. Publisher
// links and geospatial decisions are managed by independent data steps.
export function mergeWikidataEnrichment(previous = {}, update) {
  const { guide_links, aliases, wikidata_id, ...otherFields } = previous
  const publisherLinks = Object.fromEntries(Object.entries(guide_links ?? {}).filter(([, link]) => link.provider !== 'Wikipedia'))
  const current = { ...otherFields, ...update }
  const guides = { ...update.guide_links, ...publisherLinks }
  if (Object.keys(guides).length) current.guide_links = guides
  return current
}
