"""Assign every new source with the same administrative polygon rules."""
import collections
import json
from place_boundaries import PlaceBoundaries, ROOT

cache = ROOT / '.cache/additional'
boundaries = PlaceBoundaries()
accepted, rejected = [], []
for source, filename in [('geonames','geonames-candidates.json'), ('overture','overture-candidates.json')]:
    for r in json.loads((cache / filename).read_text()):
        admin = boundaries.assign(r['longitude'], r['latitude'])
        if not admin:
            rejected.append({'source':source, 'id':r['id'], 'reason':'no-administrative-polygon'})
            continue
        accepted.append({'source':source, 'raw':r, **admin})
(cache / 'assigned-additional.json').write_text(json.dumps(accepted, ensure_ascii=False))
(cache / 'assignment-audit.json').write_text(json.dumps({'accepted':len(accepted),'rejectedCount':len(rejected),'rejected':rejected,'regions':dict(collections.Counter(r['region_id'] for r in accepted))}, ensure_ascii=False))
print(f'Assigned {len(accepted)} candidates; rejected {len(rejected)} outside validated polygons', flush=True)
