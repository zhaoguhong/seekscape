"""Locate official named scenic entities in OSM, including named villages.

The matching stage still checks province, city, district and entity type. This
stage only extracts candidate geometry; it does not assign a rating to a peak.
"""
import json
import hashlib
import pathlib
import re
import osmium
import shapely
from shapely.geometry import LineString
from place_boundaries import PlaceBoundaries

ROOT = pathlib.Path(__file__).resolve().parent.parent
CACHE = ROOT / '.cache/additional'
CACHE.mkdir(parents=True, exist_ok=True)
official_bytes = (ROOT / 'scripts/data/official-ratings.json').read_bytes()
official = json.loads(official_bytes)
signature = hashlib.sha256(official_bytes + pathlib.Path(__file__).read_bytes()).hexdigest()


def key(s):
    return re.sub(r'(?:旅游)?(?:风景名胜区|风景区|旅游景区|景区|旅游区)$', '', re.sub(r'[\s·.，,（）()\-_]', '', s))


wanted = set()
for r in official:
    name = r['name_zh'].replace('景区名称', '')
    wanted.add(key(name))
    for prefix in [r['province_zh'], r['city_zh'], r['city_zh'].removesuffix('市'), r['district_zh']]:
        if prefix and name.startswith(prefix):
            name = name[len(prefix):]
            if len(key(name)) >= 3:
                wanted.add(key(name))


def selected(tags):
    names = [tags.get(k, '') for k in ['name', 'name:zh', 'name:zh-Hans', 'official_name', 'alt_name']]
    if not any(key(n) in wanted for s in names for n in s.split(';') if n):
        return False
    if tags.get('access') in ['private','no','military'] or tags.get('foot') == 'no':
        return False
    if tags.get('highway') or tags.get('natural') in ['peak','hill','ridge','saddle'] or tags.get('railway'):
        return False
    if tags.get('disused')=='yes' or tags.get('abandoned')=='yes':
        return False
    # Accommodation, commercial offices and village labels must not become
    # tourist points merely because their name resembles an official entity.
    return bool(tags.get('place') in ['village','hamlet','town'] or tags.get('tourism') in ['attraction','museum','gallery','zoo','theme_park','aquarium'] or tags.get('leisure') in ['park','garden','nature_reserve'] or tags.get('historic') or tags.get('amenity')=='place_of_worship' or tags.get('landuse') in ['forest','recreation_ground'])


boundaries = PlaceBoundaries()
points = {}
factory = osmium.geom.WKBFactory()
for identifier in ['china','taiwan']:
    source = ROOT / f'.cache/osm/{identifier}.osm.pbf'
    subset = CACHE / f'{identifier}-rated.osm.pbf'
    signature_file = CACHE / f'{identifier}-rated-signature.txt'
    source_signature = hashlib.sha256(f'{signature}:{source.stat().st_size}:{source.stat().st_mtime_ns}'.encode()).hexdigest()
    if not subset.exists() or not signature_file.exists() or signature_file.read_text() != source_signature:
        with osmium.BackReferenceWriter(subset, source, overwrite=True, relation_depth=1) as writer:
            for obj in osmium.FileProcessor(source).with_filter(osmium.filter.KeyFilter('name','name:zh','name:zh-Hans','official_name','alt_name')):
                if selected(dict(obj.tags)):
                    writer.add(obj)
        print(f'{identifier}: extracted matching name candidates', flush=True)
        signature_file.write_text(source_signature)
    processor = osmium.FileProcessor(subset).with_locations('flex_mem').with_areas().with_filter(osmium.filter.KeyFilter('name','name:zh','name:zh-Hans'))
    for obj in processor:
        tags = dict(obj.tags)
        if not selected(tags):
            continue
        try:
            if obj.is_area():
                geom = shapely.from_wkb(bytes.fromhex(factory.create_multipolygon(obj)))
                point = geom.representative_point()
                oid = f"{'way' if obj.from_way() else 'relation'}/{obj.orig_id()}"
            elif obj.is_node():
                point = shapely.Point(obj.location.lon, obj.location.lat)
                oid = f'node/{obj.id}'
            elif obj.is_way():
                geom = LineString([(n.lon,n.lat) for n in obj.nodes if n.location.valid()])
                point = geom.interpolate(.5, normalized=True)
                oid = f'way/{obj.id}'
            else:
                continue
            admin = boundaries.assign(point.x, point.y)
            if admin and admin['province_zh'] in {r['province_zh'] for r in official}:
                points[oid] = {'id': oid, 'latitude': point.y, 'longitude': point.x, 'tags': tags, **admin}
        except (ValueError,RuntimeError,osmium.InvalidLocationError):
            continue
(CACHE / 'rated-osm-candidates.json').write_text(json.dumps(list(points.values()), ensure_ascii=False))
print(f'Official scenic names: {len(points)} mapped candidates', flush=True)
