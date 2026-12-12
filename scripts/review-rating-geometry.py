"""Recheck four named park boundaries against local evidence for the December 2026 review."""
import argparse
import hashlib
import json
from pathlib import Path

import osmium
from shapely.geometry import Point, Polygon

from data_provenance import atomic

ROOT = Path(__file__).resolve().parents[1]
OFFICIAL = 'scripts/data/official-ratings.json'
PBF = '.cache/osm/china-travel.osm.pbf'
OSM = '.cache/osm/assigned-places.json'
ADDITIONAL = '.cache/additional/assigned-additional.json'
HASHES = {
    OFFICIAL: '206d6df944cf9786b5d74ab159959082e2b21586c77f3dbc9d639b6eb68d83d7',
    PBF: '751223ce9e8af0f0697028694783e00e920046d43b8d307cde58392c0e419ac9',
    OSM: '895b9975d6bad57c7a7539549bb32f6bfcbfe0ec0d237560741306ab0dd2e675',
    ADDITIONAL: 'd4a074517859678c19b315c01bb5e3f57d95d6a7d96d0df2683740985c9ab1ed',
}

# Only these reviewed site/point pairs are in scope. A point inside a named
# boundary supplies location evidence and never receives the site's grade.
PAIRS = {
    53625036: ('北陵公园(清昭陵）', '北陵公园', 'osm-n1005994065', '清昭陵'),
    1339413922: ('大连森林动物园', '大连森林动物园', 'osm-n11114408105', '大连森林动物园'),
    1226615713: ('辽宁朝阳鸟化石国家地质公园景区', '朝阳鸟化石国家地质公园',
                 'overture-8dcba9b3-e54c-4eec-ace7-7709d3b56085', '辽宁朝阳鸟化石地质公园'),
    267927792: ('福州国家森林公园景区（福州植物园）', '福州国家森林公园',
                'overture-eb67a66a-acec-49b8-925f-8849f51cccb9', '福州国家森林公园\u200e | 福州植物园'),
}


def check(condition, message):
    if not condition:
        raise ValueError(message)


def rows(path):
    """Iterate the pinned JSON arrays without constructing the full national catalog."""
    decoder = json.JSONDecoder()
    with (ROOT / path).open(encoding='utf-8') as file:
        check(file.read(1) == '[', f'Expected array in {path}')
        buf = ''
        while chunk := file.read(1 << 20):
            buf += chunk
            pos = 0
            while pos < len(buf):
                if buf[pos] in ', \n\r\t':
                    pos += 1
                    continue
                if buf[pos] == ']':
                    return
                try:
                    row, pos = decoder.raw_decode(buf, pos)
                except json.JSONDecodeError:
                    # Carry an incomplete object across the chunk boundary.
                    break
                yield row
            buf = buf[pos:]
        raise ValueError(f'Incomplete array in {path}')


def assigned_places():
    wanted = {item[2] for item in PAIRS.values()}
    ids = {f'way/{way}' for way in PAIRS} | {'node/' + key[5:] for key in wanted if key.startswith('osm-n')}
    places = {}
    for row in rows(OSM):
        if row['id'] not in ids:
            continue
        kind, ident = row['id'].split('/')
        slug = f'osm-{kind[0]}{ident}'
        check(slug not in places and row['district']['identity_verified'], f'Unverified OSM feature {slug}')
        places[slug] = (row['tags']['name'], row['point'], row['region_id'],
                        row['city']['name:zh'], row['district']['name:zh'])
    for row in rows(ADDITIONAL):
        if row['source'] != 'overture':
            continue
        raw = row['raw']
        slug = 'overture-' + raw['id']
        if slug in wanted:
            check(slug not in places, f'Duplicate candidate {slug}')
            places[slug] = (raw['names']['primary'], [raw['longitude'], raw['latitude']],
                            row['region_id'], row['city_zh'], row['district_zh'])
    check(set(places) == wanted | {f'osm-w{way}' for way in PAIRS}, 'Missing park or point')
    return places


def park_boundaries():
    # Read the four ways first, so we only retain the nodes needed by these rings.
    path = str(ROOT / PBF)
    ways = {}
    for way in osmium.FileProcessor(path, osmium.osm.WAY).with_filter(osmium.filter.IdFilter(list(PAIRS))):
        check(way.is_closed() and way.id not in ways, f'Open or duplicate way {way.id}')
        ways[way.id] = (dict(way.tags), [node.ref for node in way.nodes])
    check(ways.keys() == PAIRS.keys(), 'Missing park boundary')
    ids = {ref for _, refs in ways.values() for ref in refs}
    nodes = {node.id: (node.location.lon, node.location.lat)
             for node in osmium.FileProcessor(path, osmium.osm.NODE).with_filter(osmium.filter.IdFilter(list(ids)))}
    check(nodes.keys() == ids, 'Incomplete park boundary')
    for way_id, (tags, refs) in ways.items():
        yield way_id, tags, Polygon([nodes[ref] for ref in refs])


def verify_geometry(places, official):
    records = []
    for way_id, tags, boundary in park_boundaries():
        slug = f'osm-w{way_id}'
        title, name, other, point_name = PAIRS[way_id]
        rating, = [r for r in official if r['name_zh'] == title]
        check(rating['grade'] == '4A' and rating['snapshot'] == '2025-12-31', f'Changed rating {title}')
        region = {'辽宁省': 'liaoning', '福建省': 'fujian'}[rating['province_zh']]
        location = (region, rating['city_zh'], rating['district_zh'])
        check(places[slug][2:] == places[other][2:] == location, f'Conflicting district for {title}')
        check(tags['name'] == places[slug][0] == name and places[other][0] == point_name,
              f'Changed names for {title}')
        address = {key: value for key, value in tags.items() if key.startswith('addr:')}
        for field in ('province', 'city', 'district'):
            key = 'addr:' + field
            if key in address or way_id == 1339413922:
                check(address.get(key) == rating[field + '_zh'], f'Conflicting {field} for {title}')
        check(boundary.is_valid and not boundary.is_empty, f'Invalid boundary {slug}')
        site_point, other_point = places[slug][1], places[other][1]
        check(boundary.covers(Point(site_point)), f'Site position outside {slug}')
        covers = boundary.covers(Point(other_point))
        check(covers, f'{other} outside {slug}')
        records.append(dict(**rating, slug=slug, publishedName=name, siteCoordinates=site_point,
                            pointSlug=other, pointName=point_name, pointCoordinates=other_point,
                            covers=covers, osmAddress=address, bounds=boundary.bounds,
                            nodes=len(boundary.exterior.coords)))
    return sorted(records, key=lambda row: row['slug'])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, default=ROOT / '.cache/additional/rating-geometry-audit.json')
    args = parser.parse_args()
    for path, expected in HASHES.items():
        check(args.output.resolve() != (ROOT / path).resolve(), 'Output would replace evidence')
        with (ROOT / path).open('rb') as file:
            check(hashlib.file_digest(file, 'sha256').hexdigest() == expected, f'Unexpected input {path}')
    records = verify_geometry(assigned_places(), list(rows(OFFICIAL)))
    atomic(args.output, dict(evidenceSHA256=HASHES, coordinateOrder=['longitude', 'latitude'],
                             osmSnapshot='2026-10-02T20:21:34Z', overtureRelease='2026-09-23.1',
                             records=records))
    print(f'Checked {len(records)} official names, districts and park boundaries')


if __name__ == '__main__':
    main()
