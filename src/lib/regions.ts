import type { Language } from './i18n.ts'

export interface Region {
  id: string
  name_zh: string
  name_en: string
  pinyin: string
  aliases: string[]
  bounds: [[number, number], [number, number]]
}

function region(id: string, name_zh: string, name_en: string, pinyin: string, west: number, south: number, east: number, north: number, aliases: string[] = []): Region {
  return { id, name_zh, name_en, pinyin, aliases, bounds: [[west, south], [east, north]] }
}

// A complete catalog, independent of which places happen to be in a data snapshot.
// Bounds are navigation extents, not administrative boundary geometries.
export const REGIONS: Region[] = [
  region('beijing', '北京市', 'Beijing', 'beijing', 115.4, 39.4, 117.6, 41.1),
  region('tianjin', '天津市', 'Tianjin', 'tianjin', 116.7, 38.5, 118.1, 40.3),
  region('hebei', '河北省', 'Hebei', 'hebei', 113.4, 36, 119.9, 42.6),
  region('shanxi', '山西省', 'Shanxi', 'shanxi', 110.2, 34.6, 114.6, 40.8),
  region('inner-mongolia', '内蒙古自治区', 'Inner Mongolia', 'neimenggu', 97.1, 37.4, 126.1, 53.4, ['內蒙古']),
  region('liaoning', '辽宁省', 'Liaoning', 'liaoning', 118.8, 38.7, 125.8, 43.5, ['遼寧']),
  region('jilin', '吉林省', 'Jilin', 'jilin', 121.6, 40.8, 131.4, 46.3),
  region('heilongjiang', '黑龙江省', 'Heilongjiang', 'heilongjiang', 121.1, 43.4, 135.1, 53.6, ['黑龍江']),
  region('shanghai', '上海市', 'Shanghai', 'shanghai', 120.8, 30.6, 122, 31.9),
  region('jiangsu', '江苏省', 'Jiangsu', 'jiangsu', 116.3, 30.7, 122, 35.1, ['江蘇']),
  region('zhejiang', '浙江省', 'Zhejiang', 'zhejiang', 118, 27.1, 123, 31.3),
  region('anhui', '安徽省', 'Anhui', 'anhui', 114.8, 29.4, 119.7, 34.7),
  region('fujian', '福建省', 'Fujian', 'fujian', 115.8, 23.5, 120.5, 28.4),
  region('jiangxi', '江西省', 'Jiangxi', 'jiangxi', 113.5, 24.3, 118.5, 30.1),
  region('shandong', '山东省', 'Shandong', 'shandong', 114.7, 34.3, 122.8, 38.5, ['山東']),
  region('henan', '河南省', 'Henan', 'henan', 110.3, 31.4, 116.7, 36.5),
  region('hubei', '湖北省', 'Hubei', 'hubei', 108.3, 29, 116.2, 33.3),
  region('hunan', '湖南省', 'Hunan', 'hunan', 108.7, 24.6, 114.3, 30.2),
  region('guangdong', '广东省', 'Guangdong', 'guangdong', 109.5, 20.1, 117.4, 25.6, ['廣東']),
  region('guangxi', '广西壮族自治区', 'Guangxi', 'guangxi', 104.4, 20.8, 112.1, 26.4, ['廣西']),
  region('hainan', '海南省', 'Hainan', 'hainan', 108.5, 18, 111.3, 20.3),
  region('chongqing', '重庆市', 'Chongqing', 'chongqing', 105.2, 28.1, 110.2, 32.3, ['重慶']),
  region('sichuan', '四川省', 'Sichuan', 'sichuan', 97.3, 26, 108.5, 34.4),
  region('guizhou', '贵州省', 'Guizhou', 'guizhou', 103.5, 24.6, 109.7, 29.3, ['貴州']),
  region('yunnan', '云南省', 'Yunnan', 'yunnan', 97.5, 21.1, 106.2, 29.3, ['雲南']),
  region('tibet', '西藏自治区', 'Tibet', 'xizang', 78.4, 26.8, 99.1, 36.5, ['Xizang']),
  region('shaanxi', '陕西省', 'Shaanxi', 'shaanxi', 105.5, 31.7, 111.3, 39.6, ['陝西']),
  region('gansu', '甘肃省', 'Gansu', 'gansu', 92.3, 32.6, 108.7, 42.9, ['甘肅']),
  region('qinghai', '青海省', 'Qinghai', 'qinghai', 89.4, 31.6, 103.1, 39.3),
  region('ningxia', '宁夏回族自治区', 'Ningxia', 'ningxia', 104.3, 35.2, 107.7, 39.4, ['寧夏']),
  region('xinjiang', '新疆维吾尔自治区', 'Xinjiang', 'xinjiang', 73.5, 34.3, 96.4, 49.2),
  region('taiwan', '台湾省', 'Taiwan', 'taiwan', 118.1, 21.8, 122.2, 26.4, ['臺灣', '台灣']),
  region('hong-kong', '香港特别行政区', 'Hong Kong', 'xianggang', 113.82, 22.14, 114.45, 22.58),
  region('macao', '澳门特别行政区', 'Macao', 'aomen', 113.52, 22.08, 113.62, 22.23, ['澳門', 'Macau']),
]

export function shortProvince(value: string): string {
  return value.replace(/壮族自治区|回族自治区|维吾尔自治区|自治区|特别行政区|省|市$/g, '')
}

// Retain the toponym at the start of an autonomous prefecture's recorded
// name (e.g. 大理白族自治州, 西双版纳傣族自治州). Display and URL use the full name.
export function shortCity(value: string) {
  return value.replace(/(?:(?:藏|羌|彝|土家|苗|白|壮|傣|哈尼|傈僳|景颇|布依|侗|回|朝鲜)族|蒙古族?|哈萨克|柯尔克孜)+自治州$|(?:地区|自治州|市|盟|县|縣)$/, '')
}

export const INTERNATIONAL = region('world', '海外名胜', 'International landmarks', 'haiwaimingsheng', -180, -60, 180, 80)
export const BROWSE_REGIONS = [...REGIONS, INTERNATIONAL]

export function placeRegion(place: { province_zh: string; country_codes?: string[] }) {
  return place.country_codes?.length ? INTERNATIONAL : getRegion(place.province_zh)
}

const countryNames = {
  zh: new Intl.DisplayNames(['zh-CN'], { type: 'region' }),
  en: new Intl.DisplayNames(['en'], { type: 'region' }),
}
export function countryLabels(codes: string[] | undefined, language: Language): string[] {
  return (codes ?? []).map(code => countryNames[language].of(code) ?? code)
}

const normalize = (value: string) => value.toLocaleLowerCase().replace(/[\s\-_]/g, '')
const regionAliases = new Map(BROWSE_REGIONS.flatMap((item) => [item.id, item.name_zh, shortProvince(item.name_zh), item.name_en, item.pinyin, ...item.aliases].map((name) => [normalize(name), item] as const)))
const canonicalRegions = new Map(BROWSE_REGIONS.flatMap(item => [[item.id, item], [item.name_zh, item]] as const))

export function getRegion(value: string): Region | undefined {
  const canonical = canonicalRegions.get(value)
  if (canonical) return canonical
  const name = normalize(value)
  if (!name) return undefined
  return regionAliases.get(name)
}

export function regionName(region: Region, language: Language): string {
  return language === 'en' ? region.name_en : shortProvince(region.name_zh)
}
