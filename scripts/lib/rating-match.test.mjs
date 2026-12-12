import { namesFacility } from '../../src/lib/rating-subject.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ratingNameVariants, selectRatingMatch, gradePatch } from './rating-match.mjs'
const record={name_zh:'杭州市西湖景区',province_zh:'浙江省',city_zh:'杭州市',district_zh:'西湖区',grade:'5A',snapshot:'2024-12-31',source_url:'https://ct.zj.gov.cn/list'}
const lake={slug:'west-lake',name_zh:'西湖风景名胜区',province_zh:'浙江省',city_zh:'杭州市',district_zh:'西湖区',latitude:30.25,longitude:120.15,scope:'site',subtype:'attraction',grade:null}
test('a scenic designation cannot be assigned to a same-named peak, trail or another city',()=>{
  for(const p of [{...lake,subtype:'peak'},{...lake,subtype:'range'},{...lake,scope:'trail'},{...lake,city_zh:'宁波市'},{...lake,district_zh:'上城区'},{...lake,city_zh:'',district_zh:''}])assert.equal(selectRatingMatch(record,[p]).place,undefined)
  assert.equal(selectRatingMatch(record,[lake]).place.slug,lake.slug)
})
test('a named water body or cave entrance remains a review candidate without a site designation', () => {
  for (const subtype of ['lake', 'cave_entrance']) {
    const candidate = { ...lake, subtype, slug: 'component' }
    assert.deepEqual(selectRatingMatch(record, [candidate]), {
      reason: 'designation-scope-unverified', candidates: ['component'],
    })
  }
})
test('official city suffix variations match, while distant namesakes remain unresolved',()=>{
  assert.equal(selectRatingMatch({...record,city_zh:'杭州'},[lake]).place.slug,lake.slug)
  assert.equal(selectRatingMatch(record,[lake,{...lake,slug:'another-west-lake',longitude:120.25}]).reason,'ambiguous-name')
})
test('old provincial snapshots cannot downgrade a newer national scenic designation',()=>{
  assert.equal(gradePatch({...lake,grade:'5A',grade_snapshot:'2026-08-04'},{...record,grade:'4A'}),undefined)
  assert.equal(gradePatch(lake,{...record,grade:'3A'}).grade,'3A')
})
test('name cleanup retains meaningful province names and never matches generic museum names',()=>{
  assert.ok(ratingNameVariants('浙江省杭州市富阳区景区名称富春桃源景区',{...record,district_zh:'富阳区'}).includes('富春桃源'))
  assert.ok(!ratingNameVariants('浙江美术馆',record).includes('美术馆'))
  assert.ok(ratingNameVariants('桐乡乌镇古镇旅游区',{province_zh:'浙江省',city_zh:'嘉兴市',district_zh:'桐乡市'}).includes('乌镇'))
})

test('an administrative match does not give a facility the grade of its parent attraction', () => {
  for (const name_en of ['West Lake Ticket Office', 'West Lake Visitors Centre', 'Parking Lot']) {
    assert.deepEqual(selectRatingMatch(record, [{ ...lake, name_en }]), {
      reason: 'facility-name-conflict', candidates: [lake.slug],
    })
  }
  assert.ok(namesFacility({name_zh: '西湖景区游客服务中心'}))
  assert.ok(!namesFacility({name_zh: '东门屿', name_en: 'East Gate'}))
})
