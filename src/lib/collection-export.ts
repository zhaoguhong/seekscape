import { t, type Language } from './i18n.ts'
import { hasVerifiedPosition, locationWithDistrict, placeName, type DatasetMetadata, type ScenicArea } from './scenic.ts'

export type ExportFormat = 'geojson' | 'gpx' | 'kml'
type Sources = NonNullable<DatasetMetadata['sources']>
export function exportEntry(id: string, place: ScenicArea | undefined, note: string | undefined, sources: Sources, language: Language) {
  const sourceIds = new Set([place?.source_id ?? 'lore-routes', place?.coordinate_source])
  const providers = place ? sources.filter(s => sourceIds.has(s.id)).map(s => s.name + ' · ' + s.license + ' · ' + s.url) : []
  if (place?.coordinate_source === 'wikipedia') providers.push('Wikipedia contributors · CC BY-SA 4.0 · https://creativecommons.org/licenses/by-sa/4.0/')
  for (const source of place?.upstream_sources ?? []) {
    const credit = [source.dataset, source.license, source.record_id].filter(Boolean).join(' · ')
    if (credit) providers.push(credit)
  }
  const source = place?.coordinate_source_url || place?.source_url ||
    (place?.osm_id ? 'https://www.openstreetmap.org/' + place.osm_id : place?.profile_url) || ''
  return { id, name: place ? placeName(place, language) : id, region: place ? locationWithDistrict(place, language) : '',
    coordinates: place && hasVerifiedPosition(place) ? [place.longitude, place.latitude] as const : null,
    note, source, attribution: [...new Set(providers)].join('\n') }
}
export type ExportEntry = ReturnType<typeof exportEntry>
const xml = (value: string) => value.replace(/[^\u0009\u000a\u000d\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu, '')
  .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')

export function serializeCollection(format: ExportFormat, entries: ExportEntry[], title: string, language: Language) {
  const notice = t(language, 'representativePoint') + ' · WGS 84'
  if (format === 'geojson') return JSON.stringify({ type: 'FeatureCollection', name: title, description: notice,
    features: entries.map(({ id, coordinates, ...properties }) => ({
      type: 'Feature', id, geometry: coordinates && { type: 'Point', coordinates }, properties,
    })) }, null, 2)
  const header = '<?xml version="1.0" encoding="UTF-8"?>\n'
  const desc = (entry: ExportEntry) => xml([entry.region, entry.note, entry.id, entry.source, entry.attribution].filter(Boolean).join('\n'))
  if (format === 'kml') return header + '<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>' + xml(title) +
    '</name><description>' + xml(notice) + '</description>' + entries.map(e => '<Placemark><name>' + xml(e.name) +
      '</name><description>' + desc(e) + '</description>' + (e.coordinates ? '<Point><coordinates>' + e.coordinates.join(',') +
      '</coordinates></Point>' : '') + '</Placemark>').join('\n') + '</Document></kml>'
  const missing = entries.filter(e => !e.coordinates).map(e => e.name + ' (' + e.id + ')').join(', ')
  return header + '<gpx version="1.1" creator="Seekscape" xmlns="http://www.topografix.com/GPX/1/1"><metadata><name>' +
    xml(title) + '</name><desc>' + xml(notice + (missing ? '\n' + t(language, 'coordinatePending') + ' ' + missing : '')) +
    '</desc></metadata>' + entries.flatMap(e => e.coordinates ? ['<wpt lat="' + e.coordinates[1] + '" lon="' + e.coordinates[0] +
      '"><name>' + xml(e.name) + '</name><desc>' + desc(e) + '</desc></wpt>'] : []).join('\n') + '</gpx>'
}
