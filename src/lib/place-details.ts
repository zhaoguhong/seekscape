import type { ScenicArea } from './place-types.ts'

export interface PlaceDetails {
  slug: string
  fields: Partial<ScenicArea>
}

// A new selection can render before the prior request's effect is cleaned up.
export function mergePlaceDetails(base: ScenicArea | undefined, details: PlaceDetails | null): ScenicArea | undefined {
  if (!base) return undefined
  const fields = details?.slug === base.slug ? details.fields : {}
  return { ...base, ...fields, guide_links: { ...base.guide_links, ...fields.guide_links } }
}
