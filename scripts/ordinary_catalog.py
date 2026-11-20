"""Full existing location records used to check source names, districts, coordinates and IDs."""
import gzip
import json
from data_provenance import ROOT

def read_catalog():
    directory = ROOT / 'public/data'
    with gzip.open(directory/'osm-places.json.gz') as handle:
        records = json.load(handle)
    for name in ['scenic-areas','open-places','additional-places','wikivoyage-places','rated-osm-places']:
        records.extend(json.loads((directory/(name+'.json')).read_text()))
    base_info=json.loads((directory/'enrichments.json').read_text())
    return [{**p, **base_info.get(p['slug'],{})} for p in records]
