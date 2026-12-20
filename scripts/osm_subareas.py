"""Join OSM representative points to explicit administrative subareas, offline."""

from collections import Counter
import gzip
import json
from math import isfinite

import osmium
import shapely

from data_provenance import ROOT, artifact, atomic, read_json


EXTRACT = ROOT / '.cache/osm/taiwan.osm.pbf'
PLACES = ROOT / 'public/data/osm-places.json.gz'
EVIDENCE = ROOT / '.cache/osm/subarea-evidence.json'
# A conservative exclusion band in the source coordinate units, not a
# statement of positional accuracy. Applies to exterior rings and holes.
EDGE = 0.0001


def read_boundaries(path):
    relations = {}
    processor = osmium.FileProcessor(path, osmium.osm.RELATION).with_filter(
        osmium.filter.TagFilter(('boundary', 'administrative')))
    for rel in processor:
        level = rel.tags.get('admin_level')
        if level not in ('4', '7', '8'):
            continue
        name = rel.tags.get('name:zh-Hans') or rel.tags.get('name:zh') or rel.tags.get('name')
        if not name:
            continue
        record = dict(name=name, nameEn=rel.tags.get('name:en'), level=level, version=rel.version)
        if level == '4':
            # Match the same simplified county/city labels as the OSM import.
            if not rel.tags.get('name:zh-Hans', '').endswith(('市', '县')):
                continue
            record['children'] = [m.ref for m in rel.members if m.type == 'r' and m.role == 'subarea']
        relations[rel.id] = record

    cities = {key: r for key, r in relations.items() if r['level'] == '4'}
    parent = {}
    for key, city in cities.items():
        for child in city['children']:
            level = '7' if city['name'].endswith('市') else '8'
            if child in parent or relations.get(child, {}).get('level') != level:
                raise ValueError(f'Unexpected administrative hierarchy for relation {child}')
            parent[child] = key
    if not parent:
        raise ValueError('No direct administrative subareas in this extract')
    selected = {**cities, **{key: dict(relations[key], parent=value) for key, value in parent.items()}}
    areas = (osmium.FileProcessor(path).with_locations('flex_mem')
             .with_areas(osmium.filter.IdFilter(set(selected)),
                         osmium.filter.TagFilter(('boundary', 'administrative')))
             .with_filter(osmium.filter.EntityFilter(osmium.osm.AREA)))
    factory = osmium.geom.WKBFactory()
    shapes = {}
    for area in areas:
        if area.from_way() or area.orig_id() not in selected:
            continue
        polygon = shapely.from_wkb(bytes.fromhex(factory.create_multipolygon(area)))
        if polygon.is_valid and not polygon.is_empty:
            shapes[area.orig_id()] = polygon
    return selected, shapes


class Subareas:
    def __init__(self, relations, shapes):
        self.relations = relations
        self.cities = {r['name']: key for key, r in relations.items() if 'children' in r}
        if len(self.cities) != sum('children' in r for r in relations.values()):
            raise ValueError('Ambiguous parent name')
        self.shapes = shapes
        self.ids = list(shapes)
        self.edges = {key: shape.boundary for key, shape in shapes.items()}
        self.tree = shapely.STRtree(list(shapes.values()))
        for polygon in shapes.values():
            shapely.prepare(polygon)

    def match(self, place):
        if place.get('scope') not in ('site', 'spot'):
            return 'not-point-scope'
        if place.get('district_zh') and not place.get('district_osm_id'):
            return 'existing-district'
        x, y = place.get('longitude'), place.get('latitude')
        if (place.get('coordinate_status') == 'unverified' or place.get('coordinate_source') != 'openstreetmap'
                or not all(isinstance(n, (int, float)) and isfinite(n) for n in (x, y))
                or abs(x) > 180 or abs(y) > 90):
            return 'unknown-position'
        city = self.cities.get(place.get('city_zh'))
        if not city:
            return 'unknown-parent'
        if city not in self.shapes or any(i not in self.shapes for i in self.relations[city]['children']):
            return 'incomplete-boundary'
        point = shapely.Point(x, y)
        hits = [self.ids[i] for i in self.tree.query(point) if self.shapes[self.ids[i]].covers(point)]
        if city not in hits:
            return 'outside-parent'
        if len(hits) != 2:
            return 'no-child' if len(hits) == 1 else 'ambiguous'
        child = next(i for i in hits if i != city)
        if self.relations[child].get('parent') != city:
            return 'different-parent'
        if any(self.edges[i].distance(point) <= EDGE for i in hits):
            return 'near-boundary'
        return child


def main():
    with osmium.io.Reader(str(EXTRACT)) as reader:
        version = reader.header().get('osmosis_replication_timestamp')
    if not version or version != read_json(ROOT / 'public/data/metadata.json')['osmSnapshot']:
        raise ValueError('OSM extract and published catalog have different snapshots')
    relations, shapes = read_boundaries(EXTRACT)
    index = Subareas(relations, shapes)
    with gzip.open(PLACES) as source:
        rows = json.load(source)
    decisions = {p['slug']: index.match(p) for p in rows if p['province_zh'] == '台湾省'
                 and p['source_id'] == 'openstreetmap'}
    counts = Counter(value if isinstance(value, str) else 'match' for value in decisions.values())
    evidence = dict(snapshot=version, inputSha256=artifact(PLACES)['sha256'],
                    extractSha256=artifact(EXTRACT)['sha256'], edgeDegrees=EDGE,
                    missing=sorted(set(relations) - set(shapes)), relations=relations, decisions=decisions)
    atomic(EVIDENCE, evidence)
    print('OSM administrative subareas', counts, 'unavailable geometries', evidence['missing'])


if __name__ == '__main__':
    main()
