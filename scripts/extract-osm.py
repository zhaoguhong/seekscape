"""Extract named travel places and administrative polygons from local OSM PBFs.

Run in the import-only virtual environment; no Python service is used by the site.
All regional extracts use exactly the same admission rules. Source geometry stays
WGS84. A polygon's representative point lies on its surface; it is not an entrance.
"""
import argparse
import collections
import json
import math
import pathlib
import re
import time

import osmium
import shapely
from shapely.geometry import LineString, Point, mapping

ROOT = pathlib.Path(__file__).resolve().parent.parent
CACHE = ROOT / '.cache/osm'
FACTORY = osmium.geom.WKBFactory()
ADMIN_LEVELS = {'3', '4', '5', '6'}
KEEP_TAGS = {
    'name', 'name:zh', 'name:zh-Hans', 'name:zh-Hant', 'name:en',
    'name:zh_pinyin', 'alt_name', 'old_name', 'loc_name', 'official_name',
    'natural', 'waterway', 'tourism', 'leisure', 'historic', 'amenity', 'religion',
    'denomination', 'route', 'highway', 'water', 'ele', 'wikipedia',
    'wikipedia:zh', 'wikipedia:en', 'wikidata', 'access', 'foot', 'fee',
    'wheelchair', 'surface', 'sac_scale', 'trail_visibility', 'addr:city',
    'addr:district', 'addr:province', 'opening_hours',
}


def name_of(tags):
    return (tags.get('name:zh-Hans') or tags.get('name:zh') or
            tags.get('name:zh-Hant') or tags.get('name') or tags.get('name:en', '')).strip()


def classify(tags):
    """Use feature tags, not a name containing 山/湖 or an inherited A rating."""
    name = name_of(tags)
    if not name or len(name) > 100 or re.fullmatch(r'[\d\W_]+', name):
        return None
    if name.lower() in {'peak', 'hill', 'park', 'temple', 'church', 'viewpoint',
                        '山峰', '山', '公园', '公園', '寺庙', '寺廟', '教堂', '景点', '景點', '观景台', '觀景台'}:
        return None
    if tags.get('access') in {'private', 'no', 'military'} or tags.get('foot') == 'no':
        return None
    if any(tags.get(k) == 'yes' for k in ('disused', 'abandoned', 'demolished')):
        return None
    if tags.get('route') in {'hiking', 'foot'}:
        return ('hiking', 'trail', 'trail')
    if tags.get('highway') in {'path', 'footway', 'steps'} and re.search(
            r'步道|古道|绿道|綠道|登山|游步|遊步|健身道|琅珰|琅当|十八涧|十八澗|trail|hiking|greenway', name, re.I):
        return ('hiking', 'trail', 'trail')
    natural = tags.get('natural')
    if natural in {'peak', 'hill', 'volcano', 'ridge', 'saddle', 'valley', 'cave_entrance', 'rock', 'stone'}:
        return ('mountain', natural, 'spot')
    if natural in {'spring', 'hot_spring', 'waterfall', 'beach'}:
        return ('water', natural, 'spot')
    if tags.get('waterway') == 'waterfall':
        return ('water', 'waterfall', 'spot')
    if natural == 'water' and tags.get('water', 'lake') in {'lake', 'pond', 'lagoon'}:
        return ('water', 'lake', 'spot')
    tourism = tags.get('tourism')
    if tourism in {'museum', 'gallery'}:
        return ('museum', tourism, 'spot')
    if tourism == 'viewpoint':
        return ('viewpoint', 'viewpoint', 'spot')
    if tourism in {'zoo', 'theme_park', 'aquarium'}:
        return ('park', tourism, 'site')
    if tags.get('leisure') in {'park', 'garden', 'nature_reserve'}:
        return ('park', tags['leisure'], 'site')
    if tags.get('amenity') == 'place_of_worship':
        return ('religious', 'religious', 'spot')
    if tags.get('historic') in {'castle', 'ruins', 'archaeological_site', 'monument',
                               'memorial', 'city_gate', 'fort', 'building', 'yes',
                               'manor', 'wayside_shrine', 'tomb', 'pagoda'}:
        return ('culture', 'heritage', 'spot')
    if tourism == 'attraction':
        return ('attraction', 'attraction', 'spot')
    return None


def is_admin(tags):
    return tags.get('boundary') == 'administrative' and tags.get('admin_level') in ADMIN_LEVELS


def create_subset(source, target):
    count = collections.Counter()
    start = time.time()
    with osmium.BackReferenceWriter(target, source, overwrite=True, relation_depth=2) as writer:
        processor = osmium.FileProcessor(source).with_filter(osmium.filter.KeyFilter(
            'name', 'name:zh', 'name:zh-Hans', 'name:zh-Hant', 'name:en'))
        for obj in processor:
            tags = dict(obj.tags)
            if (obj.is_relation() and is_admin(tags)) or classify(tags):
                writer.add(obj)
                count[obj.type_str()] += 1
        print(f'{source.stem}: selected {dict(count)}; resolving geometry references', flush=True)
    print(f'{source.stem}: subset {target.stat().st_size / 1048576:.1f} MB, {time.time()-start:.1f}s', flush=True)


def coordinates(obj):
    if obj.is_node():
        return [obj.location.lon, obj.location.lat] if obj.location.valid() else None
    if obj.is_way():
        points = [(n.lon, n.lat) for n in obj.nodes if n.location.valid()]
        if len(points) < 2:
            return None
        line = LineString(points)
        # Closed ways are replaced below by their assembled area's surface point.
        point = line.interpolate(0.5, normalized=True)
        return [point.x, point.y]
    return None


def geodesic_length(points):
    total = 0
    for (x1, y1), (x2, y2) in zip(points, points[1:]):
        rad = math.pi / 180
        a = math.sin((y2-y1)*rad/2)**2 + math.cos(y1*rad)*math.cos(y2*rad)*math.sin((x2-x1)*rad/2)**2
        total += 12742 * math.asin(min(1, math.sqrt(a)))
    return total


def extract(identifier, refresh, subset_override=None, output_override=None):
    source = CACHE / f'{identifier}.osm.pbf'
    subset = subset_override or CACHE / f'{identifier}-travel.osm.pbf'
    output = output_override or CACHE / f'{identifier}-candidates.json'
    if not source.exists():
        raise FileNotFoundError(f'Download {source.name} first')
    if refresh or not subset.exists() or (not subset_override and subset.stat().st_mtime < max(source.stat().st_mtime, pathlib.Path(__file__).stat().st_mtime)):
        create_subset(source, subset)
    places = {}
    boundaries = []
    routes = {}
    errors = collections.Counter()
    processor = osmium.FileProcessor(subset).with_locations('flex_mem').with_areas(
        osmium.filter.TagFilter(('boundary', 'administrative'), ('type', 'multipolygon')),
    ).with_filter(osmium.filter.KeyFilter('name', 'name:zh', 'name:zh-Hans', 'name:zh-Hant', 'name:en'))
    for obj in processor:
        tags = dict(obj.tags)
        try:
            if obj.is_area():
                geom = shapely.from_wkb(bytes.fromhex(FACTORY.create_multipolygon(obj)))
                if not geom.is_valid:
                    geom = shapely.make_valid(geom)
                if geom.is_empty:
                    continue
                if is_admin(tags):
                    boundaries.append({'id': obj.orig_id(), 'tags': {k: v for k, v in tags.items()
                        if k in {'name', 'name:zh', 'name:zh-Hans', 'name:en', 'admin_level', 'ISO3166-2', 'wikidata'}},
                        'geometry': mapping(geom)})
                kind = classify(tags)
                if kind:
                    point = geom.representative_point()
                    key = f"{'way' if obj.from_way() else 'relation'}/{obj.orig_id()}"
                    places[key] = {'id': key, 'point': [point.x, point.y], 'kind': kind,
                                   'tags': {k: v for k, v in tags.items() if k in KEEP_TAGS}, 'position_kind': 'representative'}
                continue
            kind = classify(tags)
            if not kind:
                continue
            key = f'{obj.type_str()}/{obj.id}'
            # type_str returns n/w/r; use permanent full OSM URLs/IDs.
            key = f"{ {'n': 'node', 'w': 'way', 'r': 'relation'}.get(obj.type_str(), obj.type_str()) }/{obj.id}"
            if obj.is_relation():
                if kind[0] == 'hiking':
                    routes[key] = {'id': key, 'kind': kind, 'tags': {k: v for k, v in tags.items() if k in KEEP_TAGS},
                                   'ways': [m.ref for m in obj.members if m.type == 'w']}
                continue
            point = coordinates(obj)
            if point:
                row = {'id': key, 'point': point, 'kind': kind,
                       'tags': {k: v for k, v in tags.items() if k in KEEP_TAGS},
                       'position_kind': 'point' if obj.is_node() else 'representative'}
                if kind[0] == 'hiking' and obj.is_way():
                    points = [(n.lon, n.lat) for n in obj.nodes if n.location.valid()]
                    row['length_km'] = round(geodesic_length(points), 2)
                    row['trail_kind'] = 'segment'
                    row['endpoints'] = [points[0], points[-1]]
                places[key] = row
        except (osmium.InvalidLocationError, RuntimeError, ValueError) as error:
            errors[type(error).__name__] += 1
    if routes:
        wanted = {wid for r in routes.values() for wid in r['ways']}
        way_geometries = {}
        for obj in osmium.FileProcessor(subset).with_locations('flex_mem').with_filter(osmium.filter.EntityFilter(osmium.osm.WAY)):
            if obj.id in wanted:
                points = [(n.lon, n.lat) for n in obj.nodes if n.location.valid()]
                if len(points) >= 2:
                    way_geometries[obj.id] = points
        for key, row in routes.items():
            member_ids = row.pop('ways')
            segments = [way_geometries[w] for w in member_ids if w in way_geometries]
            if not segments:
                errors['route_without_geometry'] += 1
                continue
            # A marker on the route, never a fabricated trailhead or access claim.
            point = LineString(max(segments, key=len)).interpolate(0.5, normalized=True)
            row.update(point=[point.x, point.y], position_kind='representative', trail_kind='route',
                       member_way_ids=member_ids,
                       length_km=round(sum(geodesic_length(s) for s in segments), 2))
            places[key] = row
    with osmium.io.Reader(str(source), osmium.osm.NOTHING) as reader:
        header = reader.header()
        snapshot = header.get('osmosis_replication_timestamp')
    result = {'extract': identifier, 'snapshot': snapshot, 'places': list(places.values()),
              'boundaries': boundaries, 'geometryErrors': dict(errors)}
    output.write_text(json.dumps(result, ensure_ascii=False, separators=(',', ':')))
    print(f'{identifier}: {len(places)} named places, {len(boundaries)} administrative areas, errors={dict(errors)}', flush=True)
    print(f'Categories: {dict(collections.Counter(p["kind"][0] for p in places.values()))}', flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('extracts', nargs='+', choices=['zhejiang', 'china', 'taiwan'])
    parser.add_argument('--refresh', action='store_true')
    args = parser.parse_args()
    for identifier in args.extracts:
        extract(identifier, args.refresh)
