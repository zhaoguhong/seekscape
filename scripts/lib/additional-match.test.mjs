import { test } from 'node:test'
import assert from 'node:assert/strict'
import { classifyOverturePlace, cleanChinesePlaceName, matchAdditionalPlace, overtureAdmissionReason } from './additional-match.mjs'

const peak = { slug: 'new-summit', name_zh: '玉山', latitude: 23.47, longitude: 120.96, categories: ['mountain'], scope: 'spot', subtype: 'peak' }
test('a provider trail label does not turn a summit or bridge into a route', () => {
  assert.deepEqual(classifyOverturePlace(['hiking','trail'],'港仔尾山西峰'), ['mountain','peak'])
  assert.deepEqual(classifyOverturePlace(['park','nature_reserve'],'玉山国家公园-瓦拉米步道'), ['hiking','trail'])
  assert.deepEqual(classifyOverturePlace(['hiking','trail'],'瓦拉米步道(山风一号吊桥)'), ['attraction','bridge'])
  assert.deepEqual(classifyOverturePlace(['water','lake'],'杭州西湖六合塔'), ['culture','heritage'])
  assert.deepEqual(classifyOverturePlace(['mountain','mountain'],'天台山国清寺'), ['religious','religious'])
  assert.deepEqual(classifyOverturePlace(['mountain','mountain'],'国清寺环山步道'), ['hiking','trail'])
  const facility={ ...peak, name_zh:'清华大学物理馆', province_zh:'北京市',city_zh:'北京市',categories:['museum'] }
  assert.equal(overtureAdmissionReason(facility,new Set(),new Set()),'non-travel-business-or-facility')
  assert.equal(overtureAdmissionReason({...facility,name_zh:'清华大学艺术博物馆'},new Set(),new Set()),undefined)
})
test('natural duplicates use the effective scope of older curated records', () => {
  const older = { ...peak, slug: 'curated-summit', scope: undefined }
  assert.equal(matchAdditionalPlace(peak, [older], 'geonames').place.slug, older.slug)
})
test('a named summit stays separate from its park and hiking route', () => {
  const park = { ...peak, slug: 'park', categories: ['park'], scope: 'site' }
  const trail = { ...peak, slug: 'trail', categories: ['hiking'], scope: 'trail' }
  assert.deepEqual(matchAdditionalPlace(peak, [park, trail], 'geonames'), {})
})
test('same-name cultural category conflicts are quarantined and homophones never merge', () => {
  const memorial = { ...peak, name_zh: '海军诞生地纪念馆', categories: ['culture'] }
  const museum = { ...memorial, slug: 'museum', categories: ['museum'] }
  assert.equal(matchAdditionalPlace(memorial, [museum], 'geonames').reason, 'same-name-nearby-classification-conflict')
  assert.deepEqual(matchAdditionalPlace(peak, [{ ...peak, name_zh: '雨山', pinyin: 'yu shan' }], 'geonames'), {})
})
test('mixed names retain Chinese identity and city labels cannot masquerade as scenic places', () => {
  assert.equal(cleanChinesePlaceName('Karakul Lake 喀拉库勒湖'), '喀拉库勒湖')
  assert.equal(cleanChinesePlaceName('香妃墓 Apak Khoja Mausoleum'), '香妃墓')
  assert.equal(cleanChinesePlaceName('杭州 Hello Kitty 乐园'), '杭州 Hello Kitty 乐园')
  assert.equal(cleanChinesePlaceName('桐庐静庐澜栅酒店。'), '桐庐静庐澜栅酒店')
  const cities = new Set(['丽江','景洪'])
  const oldTown = { ...peak, name_zh:'云南丽江古城', province_zh:'云南省', city_zh:'景洪市', categories:['culture'] }
  assert.equal(overtureAdmissionReason(oldTown,new Set(),cities), 'name-city-coordinate-conflict')
  assert.equal(overtureAdmissionReason({ ...oldTown, name_zh:'景洪市' },new Set(['景洪市']),cities), 'administrative-region-or-non-place-entity')
  assert.equal(overtureAdmissionReason({ ...oldTown, name_zh:'景洪森林公园' },new Set(),cities), undefined)
  assert.equal(overtureAdmissionReason({ ...oldTown, name_zh:'丽江景区' },new Set(),cities), 'name-city-coordinate-conflict')
})
test('a displaced new record cannot duplicate a known museum or certified scenic entity', () => {
  const museum={ ...peak, name_zh:'自然历史博物馆',categories:['museum'],slug:'known-museum' }
  assert.equal(matchAdditionalPlace({...museum,slug:'new-museum',longitude:122},[museum],'overture').reason,'named-entity-coordinate-conflict')
  const lake={...peak,name_zh:'西湖',categories:['water'],scope:'site',grade:'5A'}
  assert.equal(matchAdditionalPlace({...lake,grade:null,scope:'spot',longitude:122},[lake],'overture').reason,'named-entity-coordinate-conflict')
})
