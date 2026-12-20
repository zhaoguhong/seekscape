import type { Language } from './i18n.ts'

export const COORDINATE_SOURCES = ['wikipedia', 'wikidata', 'openstreetmap', 'manual', 'taiwan-tourism', 'hong-kong-afcd', 'geonames', 'overture', 'wikivoyage'] as const
export type CoordinateSource = typeof COORDINATE_SOURCES[number]
export const SCENIC_GRADES = ['5A', '4A', '3A', '2A', '1A'] as const
export type ScenicGrade = typeof SCENIC_GRADES[number]
export type PlaceCategory = 'attraction' | 'mountain' | 'water' | 'park' | 'culture' | 'museum' | 'hiking' | 'viewpoint' | 'religious' | 'transport'
export const PLACE_CATEGORIES: PlaceCategory[] = ['mountain', 'water', 'park', 'culture', 'museum', 'viewpoint', 'religious', 'hiking', 'attraction', 'transport']
export type PlaceScope = 'site' | 'spot' | 'trail'
export type MapBounds = [number, number, number, number]
export interface GuideLink { url: string; language: Language; provider: string; kind: 'encyclopedia' | 'travelGuide' | 'officialInfo' | 'sourceInfo' }

export interface ScenicArea {
  slug: string
  duplicate_kind?: 'garden' | 'scenic-area' | 'location'
  duplicate_of?: string
  name_zh: string
  name_en: string
  pinyin: string
  country_codes?: string[]
  province_zh: string
  province_en: string
  city_zh: string
  city_en?: string
  grade: ScenicGrade | null
  latitude: number
  longitude: number
  coordinate_status?: 'unverified'
  official_visitor_url?: string
  coordinate_review_url?: string
  coordinate_source: CoordinateSource
  coordinate_source_url?: string
  coordinate_precision?: number
  profile_url: string
  guide_url: string
  categories?: PlaceCategory[]
  aliases?: string[]
  description_zh?: string
  description_en?: string
  description_sources?: Partial<Record<Language, { provider: string; url: string; license?: string; license_url?: string; translation_by?: string; source_language?: Language }>>
  guide_links?: Partial<Record<Language, GuideLink>>
  upstream_sources?: { dataset?: string; license?: string; record_id?: string }[]
  source_id?: string
  source_url?: string
  wikidata_id?: string
  importance?: number
  scope?: PlaceScope
  subtype?: string
  district_zh?: string
  district_en?: string
  osm_id?: string
  osm_ids?: string[]
  name_en_source?: 'source' | 'transliteration'
  elevation_m?: number
  length_km?: number
  trail_endpoints?: { id: string; source_url: string; start: Record<Language,string>; finish: Record<Language,string> }
  trail_kind?: 'route' | 'segment'
  segment_count?: number
  access?: string
  fee?: string
  wheelchair?: string
  grade_proposal?: { grade: ScenicGrade; date: string; url: string }
  grade_snapshot?: string | null
  grade_source_url?: string
  grade_official_name?: string
  source_snapshot?: string
  geonames_id?: string
  overture_id?: string
  has_guide?: boolean
}

export interface DatasetMetadata {
  snapshot: string | null
  count: number
  retrievedAt: string
  additionalCount?: number
  osmCount?: number
  osmSnapshot?: string
  totalCount?: number
  expansionCount?: number
  ratedOsmCount?: number
  ratingMatchCount?: number
  ratingCatalogCount?: number
  ratingSnapshots?: { province: string; date: string; matched: number; total: number }[]
  regionCounts?: Record<string, number>
  sources?: { id: string; name: string; name_en?: string; url: string; license: string; count: number; matchedCount?: number; role?: 'places' | 'ratings'; snapshot?: string }[]
}
