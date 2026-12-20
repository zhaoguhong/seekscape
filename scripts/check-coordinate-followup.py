"""Verify the frozen coordinate review with local, versioned source files."""
import hashlib
from html import unescape
import json
import re
import zipfile
import osmium
from shapely.geometry import Point, Polygon, shape
from data_provenance import ROOT, atomic
from osm_subareas import EXTRACT, read_boundaries


def require(ok, key):
    if not ok:
        raise ValueError(f'Coordinate review mismatch: {key}')


def guides(inputs):
    revisions = {}
    for path in inputs:
        if 'wikivoyage-' not in path:
            continue
        for page in json.loads((ROOT / path).read_bytes())['query']['pages']:
            for rev in page.get('revisions', []):
                revisions[rev['revid']] = (page['title'], rev['slots']['main']['content'], rev['timestamp'])
    return revisions


def verify_guide(row, revisions):
    title, body, timestamp = revisions[row['revision']]
    require(timestamp == row['revisionTime'], row['slug'])
    require(title == row['article'] and row['url'].endswith('=' + str(row['revision'])), row['slug'])
    matches = []
    for item in re.findall(r'\{\{(?:see|do)\b(.*?)\}\}', body, re.S | re.I):
        fields = {k.strip(): v.strip() for k, v in (s.split('=', 1) for s in item.split('|') if '=' in s)}
        if fields.get('name') == row['record']:
            matches.append([float(fields['lat']), float(fields['long'])])
    require(matches == [row['position']], row['slug'])
    return timestamp


def verify_mouth(row):
    # The stream and the coast must share the exact node. A nearby village,
    # a similarly named peak or a point snapped to the shoreline will not do.
    ref = row['mouth']
    require(row['url'] == f"https://www.openstreetmap.org/node/{ref['node']}", row['slug'])
    versions = {}
    for way in osmium.FileProcessor(EXTRACT, osmium.osm.WAY).with_filter(
            osmium.filter.IdFilter([ref['stream'], ref['coast']])):
        if way.id == ref['stream']:
            require(way.tags.get('waterway') == 'stream' and way.tags.get('alt_name') == '溪仔口溪', way.id)
            require(way.nodes[-1].ref == ref['node'], way.id)
        else:
            require(way.tags.get('natural') == 'coastline' and any(n.ref == ref['node'] for n in way.nodes), way.id)
        versions['way/' + str(way.id)] = way.version
    for node in osmium.FileProcessor(EXTRACT, osmium.osm.NODE).with_filter(osmium.filter.IdFilter([ref['node']])):
        require([node.location.lat, node.location.lon] == row['position'], node.id)
        versions[row['record']] = node.version
    require(len(versions) == 3, row['slug'])
    return versions


def verify_osm(records):
    nodes, ways = {}, {}
    for row in records:
        if row.get('source') != 'openstreetmap' or 'mouth' in row:
            continue
        kind, identifier = row['url'].split('/')[-2:]
        require(row['target'] == 'osm-' + kind[0] + identifier, row['slug'])
        (nodes if kind == 'node' else ways)[int(identifier)] = row
    versions, rings = {}, {}
    for way in osmium.FileProcessor(str(EXTRACT), osmium.osm.WAY).with_filter(osmium.filter.IdFilter(list(ways))):
        require(way.is_closed(), way.id)
        rings[way.id] = [n.ref for n in way.nodes]
        versions[ways[way.id]['target']] = [way.version, way.tags['name']]
    ids = set(nodes).union(*rings.values())
    positions = {}
    for node in osmium.FileProcessor(str(EXTRACT), osmium.osm.NODE).with_filter(osmium.filter.IdFilter(list(ids))):
        positions[node.id] = (node.location.lon, node.location.lat)
        if node.id in nodes:
            row = nodes[node.id]
            require(positions[node.id] == tuple(reversed(row['position'])), node.id)
            versions[row['target']] = [node.version, node.tags['name']]
    for identifier, ring in rings.items():
        polygon = Polygon([positions[i] for i in ring])
        point = Point(*reversed(ways[identifier]['position']))
        require(polygon.is_valid and polygon.covers(point), identifier)
    require(len(versions) == len(nodes) + len(ways), 'missing OSM object')
    return versions


def main():
    review = json.loads((ROOT / 'scripts/data/coordinate-followup.json').read_bytes())
    for path, expected in review['inputs'].items():
        with (ROOT / path).open('rb') as stream:
            require(hashlib.file_digest(stream, 'sha256').hexdigest() == expected, path)
    rows = review['records']
    require(len(rows) == len({r['slug'] for r in rows}) == 29, 'review scope')
    evidence = dict(osm=verify_osm(rows), guides={}, tourism={}, subareas={})
    check = review['addressCheck']
    require(check['file'] in review['inputs'], check['file'])
    candidates = {r['slug'] for r in rows if r['slug'].startswith('overture-')
                  and (r['decision'] == 'hold' or r.get('round') == 2)}
    matches = json.loads((ROOT / check['file']).read_bytes())
    matched = {'overture-' + item['id'] for item in matches}
    require(len(matched) == len(matches) == 9 and len(candidates) == 10, 'address match counts')
    require(matched == candidates - set(check['unmatched']), 'address match IDs')
    for item in matches:
        locality = 'Yinchuan Shi' if item['label'] == '賀蘭山岩畫' else '高雄市'
        require([a.get('locality') for a in item['addresses']] == [locality], item['id'])
    evidence['addressCheck'] = {**check, 'rejected': sorted(matched)}
    revisions = guides(review['inputs'])
    regions = {key for row in rows for key in row.get('relations', [])}
    boundaries = {r['id']: shape(r['geometry']) for r in json.loads(
        (ROOT / '.cache/osm/place-boundaries.json').read_bytes()) if r['id'] in regions}
    relations, shapes = read_boundaries(str(EXTRACT))
    with zipfile.ZipFile(ROOT / '.cache/data/taiwan-official.zip') as z:
        attractions = json.loads(z.read('AttractionList.json'))
    official = {a['AttractionID']: a for a in attractions['Attractions']}
    evidence['tourismSnapshot'] = attractions['UpdateTime']
    for row in rows:
        if row['decision'] == 'hold':
            continue
        if row.get('evidence'):
            require(row['evidence'] in review['inputs'], row['slug'])
            page = unescape((ROOT / row['evidence']).read_text())
            if 'mouth' in row:
                require(re.search('溪仔口溪出海口.{0,8}滿州鄉里德村.{0,18}海灣', page), row['slug'])
                evidence['riverMouth'] = verify_mouth(row)
            else:
                require('里港河濱公園（阿里港河堤公園）' in page and '過江路' in page, row['slug'])
                require(evidence['osm'][row['target']][1] == '阿里港河堤公園', row['slug'])
        point = Point(*reversed(row['position']))
        if row.get('subarea'):
            key = row['subarea']
            relation = relations[key]
            parent = relation['parent']
            # Kaohsiung's outer relation has missing segments in this extract.
            # Check its named subarea and explicit parent link independently.
            require(relations[parent]['name'] == row['city'], key)
            if 'mouth' in row:
                require(relation['name'] == '滿州鄉' and shapes[key].touches(point) and shapes[parent].touches(point), key)
            else:
                require(shapes[key].contains(point), key)
            if parent in shapes and 'mouth' not in row:
                require(shapes[parent].contains(point), key)
            evidence['subareas'][key] = [relation['version'], relation['name'], parent, relations[parent]['version']]
        if row['source'] == 'wikivoyage':
            evidence['guides'][row['record']] = verify_guide(row, revisions)
            for key in row['relations']:
                require(boundaries[key].is_valid and boundaries[key].contains(point), key)
        elif row['source'] == 'taiwan-tourism':
            a = official[row['record']]
            require(a['AttractionName'] == row['sourceName'] and a['PostalAddress']['Town'] == row['town'], row['record'])
            require([a['PositionLat'], a['PositionLon']] == row['position'], row['record'])
            evidence['tourism'][row['record']] = a['UpdateTime']
    atomic(ROOT / '.cache/additional/coordinate-followup-audit.json', evidence)
    print('Verified coordinate sources and boundaries for the 29-place review.')


if __name__ == '__main__':
    main()
