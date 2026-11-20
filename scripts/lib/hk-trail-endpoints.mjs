import { geographicDistance, normalizeName } from './rating-match.mjs'

export function matchTrailEndpoints(places, features, simplify) {
  const routes = places.filter(p => p.province_zh === '香港特别行政区' && p.trail_kind === 'route')
  const byName = new Map()
  for (const p of routes) {
    const names = new Set([p.name_en,p.name_zh,...p.aliases ?? []].filter(Boolean).map(normalizeName))
    for (const name of names) {
      if (!byName.has(name)) byName.set(name,[])
      byName.get(name).push(p)
    }
  }
  const pending = new Map(), audit = [], patches = {}
  for (const {attributes:a,geometry} of features) {
    const section = Number(a.SECTION_NO)
    const names = [a.TRAIL_NAME_EN+(section ? ' Section '+section : ''), a.TRAIL_NAME_TC+(section ? '第'+section+'段' : '')]
    const candidates = new Set(names.flatMap(n=>byName.get(normalizeName(n)) ?? []))
    const near = [...candidates].filter(p=>geometry.paths.some(path=>path.some(([longitude,latitude])=>
      geographicDistance(p,{longitude,latitude}) <= .35)))
    const row = {id:a.TRAIL_ID,section, names, candidates:[...candidates].map(p=>p.slug)}
    const link = a.WEBSITE?.trim()
    if (near.length !== 1 || ![a.STARTpt_EN,a.STARTpt_TC,a.FINISHpt_EN,a.FINISHpt_TC].every(s=>s?.trim()) ||
        !/^https:\/\/www\.hiking\.gov\.hk\/trail\//.test(link ?? '')) {
      audit.push({...row,status:near.length !== 1 ? 'unresolved-identity' : 'missing-source-fields'})
      continue
    }
    const slug = near[0].slug
    if (!pending.has(slug)) pending.set(slug,[])
    pending.get(slug).push({row, endpoints:{id:a.TRAIL_ID,source_url:link,
      start:{zh:simplify(a.STARTpt_TC.trim()),en:a.STARTpt_EN.trim()},
      finish:{zh:simplify(a.FINISHpt_TC.trim()),en:a.FINISHpt_EN.trim()}}})
  }
  for (const [slug,entries] of pending) {
    for (const {row,endpoints} of entries) {
      audit.push({...row,slug,status:entries.length===1 ? 'matched' : 'multiple-source-routes'})
      if (entries.length===1) patches[slug]=endpoints
    }
  }
  return {patches,audit}
}
