"""Rebuild the coastal search subset from the two archived OSM extracts."""
from collections import Counter
import hashlib
import json
import math
import subprocess

import osmium
from shapely import LineString, STRtree, box
from data_provenance import ROOT, atomic

INPUTS = {
    'china': '9cd761c12ab8c5577be2d61ed91221009efa44d6f24f7a1260ae623478146625',
    'taiwan': '84e79887656581b3420af137eebe2a65daac7b9e247c8ae5d564a43d931a8004',
}
LIMIT = 1000


def coastlines(key, expected):
    source = ROOT / f'.cache/osm/{key}.osm.pbf'
    with source.open('rb') as stream:
        if hashlib.file_digest(stream, 'sha256').hexdigest() != expected:
            raise ValueError(f'Unexpected extract: {source.name}')
    # First select ways, then resolve just their referenced nodes. Keeping
    # every node in these country-scale extracts would require far more RAM.
    ways = {}
    ids = set()
    for way in osmium.FileProcessor(source, osmium.osm.WAY).with_filter(
            osmium.filter.TagFilter(('natural', 'coastline'))):
        refs = [n.ref for n in way.nodes]
        ways[way.id] = (way.version, refs)
        ids.update(refs)
    if not ways:
        raise ValueError(f'No coastline ways in {source.name}')
    print(f'{source.name}: {len(ways)} ways, {len(ids)} nodes', flush=True)
    coords = {n.id: (n.location.lon, n.location.lat)
              for n in osmium.FileProcessor(source, osmium.osm.NODE).with_filter(osmium.filter.IdFilter(ids))}
    if len(coords) != len(ids):
        raise ValueError(f'Incomplete coastline in {source.name}')
    for way, (version, refs) in ways.items():
        yield (way, version), LineString([coords[i] for i in refs])


def segment_distance(a, b):
    # Distance from the origin to a finite segment in local tangent coordinates.
    dx, dy = b[0] - a[0], b[1] - a[1]
    length2 = dx * dx + dy * dy
    t = max(0, min(1, -(a[0] * dx + a[1] * dy) / length2)) if length2 else 0
    return math.hypot(a[0] + t * dx, a[1] + t * dy)


def review():
    rows = json.loads(subprocess.check_output(['node', 'scripts/coastal-candidates.mjs'], cwd=ROOT))
    features = dict(entry for key, digest in INPUTS.items() for entry in coastlines(key, digest))
    ways, geometry = zip(*sorted(features.items()))
    index = STRtree(geometry)
    matches = {}
    for row in rows:
        if row.get('reason'):
            continue
        lon, lat = row['position']
        y = math.pi * 6371000 / 180
        x = y * math.cos(math.radians(lat))
        view = box(lon - LIMIT / x, lat - LIMIT / y, lon + LIMIT / x, lat + LIMIT / y)
        closest = None
        for i in index.query(view):
            pts = [((a - lon) * x, (b - lat) * y) for a, b in geometry[i].coords]
            distance = min(segment_distance(a, b) for a, b in zip(pts, pts[1:]))
            item = (distance, *ways[i])
            if closest is None or item < closest:
                closest = item
        if not closest or closest[0] > LIMIT:
            row['reason'] = 'no-coastline-within-1km'
            continue
        row.update(reason='matched', approxMeters=round(closest[0], 1), way=closest[1], wayVersion=closest[2])
        matches[row['slug']] = row['position']
    counts = dict(sorted(Counter(r['reason'] for r in rows).items()))
    if not matches or len(matches) != counts['matched']:
        raise ValueError('Missing or duplicated coastal candidates')
    summary = {
        'coastline': '© OpenStreetMap contributors, Geofabrik extracts',
        'coastlineSnapshot': '2026-10-02T20:21:34Z',
        'positionsById': {
            'osm-': '© OpenStreetMap contributors, ODbL 1.0 · https://www.openstreetmap.org/copyright',
            'geonames-': 'GeoNames, CC BY 4.0 · https://www.geonames.org/',
        },
        'coastlineLicense': 'ODbL-1.0 · https://www.openstreetmap.org/copyright',
        'sha256': INPUTS,
        'method': 'Recorded beach candidates within approximately 1 km of a natural=coastline way. Positions are [longitude, latitude]. Proximity does not establish views, access or swimming conditions.',
        'counts': counts,
    }
    atomic(ROOT / '.cache/additional/coast-search-review.json', {**summary, 'decisions': rows})
    # Keep only public catalog IDs and their already published positions in
    # the site audit. A moved record needs another review before inclusion.
    header = json.dumps(summary, indent=2, ensure_ascii=False)[:-2]
    entries = ',\n'.join('    ' + json.dumps(slug) + ': ' + json.dumps(pos) for slug, pos in matches.items())
    content = header + ',\n  "positions": {\n' + entries + '\n  }\n}\n'
    assert json.loads(content) == {**summary, 'positions': matches}
    atomic(ROOT / 'data-snapshot/static/coast-search-audit.json', content.encode())
    print(counts)


if __name__ == '__main__':
    review()
