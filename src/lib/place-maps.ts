import { hasVerifiedPosition, placeName, type ScenicArea } from './scenic.ts'
import { t, type Language } from './i18n.ts'

export function placeMapLinks(area: ScenicArea, language: Language) {
  if (!hasVerifiedPosition(area)) return []
  const { latitude, longitude } = area
  const point = latitude + ',' + longitude
  const name = placeName(area, language)
  const link = (base: string, params: Record<string, string>) => base + '?' + new URLSearchParams(params)
  const osm = 'https://www.openstreetmap.org/'
  return [
    ...(!area.country_codes?.length ? [
      { name: t(language, 'amap'), url: link('https://uri.amap.com/marker', {
        position: longitude + ',' + latitude, name, coordinate: 'wgs84', src: 'Seekscape',
      }) },
      { name: t(language, 'baiduMap'), url: link('https://api.map.baidu.com/marker', {
        location: point, title: name, content: t(language, 'representativePoint'), coord_type: 'wgs84', output: 'html', src: 'webapp.seekscape.map',
      }) },
    ] : []),
    { name: 'Apple Maps', url: link('https://maps.apple.com/', { ll: point, q: name }) },
    { name: 'Google Maps', url: link('https://www.google.com/maps/search/', { api: '1', query: point }) },
    { name: 'OpenStreetMap', url: area.osm_id && /^(node|way|relation)\/\d+$/.test(area.osm_id)
      ? osm + area.osm_id : link(osm, { mlat: String(latitude), mlon: String(longitude) }) + '#map=16/' + latitude + '/' + longitude },
  ]
}
