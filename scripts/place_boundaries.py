"""Reuse verified administrative identities and polygons for new place sources."""
import json
import pathlib
import re
import shapely
from shapely.geometry import Point, shape
from shapely.strtree import STRtree

ROOT = pathlib.Path(__file__).resolve().parent.parent
CACHE = ROOT / '.cache/osm'


class PlaceBoundaries:
    def __init__(self):
        cache = CACHE / 'place-boundaries.json'
        self.regions = json.loads((CACHE / 'regions.json').read_text())
        self.parents = json.loads((CACHE / 'admin-parents.json').read_text())
        self.identities = json.loads((CACHE / 'province-identities.json').read_text())
        source_files = [CACHE / f'{identifier}-candidates.json' for identifier in ['china', 'taiwan', 'zhejiang']]
        if cache.exists() and cache.stat().st_mtime >= max(path.stat().st_mtime for path in source_files):
            data = json.loads(cache.read_text())
        else:
            data = []
            seen = set()
            for identifier in ['china', 'taiwan', 'zhejiang']:
                raw = json.loads((CACHE / f'{identifier}-candidates.json').read_text())
                for b in raw['boundaries']:
                    if b['id'] not in seen:
                        data.append({**b, 'extract': identifier})
                        seen.add(b['id'])
            cache.write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')))
        normalize = lambda s: re.sub(r'[\s\-_]', '', s).lower()
        aliases = {normalize(n): r['id'] for r in self.regions for n in [r['id'], r['name_zh'], r['name_en'], *r['aliases']]}
        codes = dict(zip(['BJ','TJ','HE','SX','NM','LN','JL','HL','SH','JS','ZJ','AH','FJ','JX','SD','HA','HB','HN','GD','GX','HI','CQ','SC','GZ','YN','XZ','SN','GS','QH','NX','XJ','TW','HK','MO'], [r['id'] for r in self.regions]))
        self.provinces, self.cities, self.districts = [], [], []
        children = []
        for b in data:
            tags = b['tags']
            geom = shape(b['geometry'])
            if not geom.is_valid:
                geom = shapely.make_valid(geom)
            rid = codes.get(tags.get('ISO3166-2', '').removeprefix('CN-'))
            if not rid and tags.get('admin_level') in ['3','4']:
                rid = next((aliases[normalize(tags[k])] for k in ['name:zh-Hans','name:zh','name','name:en'] if k in tags and normalize(tags[k]) in aliases), None)
            if rid:
                self.provinces.append(({'region_id': rid}, geom))
            elif tags.get('admin_level') == '5' or (b['extract'] == 'taiwan' and tags.get('admin_level') == '4'):
                children.append(('city', tags, geom))
            elif tags.get('admin_level') == '6':
                children.append(('district', tags, geom))
        fallback = json.loads((CACHE / 'region-boundaries.json').read_text())
        self.fallback = []
        for f in fallback['features']:
            name = f['properties']['shapeName'].replace('Guangzhou Province', 'Guangdong Province')
            rid = next(r['id'] for r in self.regions if name.startswith(r['name_en']) or (r['id']=='macao' and name.startswith('Macau')))
            self.fallback.append(({'region_id': rid}, shape(f['geometry'])))
        self.province_tree = STRtree([v[1] for v in self.provinces])
        self.fallback_tree = STRtree([v[1] for v in self.fallback])
        for kind, tags, geom in children:
            identities = self.ancestors(tags.get('wikidata'))
            rid = next(iter(identities)) if len(identities) == 1 else self.direct(geom.representative_point())
            if rid:
                target = self.cities if kind == 'city' else self.districts
                target.append(({**tags, 'region_id': rid, 'verified': len(identities)==1}, geom))
        self.city_tree = STRtree([v[1] for v in self.cities])
        self.district_tree = STRtree([v[1] for v in self.districts])
        for _, geom in [*self.provinces, *self.cities, *self.districts, *self.fallback]:
            shapely.prepare(geom)

    def ancestors(self, qid, seen=None):
        if qid in self.identities:
            return {self.identities[qid]}
        seen = set() if seen is None else seen
        if not qid or qid in seen:
            return set()
        return set().union(*(self.ancestors(p, seen | {qid}) for p in self.parents.get(qid, {}).get('parents', [])))

    @staticmethod
    def contains(items, tree, point):
        return [items[int(i)] for i in tree.query(point) if items[int(i)][1].covers(point)]

    def direct(self, point):
        choices = self.contains(self.provinces, self.province_tree, point) or self.contains(self.fallback, self.fallback_tree, point)
        return min(choices, key=lambda v: v[1].area)[0]['region_id'] if choices else None

    @staticmethod
    def name(tags):
        return tags.get('name:zh-Hans') or tags.get('name:zh') or tags.get('name') or ''

    def assign(self, lon, lat):
        if not (73 <= lon <= 136 and 18 <= lat <= 54):
            return None
        point = Point(lon, lat)
        cities = self.contains(self.cities, self.city_tree, point)
        districts = self.contains(self.districts, self.district_tree, point)
        verified = [v for v in districts if v[0]['verified']] or [v for v in cities if v[0]['verified']]
        rid = min(verified, key=lambda v:v[1].area)[0]['region_id'] if verified else self.direct(point)
        if not rid:
            return None
        cities = [v for v in cities if v[0]['region_id']==rid]
        districts = [v for v in districts if v[0]['region_id']==rid]
        city = min(cities, key=lambda v:v[1].area)[0] if cities else {}
        district = min(districts, key=lambda v:v[1].area)[0] if districts else {}
        if not city and district.get('wikidata'):
            for p in self.parents.get(district['wikidata'], {}).get('parents', []):
                entry = self.parents.get(p, {})
                if p not in self.identities and re.search(r'市$|自治州$|地区$|盟$', entry.get('name_zh','')):
                    city = {'name': entry['name_zh'], 'name:en': entry.get('name_en','')}
                    break
        region = next(r for r in self.regions if r['id']==rid)
        return {'region_id': rid, 'province_zh': region['name_zh'], 'province_en': region['name_en'], 'city_zh': self.name(city), 'city_en': city.get('name:en','').removesuffix(' City'), 'district_zh': self.name(district)}
