"""Replay the December 20 geometry checks from the frozen Geofabrik extracts."""
import hashlib
import json
import math
import re
import osmium
from shapely.affinity import scale
from shapely.geometry import LineString, Point, Polygon, shape
from data_provenance import ROOT, atomic

hashes = {
    'china.osm.pbf': '9cd761c12ab8c5577be2d61ed91221009efa44d6f24f7a1260ae623478146625',
    'china-travel.osm.pbf': '751223ce9e8af0f0697028694783e00e920046d43b8d307cde58392c0e419ac9',
    'place-boundaries.json': 'f094977299f2cf05271f7c4e6a4307965378e9e4105a7153cb89ab6d643d24b8',
}
cache = ROOT / '.cache/osm'


def require(condition, label):
    if not condition:
        raise ValueError(label)


def selected(file, kind, ids):
    return osmium.FileProcessor(str(cache / file), kind).with_filter(osmium.filter.IdFilter(list(ids)))


def verify_town(town, nodes, boundaries):
    point = Point(*reversed(town['representative']))
    town_id = int(town['coordinateUrl'].split('/')[-1])
    version, tags, position = nodes[town_id]
    require(version == town['version'] and position == point, 'Changed Biancheng node')
    require([tags[k] for k in ('name', 'old_name', 'wikidata', 'wikipedia', 'place')] ==
            ['边城镇', '茶峒镇', 'Q14308709', 'zh:边城镇 (花垣县)', 'town'], 'Changed township identity')
    expected = {913073: '湖南省', 2972168: '湘西土家族苗族自治州', 2972163: '花垣县'}
    matched = {}
    for entry in boundaries.values():
        if entry['id'] in expected:
            polygon = shape(entry['geometry'])
            require(polygon.is_valid and polygon.contains(point), 'Town outside ' + expected[entry['id']])
            require(not polygon.covers(Point(*reversed(town['previous']))), 'Review previous point')
            matched[entry['id']] = entry['tags']['name']
    require(matched == expected, 'Missing township evidence')
    return dict(node=town_id, version=version, tags=tags, administrativeRelations=matched)


def haikou_points(review, listings, boundaries):
    guide = review['haikouGuide']
    raw = (ROOT / guide['article']).read_bytes()
    require(hashlib.sha256(raw).hexdigest() == guide['sha256'], 'Changed Haikou guide')
    pages = json.loads(raw)['query']['pages']
    page, = [p for p in (pages.values() if isinstance(pages, dict) else pages) if p['pageid'] == guide['pageid']]
    revision = page['revisions'][0]
    require(page['title'] == 'Haikou' and revision['revid'] == guide['revision'], 'Guide version')
    entries = [s.split('}}', 1)[0] for s in revision['slots']['main']['content'].split('{{see')[1:]]
    result = {}
    for row in review['cities']:
        if 'guideAddress' not in row:
            continue
        name = row['name']
        source, = [item['source'] for item in listings if item['name'] == name]
        require(source['revision'] == row['revision'] == guide['revision'] and source['pageid'] == page['pageid'], name)
        listing, = [s for s in entries if '| alt=' + name + ' |' in s]
        require(row['guideAddress'] in listing and '| name=' + source['name_en'] + ' |' in listing, name)
        coords = [float(re.search(r'\| ' + key + r'=([-\d.]+)', listing).group(1)) for key in ('lat', 'long')]
        require(coords == [source['latitude'], source['longitude']], 'Changed location for ' + name)
        point = Point(*reversed(coords))
        for key, label in [(guide['cityRelation'], 'city_zh'), (row['districtRelation'], 'district_zh')]:
            boundary = boundaries[key]
            geometry = shape(boundary['geometry'])
            require(boundary['tags']['name'] == source[label] and geometry.is_valid and geometry.contains(point), name)
        result[name] = (row, point)
    return result


def verify_ways(review, listings):
    checks = {int(row['osmSlug'][5:]): (row['osmName'], row['representative'])
              for row in review['corrections'] if row.get('osmSlug')}
    for row in review['cities']:
        if row['decision'] == 'link':
            listing, = [p['source'] for p in listings if p['name'] == row['name']]
            name = '贺兰山岩画遗址公园' if row['name'] == '贺兰山岩画' else row['name']
            checks[int(row['slug'][5:])] = (name, [listing['latitude'], listing['longitude']])
    path = 'china-travel.osm.pbf'
    ways = {}
    for way in selected(path, osmium.osm.WAY, checks):
        require(way.is_closed() and way.tags['name'] == checks[way.id][0], str(way.id))
        ways[way.id] = [n.ref for n in way.nodes]
    require(ways.keys() == checks.keys(), 'Missing named geometry')
    refs = {ref for ring in ways.values() for ref in ring}
    points = {n.id: (n.location.lon, n.location.lat) for n in selected(path, osmium.osm.NODE, refs)}
    records = []
    for way_id, ring in ways.items():
        name, coords = checks[way_id]
        area = Polygon([points[ref] for ref in ring])
        require(area.is_valid and area.contains(Point(*reversed(coords))), name)
        records.append(dict(way=way_id, name=name, latLon=coords, ringSize=len(ring), bounds=area.bounds))
    return records


def verify_reference_features(review, points):
    temple, temple_point = points['西天庙']
    hall, hall_point = points['海南省规划展览馆']
    library, library_point = points['海南省图书馆']
    roads = temple['streetWay']
    building = library['libraryWay']
    country = 'china.osm.pbf'
    ways = {w.id: (w.tags.get('name'), [n.ref for n in w.nodes]) for w in
            selected(country, osmium.osm.WAY, [roads, building])}
    require(ways[roads][0] == '义兴街' and ways[building][0] == '海南省图书馆', 'Haikou features')
    ids = {ref for _, refs in ways.values() for ref in refs}
    ids.update([int(review['township']['coordinateUrl'].split('/')[-1]),
                temple['neighbourNode'], hall['governmentNode']])
    nodes = {n.id: (n.version, dict(n.tags), Point(n.location.lon, n.location.lat))
             for n in selected(country, osmium.osm.NODE, ids)}
    outline = [nodes[n][2] for n in ways[building][1]]
    polygon = Polygon(outline)
    require(outline[0] == outline[-1] and polygon.is_valid and polygon.contains(library_point), 'Library boundary')

    # Small local distances check the identities of the reference features.
    # The published coordinates always come from the reviewed guide revision.
    def metres(point, other):
        projected = scale(other, 111195 * math.cos(math.radians(point.y)), 111195, origin=point)
        return round(projected.distance(point))

    road = LineString([nodes[n][2] for n in ways[roads][1]])
    _, neighbour, other = nodes[temple['neighbourNode']]
    _, government, office = nodes[hall['governmentNode']]
    require(neighbour['name'] == '武圣庙' and government['name'] == '海南省人民政府', 'Changed reference names')
    distances = dict(street=metres(temple_point, road), otherTemple=metres(temple_point, other),
                     office=metres(hall_point, office))
    require(distances['street'] < 60 and 70 <= distances['otherTemple'] < 80 and distances['office'] < 180,
            'Check Haikou guide points against the frozen map again')
    return nodes, dict(libraryWay=building, cityPoints=list(points), referenceMetres=distances)


def main():
    for path, digest in hashes.items():
        with (cache / path).open('rb') as file:
            require(hashlib.file_digest(file, 'sha256').hexdigest() == digest, path)
    review = json.loads((ROOT / 'scripts/data/location-review.json').read_text())
    listings = json.loads((ROOT / 'scripts/data/destinations-2026-11.json').read_text())['cityCandidates']
    boundaries = {entry['id']: entry for entry in json.loads((cache / 'place-boundaries.json').read_text())}
    points = haikou_points(review, listings, boundaries)
    nodes, haikou = verify_reference_features(review, points)
    report = dict(hashes=hashes, township=verify_town(review['township'], nodes, boundaries),
                  polygons=verify_ways(review, listings), haikou=haikou)
    atomic(ROOT / '.cache/additional/location-evidence.json', report)
    print('Verified Biancheng township,', len(report['polygons']), 'named polygons and Haikou:', haikou)


if __name__ == '__main__':
    main()
