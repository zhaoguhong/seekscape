import assert from 'node:assert/strict'

const routes = [
  ['hk','hong-kong-trail','港岛径','Hong Kong Trail',8],
  ['lt','lantau-trail','凤凰径','Lantau Trail',12],
  ['mc','maclehose-trail','麦理浩径','MacLehose Trail',10],
  ['ws','wilson-trail','卫奕信径','Wilson Trail',10],
]

export function addHongKongTrailThemes(guide, catalog) {
  const sections = new Map(catalog.filter(p=>p.trail_endpoints).map(p=>[p.trail_endpoints.id,p]))
  for (const [prefix,id,zh,en,count] of routes) {
    const members = []
    for (let section=1; section<=count; section++) {
      const place = sections.get(prefix+'_'+section)
      assert(place,'Missing official section '+prefix+'_'+section)
      const {start,finish} = place.trail_endpoints
      guide.places[place.slug] ??= {
        name:{zh:`${zh}第${section}段`,en:`${en} Section ${section}`},
        description:{zh:`本段从${start.zh}到${finish.zh}。`,en:`This section runs from ${start.en} to ${finish.en}.`},
      }
      members.push(place.slug)
    }
    const start=sections.get(prefix+'_1').trail_endpoints.start
    const finish=sections.get(prefix+'_'+count).trail_endpoints.finish
    const loop = start.zh===finish.zh
    guide.themes.push({id,name:{zh,en},scope:'region',kind:'documented',topics:['hiking'],
      description:{
        zh:loop ? `${zh}从${start.zh}出发，分为${count}段，最后一段回到${finish.zh}。` : `${zh}共${count}段，从${start.zh}至${finish.zh}。点开各段可查看起点和终点。`,
        en:loop ? `The ${count} sections of the ${en} form a circuit from ${start.en}.` : `The ${en} runs from ${start.en} to ${finish.en} in ${count} sections. Select a section for its endpoints.`,
      },members,source:'https://data.gov.hk/en-data/dataset/hk-afcd-afcdlist-hikingtrailscp'})
  }
}
