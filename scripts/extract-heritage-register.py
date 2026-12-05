"""Match independent 2013 register entries to existing IDs, retaining ambiguous candidates."""
import json
import re
import sys
from collections import defaultdict

from data_provenance import ROOT, atomic, download
from ordinary_catalog import read_catalog
from rating_table import Rows

sources = {s['id']: s for s in json.loads((ROOT/'data-records/sources.json').read_text())['sources']}
official = sources['national-heritage-2013']
transcript = sources['heritage-2013-transcription']

def acquire(source, validate):
    return download(ROOT/source['rawPatterns'][0], source['url'], source_id=source['id'],
                    source_version=source['version'], validate=validate, refresh='--refresh' in sys.argv)

def check_pdf(raw):
    if not raw.startswith(b'%PDF') or b'%%EOF' not in raw[-1024:]:
        raise ValueError('Incomplete register PDF')

def parse(raw):
    table = Rows()
    html = raw.decode()
    table.feed(html)
    rows = [r for r in table.rows if len(r) == 5 and re.fullmatch(r'7-\d{4}-[1-6]-\d{3}', r[1])
            and int(r[1][2:6]) <= 1943]
    revision = re.search(r'"wgRevisionId":(\d+)', html)
    if not revision or [int(r[0]) for r in rows] != list(range(1, 1944)):
        raise ValueError('Incomplete register transcription')
    return rows, revision[1]

acquire(official, check_pdf)
rows, revision = parse(acquire(transcript, parse))
by_name = defaultdict(list)
for place in read_catalog():
    by_name[place['name_zh']].append(place)
matched, audit = [], []
for _, record, name, era, address in rows:
    candidates = [p for p in by_name[name] if p.get('district_zh') and p.get('scope') != 'trail'
                  and address in (p['province_zh'] + p['district_zh'],
                                  p['province_zh'] + (p.get('city_zh') or '') + p['district_zh'])]
    if len(candidates) == 1:
        matched.append(dict(slug=candidates[0]['slug'], name=name, address=address, era=era, record=record))
    else:
        audit.append(dict(record=record, name=name, address=address, candidates=[p['slug'] for p in by_name[name]],
                          reason='ambiguous' if candidates else 'no-exact-name-and-address'))
atomic(ROOT/'scripts/data/heritage-2013-matches.json', dict(revision=revision, matches=matched))
atomic(ROOT/'.cache/additional/heritage-2013-unmatched.json', audit)
print(len(matched), 'unique matches;', len(audit), 'unresolved')
