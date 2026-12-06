"""Reproduce the city review from the pre-migration Git snapshot and validated local sources."""
import hashlib
import json
import subprocess
import zipfile
from collections import Counter
from pathlib import Path

from shapely import make_valid, prepare
from shapely.geometry import Point, shape

from data_provenance import atomic

ROOT = Path(__file__).resolve().parents[1]
BASELINE = 'ac7d5069304d006d495585210114e2de97545421'
CITIES = {
    'beijing': ('北京市', 'Beijing', 'CN-BJ', 'Q956', '2038349', 316),
    'tianjin': ('天津市', 'Tianjin', 'CN-TJ', 'Q11736', '1792943', 47),
    'shanghai': ('上海市', 'Shanghai', 'CN-SH', 'Q8686', '1796231', 333),
    'chongqing': ('重庆市', 'Chongqing', 'CN-CQ', 'Q11725', '1814905', 130),
}
OUTPUT = ROOT / 'scripts/data/municipal-city-review.json'


def old_data(name):
    archived = subprocess.check_output(['git', 'show', f'{BASELINE}:data-snapshot/{name}.json.zst'], cwd=ROOT)
    return json.loads(subprocess.check_output(['zstd', '-dcq'], input=archived))


def main():
    inventory = {r['path']: r for r in json.loads((ROOT / 'data-records/inventory.json').read_text())['files']}
    hashes = {}

    def checked(path):
        data = (ROOT / path).read_bytes()
        digest = hashlib.sha256(data).hexdigest()
        if inventory[path]['sha256'] != digest:
            raise ValueError(f'Evidence checksum mismatch: {path}')
        hashes[path] = digest
        return data

    def cached(path):
        return json.loads(checked(path))

    # Apply the same field precedence as the published catalog; 13 extra source
    # records already had city enrichments and are outside this review.
    patches = old_data('enrichments')
    late = old_data('additional-enrichments')
    source_rows = [{**p, **patches.get(p['slug'], {})} for p in old_data('open-places')] + old_data('additional-places')
    targets = []
    for p in source_rows:
        p = {**p, **late.get(p['slug'], {})}
        if not p.get('city_zh') and any(p['province_zh'] == c[0] for c in CITIES.values()):
            targets.append(p)
    assert Counter(p['province_zh'] for p in targets) == {c[0]: c[5] for c in CITIES.values()}

    parents = cached('.cache/osm/admin-parents.json')
    identities = cached('.cache/osm/province-identities.json')
    fallback = [(f['properties'], shape(f['geometry'])) for f in cached('.cache/osm/region-boundaries.json')['features']]
    provinces, districts = [], []
    for b in cached('.cache/osm/place-boundaries.json'):
        tags = b['tags']
        qid = tags.get('wikidata')
        iso = tags.get('ISO3166-2', '')
        parent_ids = parents.get(qid, {}).get('parents', [])
        province = tags.get('admin_level') in ('3', '4') and iso.startswith('CN-')
        district = tags.get('admin_level') == '6' and any(identities.get(i) in CITIES for i in parent_ids)
        if province or district:
            geometry = shape(b['geometry'])
            if not geometry.is_valid:
                geometry = make_valid(geometry)
            prepare(geometry)
            (provinces if province else districts).append((geometry, b['id'], qid, iso, parent_ids))

    raw = {s: {str(r['id']): r for r in cached('.cache/additional/' + s + '-candidates.json')}
           for s in ('geonames', 'overture')}
    museum = cached('.cache/data/entities-200.json')['entities']['Q1312291']
    country_file = '.cache/additional/CN.zip'
    checked(country_file)
    admin1 = {}
    with zipfile.ZipFile(ROOT / country_file) as z, z.open('CN.txt') as handle:
        for line in handle:
            row = line.decode().rstrip('\n').split('\t')
            if row[7] == 'ADM1' and row[8] == 'CN':
                admin1[row[10]] = row[0]
    records = []
    for p in sorted(targets, key=lambda r: r['slug']):
        region, spec = next((k, v) for k, v in CITIES.items() if v[0] == p['province_zh'])
        _, english, iso, municipal_qid, geonames_adm1, _ = spec
        coords = [p['longitude'], p['latitude']]
        point = Point(coords)
        osm = [(rel, qid, code) for geo, rel, qid, code, _ in provinces if geo.covers(point)]
        osm_district = [(rel, qid) for geo, rel, qid, _, chain in districts if municipal_qid in chain and geo.covers(point)]
        shapes = [props for props, geo in fallback if geo.covers(point)]
        agrees = len(shapes) == 1 and shapes[0]['shapeName'] == english + ' Municipality'
        evidence = {'osmProvince': [item[0] for item in osm], 'osmDistrict': osm_district,
                    'geoBoundaries': [item['shapeName'] for item in shapes]}
        reason = None
        if len(osm) != 1 or osm[0][1:] != (municipal_qid, iso) or identities.get(municipal_qid) != region:
            reason = 'ambiguous-municipal-boundary'
        if not agrees and not osm_district:
            reason = 'no-corroborating-district-or-second-boundary'
        source = p['source_id']
        if source == 'wikidata':
            assert p['wikidata_id'] == museum['id'] == 'Q1312291'
            claims = museum['claims']
            located = [s['mainsnak']['datavalue']['value'] for s in claims['P625'] if s['rank'] != 'deprecated']
            assert any([v['longitude'], v['latitude']] == coords for v in located)
            evidence['P131'] = [s['mainsnak']['datavalue']['value']['id'] for s in claims['P131'] if s['rank'] != 'deprecated']
            if evidence['P131'] != [municipal_qid]:
                reason = 'source-parent-conflict'
        else:
            row = raw[source][p[source + '_id']]
            assert all(abs(a - b) <= 0.000000051 for a, b in zip(coords, [row['longitude'], row['latitude']]))
            if source == 'geonames':
                code = row['admin1']
                evidence.update(admin1=code, feature=row['feature'])
                if row['country'] != 'CN' or (code not in ('', '00') and admin1.get(code) != geonames_adm1):
                    reason = 'source-admin1-conflict'
            if not agrees and (row.get('feature') == 'MTS' or '山脉' in p['name_zh']):
                reason = 'mountain-range-with-conflicting-boundaries'
        if '花垣县' in p['name_zh']:
            # The upstream name identifies a Hunan county across the river.
            chain = ['Q1199405', 'Q763069', 'Q45761']
            assert parents[chain[0]]['name_zh'] == '花垣县' and identities[chain[-1]] == 'hunan'
            assert all(b in parents[a]['parents'] for a, b in zip(chain, chain[1:]))
            evidence['namedCountyParents'] = chain
            reason = 'named-county-conflicts-with-point'
        records.append(dict(slug=p['slug'], name=p['name_zh'], region=region, source=source,
                            coordinates=coords, decision='hold' if reason else 'fill', **({'reason': reason} if reason else {}),
                            evidence=evidence))
    report = dict(baselineCommit=BASELINE, baselineRelease='20261206-011242-f38f737f', evidenceSHA256=hashes,
                  municipalities={k: {'zh': c[0], 'en': c[1], 'iso': c[2], 'wikidata': c[3]} for k, c in CITIES.items()},
                  records=records)
    atomic(OUTPUT, report)
    print('Reviewed', len(records), dict(Counter(r['decision'] for r in records)), flush=True)


if __name__ == '__main__':
    main()
