"""Assign OSM places to the 34-region catalog using polygons, never map extents."""
import collections
import json
import pathlib
import re

import shapely
from shapely.geometry import Point, shape
from shapely.strtree import STRtree

ROOT = pathlib.Path(__file__).resolve().parent.parent
CACHE = ROOT / '.cache/osm'
regions = json.loads((CACHE / 'regions.json').read_text())


def normalize(s):
    return re.sub(r'[\s\-_]', '', s).lower()


aliases = {normalize(name): r['id'] for r in regions
           for name in [r['id'], r['name_zh'], r['name_en'], r['pinyin'], *r['aliases']]}
codes = dict(zip(['BJ','TJ','HE','SX','NM','LN','JL','HL','SH','JS','ZJ','AH','FJ','JX','SD','HA','HB','HN','GD','GX','HI','CQ','SC','GZ','YN','XZ','SN','GS','QH','NX','XJ','TW','HK','MO'],
                 [r['id'] for r in regions]))
admin_parents = json.loads((CACHE / 'admin-parents.json').read_text())
province_identities = json.loads((CACHE / 'province-identities.json').read_text())


def ancestor_regions(identifier, visited=None):
    if identifier in province_identities:
        return {province_identities[identifier]}
    visited = set() if visited is None else visited
    if not identifier or identifier in visited:
        return set()
    visited = visited | {identifier}
    return set().union(*(ancestor_regions(p, visited) for p in admin_parents.get(identifier, {}).get('parents', [])))


def parent_city(tags):
    for identifier in admin_parents.get(tags.get('wikidata'), {}).get('parents', []):
        entry = admin_parents.get(identifier, {})
        name = entry.get('name_zh') or ''
        if identifier not in province_identities and re.search(r'市$|自治州$|地区$|地區$|盟$', name):
            return {'name': name, 'name:zh': name, 'name:en': entry.get('name_en') or '', 'wikidata': identifier}
    return None


def region_for(tags):
    if tags.get('admin_level') not in {'3', '4'}:
        return None
    code = tags.get('ISO3166-2', '').removeprefix('CN-')
    if code in codes:
        return codes[code]
    for key in ('name:zh-Hans', 'name:zh', 'name', 'name:en'):
        if normalize(tags.get(key, '')) in aliases:
            return aliases[normalize(tags[key])]
    return None


def geometry(raw):
    geom = shape(raw)
    if not geom.is_valid:
        geom = shapely.make_valid(geom)
    return geom


# geoBoundaries CHN ADM1 has all 34 regions. Its 2019 geometry is a fallback
# for incomplete OSM relations only; it is never rendered as an official border.
fallback = json.loads((CACHE / 'region-boundaries.json').read_text())
fallback_polys = []
for f in fallback['features']:
    name = f['properties']['shapeName']
    # Correct an upstream label typo, using the known 34-region catalog.
    if name == 'Guangzhou Province':
        name = 'Guangdong Province'
    candidates = [r for r in regions if name.startswith(r['name_en']) or
                  (r['id'] == 'macao' and name.startswith('Macau'))]
    if len(candidates) != 1:
        raise ValueError(f'Unrecognized administrative area: {name}')
    fallback_polys.append((candidates[0]['id'], geometry(f['geometry'])))
if len({r for r, _ in fallback_polys}) != 34:
    raise ValueError('Incomplete administrative fallback')

osm_polys = []
city_polys = []
county_polys = []
points = {}
snapshots = {}
errors = {}
seen_boundaries = set()
for identifier in ('china', 'taiwan', 'zhejiang'):
    data = json.loads((CACHE / f'{identifier}-candidates.json').read_text())
    snapshots[identifier] = data['snapshot']
    errors[identifier] = data['geometryErrors']
    for b in data['boundaries']:
        if b['id'] in seen_boundaries:
            continue
        seen_boundaries.add(b['id'])
        tags = b['tags']
        geom = geometry(b['geometry'])
        rid = region_for(tags)
        if rid:
            osm_polys.append((rid, geom))
        elif tags.get('admin_level') == '5' or (identifier == 'taiwan' and tags.get('admin_level') == '4'):
            city_polys.append((tags, geom))
        elif tags.get('admin_level') == '6':
            county_polys.append((tags, geom))
    for p in data['places']:
        # National and focus extracts share permanent OSM IDs.
        if p['id'] not in points:
            points[p['id']] = p
    del data


def contains(items, tree, point):
    return [items[int(i)] for i in tree.query(point) if items[int(i)][1].covers(point)]


for _, geom in [*osm_polys, *fallback_polys, *city_polys, *county_polys]:
    shapely.prepare(geom)
province_tree = STRtree([g for _, g in osm_polys])
fallback_tree = STRtree([g for _, g in fallback_polys])


def direct_region(point):
    primary = contains(osm_polys, province_tree, point)
    if primary:
        # HK / Macao can be covered by a broader extract polygon. Prefer the
        # smallest actual polygon, rather than the first navigation rectangle.
        return min(primary, key=lambda v: v[1].area)[0], 'osm-boundary'
    secondary = contains(fallback_polys, fallback_tree, point)
    if secondary:
        return min(secondary, key=lambda v: v[1].area)[0], 'geoboundaries'
    return None, None


def assign_child(items):
    result = []
    for tags, geom in items:
        identities = ancestor_regions(tags.get('wikidata'))
        verified = len(identities) == 1
        rid = next(iter(identities)) if verified else direct_region(geom.representative_point())[0]
        if rid:
            result.append(({'region_id': rid, 'identity_verified': verified, **tags}, geom))
    return result


cities = assign_child(city_polys)
counties = assign_child(county_polys)
city_tree = STRtree([g for _, g in cities])
county_tree = STRtree([g for _, g in counties])
accepted = []
rejected = []
assignment_methods = collections.Counter()
for row in points.values():
    lon, lat = row['point']
    if not (73 <= lon <= 136 and 18 <= lat <= 54):
        rejected.append({'id': row['id'], 'name': row['tags'].get('name'), 'reason': 'outside-map-domain'})
        continue
    point = Point(lon, lat)
    city = contains(cities, city_tree, point)
    county = contains(counties, county_tree, point)
    verified_county = [v for v in county if v[0]['identity_verified']]
    verified_city = [v for v in city if v[0]['identity_verified']]
    # Accurate city/county polygons can cover islands missing from an incomplete
    # province relation or the coarse fallback; preserve the actual polygon's
    # parent assignment instead of assigning the nearest region by distance.
    primary = contains(osm_polys, province_tree, point)
    if verified_county:
        rid = min(verified_county, key=lambda v: v[1].area)[0]['region_id']
        method = 'osm-district+wikidata-parent'
    elif verified_city:
        rid = min(verified_city, key=lambda v: v[1].area)[0]['region_id']
        method = 'osm-city+wikidata-parent'
    elif primary:
        rid = min(primary, key=lambda v: v[1].area)[0]
        method = 'osm-boundary'
    elif city:
        rid = min(city, key=lambda v: v[1].area)[0]['region_id']
        method = 'osm-city-boundary'
    elif county:
        rid = min(county, key=lambda v: v[1].area)[0]['region_id']
        method = 'osm-district-boundary'
    else:
        rid, method = direct_region(point)
    if not rid:
        rejected.append({'id': row['id'], 'name': row['tags'].get('name'), 'reason': 'no-administrative-polygon'})
        continue
    city = [v for v in city if v[0]['region_id'] == rid]
    county = [v for v in county if v[0]['region_id'] == rid]
    row['region_id'] = rid
    row['administrative_source'] = method
    if city:
        row['city'] = min(city, key=lambda v: v[1].area)[0]
    if county:
        row['district'] = min(county, key=lambda v: v[1].area)[0]
        if not city:
            parent = parent_city(row['district'])
            if parent:
                row['city'] = parent
    accepted.append(row)
    assignment_methods[method] += 1

report = {'snapshots': snapshots, 'rawUniquePlaces': len(points), 'assignedPlaces': len(accepted),
          'rejectedCount': len(rejected), 'rejectionReasons': dict(collections.Counter(p['reason'] for p in rejected)),
          'administrativeSources': dict(assignment_methods), 'geometryErrors': errors,
          'osmProvincePolygons': sorted({r for r, _ in osm_polys}),
          'fallback': {k: fallback['metadata'].get(k) for k in
                       ('boundaryID', 'boundaryLicense', 'boundaryYearRepresented', 'gjDownloadURL')}}
(CACHE / 'assigned-places.json').write_text(json.dumps(accepted, ensure_ascii=False, separators=(',', ':')))
(CACHE / 'assignment-audit.json').write_text(json.dumps(report, ensure_ascii=False, indent=2))
(CACHE / 'rejected-places.json').write_text(json.dumps(rejected, ensure_ascii=False, separators=(',', ':')))
print(json.dumps(report, ensure_ascii=False), flush=True)
print('By region:', dict(collections.Counter(p['region_id'] for p in accepted)), flush=True)
