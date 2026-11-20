"""Compare a same-name, same-coordinate OSM way with the relation's actual members."""
import collections
import gzip
import json
import osmium
from data_provenance import ROOT, atomic

with gzip.open(ROOT / 'public/data/osm-places.json.gz') as stream:
    places = json.load(stream)
groups = collections.defaultdict(list)
for p in places:
    if p.get('scope') == 'trail':
        groups[p['province_zh'],p['name_zh'],p['latitude'],p['longitude']].append(p)
pairs = {}
for group in groups.values():
    if len(group) != 2:
        continue
    relation = next((p for p in group if p['osm_id'].startswith('relation/')),None)
    way = next((p for p in group if p['osm_id'].startswith('way/') and p.get('segment_count') == 1),None)
    if relation and way and way['city_zh'] == relation['city_zh']:
        pairs[int(relation['osm_id'].split('/')[1])] = (relation, way)
matches = {}
for part in ('china','taiwan','zhejiang'):
    path = ROOT / f'.cache/osm/{part}-travel.osm.pbf'
    for rel in osmium.FileProcessor(path, osmium.osm.RELATION):
        if rel.id not in pairs or rel.tags.get('type') != 'route':
            continue
        members = [m.ref for m in rel.members if m.type == 'w']
        relation, way = pairs[rel.id]
        if members == [int(way['osm_id'].split('/')[1])]:
            matches[way['slug']] = relation['slug']
atomic(ROOT / '.cache/additional/verified-trail-members.json',matches)
print(len(matches),'single-way OSM route duplicates verified from PBF relation membership')
