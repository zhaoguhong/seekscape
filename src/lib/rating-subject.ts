// A translated label can narrow a seemingly exact match to a facility.
// Do not reject generic "gate" or "center" names, which may be landmarks.
const facility = /(?:售票(?:厅|处|点|窗口)|检票口|游客(?:服务)?中心|停车场|\b(?:ticket (?:office|booth|counter)|visitor(?:s|['’]s)? cent(?:er|re)|car park|parking lot))$/iu

export function namesFacility(place: { name_zh: string; name_en?: string }) {
  return [place.name_zh, place.name_en].some(name => name && facility.test(name.normalize('NFKC').trim()))
}
