"""Review blank city groups against the pinned release and local OSM extracts only."""
import argparse
import hashlib
import json
import re
import subprocess
import zipfile
from collections import Counter
from pathlib import Path

import osmium
import shapely
from shapely.geometry import GeometryCollection, LineString, Point

from data_provenance import atomic

ROOT = Path(__file__).resolve().parents[1]
BASELINE = 'c7f09bac38dcee84e52e8f7eb2e101c515bb818b'
DIRECT = {'hainan', 'henan', 'hubei', 'xinjiang'}
PENINSULA = {9506156, 9506168, 12107627, 12107628, 12107629}
COTAI = 5758867
KAOHSIUNG = 2127079
# These have no unique group for the entire feature, even if the representative
# point falls on one side of the boundary. Keep them open for separate review.
EXTENSIVE = {
    'wd-q155643', 'wd-q6555443',  # Victoria Harbour, Lion Rock Country Park
    'wd-q5304557', 'wd-q7195678',  # heritage trails with a point but no route geometry
    'wd-q15911103', 'wd-q3446446', 'wd-q708937', 'wd-q10911526', 'wd-q5208123',
    'wd-q707427', 'wd-q707996',  # regional scenic areas, railway, mountains and parks
}
# A conflicting name is a veto, never a replacement coordinate. Distinguish
# explicit administrative references from other names needing identity review.
POINT_CONFLICT = {
    '屏东县春日乡大汉山', '屏东万峦北大武山', '苗栗西湖度假村', '屏东万安清水公园-多阿隆农庄',
    '台东大武海岸线', '台东海滨公园', '台南黄金海岸', '台东三仙台风景区', '屏东万安亲水公园',
    '玛家乡佳义村笠顶山', '东港镇 镇海公园', '垦丁白沙湾', '垦丁', '垦丁南湾', '阿里山, 台湾',
    '合欢山武岭', '大鹏湾湿地公园', '大鹏湾南平站', '满州溪仔口', '里港河滨公园',
    '天池、长青祠 - 南横公路', '那玛夏山脉主峰9987公尺',
}
REGIONAL_NAMES = {'王屋山—黛眉山世界地质公园', '王屋山', '高屏溪', '勤和山脉', '关山日落', '九如交流道',
                  '临高', '琼中', '琼海', '湖北天门', '湖北神农架'}
REVIEW_TYPE = re.compile(
    r'补习班|大楼外送点|管理委员会|大楼管理中心|纹绣|不动产|洗车场|加油站|安养中心|车业|产险|国税局|'
    r'房屋.*店|宠物馆.*店|彩妆|刺青|眼镜|国小$|国中$|大厦$|里活动中心|龙鱼专卖|百货.*店|重车$')


def check(condition, message):
    if not condition:
        raise ValueError(message)


def targets(regions):
    def archive(path):
        return subprocess.check_output(['git', 'show', f'{BASELINE}:data-snapshot/{path}'], cwd=ROOT)

    manifest = json.loads(archive('manifest.json'))['archives']
    hashes = {}

    def old(name):
        path = f'{name}.json.zst'
        raw = archive(path)
        hashes[path] = hashlib.sha256(raw).hexdigest()
        check(hashes[path] == manifest[name], f'Bad baseline archive: {path}')
        return json.loads(subprocess.check_output(['zstd', '-dcq'], input=raw))

    early = old('enrichments')
    late = old('additional-enrichments')
    by_name = {r['name_zh']: r['id'] for r in regions}
    rows = []
    for name in ('scenic-areas', 'open-places', 'world-places', 'osm-places', 'additional-places',
                 'rated-osm-places', 'wikivoyage-places'):
        for row in old(name):
            slug = row['slug']
            if name in ('scenic-areas', 'open-places', 'world-places'):
                row.update(early.get(slug, {}))
            row.update(late.get(slug, {}))
            if not row.get('city_zh'):
                row['region'] = 'world' if name == 'world-places' else by_name[row['province_zh']]
                rows.append(row)
    check(len(rows) == len({r['slug'] for r in rows}) == 7686, 'Unexpected city gap baseline')
    return sorted(rows, key=lambda r: r['slug']), hashes


def macao_anchor(gazetteer, guide):
    with zipfile.ZipFile(gazetteer) as z:
        entries = {a[0]: a for a in (line.split('\t') for line in z.read('MO.txt').decode().splitlines())}
    anchor = entries['1821272']
    check('澳门半岛' in anchor[3].split(',') and anchor[8] == 'MO', 'Missing peninsula reference')
    check(entries['11875160'][1] == 'Cotai' and '路氹填海區' in entries['11875160'][3], 'Missing Cotai reference')
    revision = next(p for p in guide['query']['pages'] if p.get('pageid') == 20644)['revisions'][0]
    text = revision['slots']['main']['content']
    check(revision['revid'] == 5430897 and all('[[Macau/' + k + '|' in text
          for k in ('Peninsula', 'Cotai', 'Coloane', 'Taipa')), 'Unexpected Macau travel groups')
    return Point(float(anchor[5]), float(anchor[4]))


def source_checks(rows, geonames, overture, archives):
    # The local Overture SELECT has coordinates and names, no address/admin
    # columns. Reject schema drift so new address evidence must be reviewed.
    fields = {'id', 'names', 'longitude', 'latitude', 'basic_category', 'sources', 'confidence'}
    check(all(r.keys() == fields for r in overture), 'Recheck Overture source fields')
    original = {f'geonames-{r["id"]}': r for r in geonames}
    original.update({f'overture-{r["id"]}': r for r in overture})
    adm2 = {}
    for country, archive in archives.items():
        with zipfile.ZipFile(archive) as z, z.open(country + '.txt') as handle:
            for line in handle:
                if b'\tADM2\t' not in line:
                    continue
                r = line.decode().split('\t')
                if r[7] == 'ADM2' and r[8] == country and r[11]:
                    adm2[(country, r[10], r[11])] = (r[0], r[3].split(','))
    decisions = {}
    for p in rows:
        if p['source'] not in ('geonames', 'overture'):
            continue
        slug = p['slug']
        src = original[slug]
        check(all(abs(a-b) < 1e-6 for a, b in zip(p['coordinates'], (src['longitude'], src['latitude']))), slug)
        if p['source'] == 'geonames':
            key = (src['country'], src['admin1'], src['admin2'])
            if src['admin2'] and src['country'] in archives:
                identifier, labels = adm2[key]
                if p['city'] not in labels:
                    p['evidence'].update(geoNamesAdmin=list(key), geoNamesAdminId=identifier, aliases=labels)
                    decisions[slug] = 'geonames-admin2-conflict'
        elif p['city'] == '高雄市' and p['name'] in POINT_CONFLICT:
            p['evidence']['sourceName'] = src['names']['primary']
            p['coordinate_status'] = 'unverified'
            decisions[slug] = 'point-name-conflict'
        elif p['name'] in REGIONAL_NAMES:
            decisions[slug] = 'regional-identity-needs-review'
        elif REVIEW_TYPE.search(p['name']):
            decisions[slug] = 'destination-type-needs-review'
    return decisions


def boundary_info(rel, parents, identities):
    tags = rel.tags
    qid = tags.get('wikidata')
    level = tags.get('admin_level')
    chain = parents.get(qid, {}).get('parents', [])
    region = identities.get(chain[0]) if len(chain) == 1 else None
    city = tags.get('name:zh-Hans') or tags.get('name:zh') or tags.get('name')
    english = (tags.get('name:en') or '').removesuffix(' City')
    evidence = dict(version=rel.version, wikidata=qid)
    if level == '4' and tags.get('ISO3166-2', '').startswith('TW-'):
        region = 'taiwan'
        evidence.update(method='county-or-city', iso=tags['ISO3166-2'])
    elif level == '5' and region and (region in {'fujian', 'hong-kong'} or
                                    rel.id in (3009732, 3486449, 4430826)):  # three museum cities
        evidence.update(method='city', parent=chain[0])
    elif level == '6' and region in DIRECT and city == parents[qid].get('name_zh'):
        # A single current P131 link to the province, not just an absent city polygon.
        evidence.update(method='direct-administration', parent=chain[0])
    elif level == '6' and region == 'macao' and rel.id in PENINSULA | {COTAI}:
        evidence.update(method='travel-group', parent=chain[0], parish=city,
                        wikivoyageRevision=5430897, geonames=11875160 if rel.id == COTAI else 1821272)
        city, english = (city, 'Cotai') if rel.id == COTAI else ('澳门半岛', 'Macau Peninsula')
    else:
        return None
    return dict(region=region, city=city, city_en=english, **evidence)


def read_parts(paths, rows, parents, identities):
    # The extracts share a replication timestamp. Never let one silently
    # replace a different version of a member in the other.
    def retain(store, key, value):
        check(store.setdefault(key, value) == value, f'Conflicting OSM object {key}')

    def objects(kind, ids):
        for path in paths:
            yield from osmium.FileProcessor(str(path), kind).with_filter(osmium.filter.IdFilter(list(ids)))

    boundaries, children = {}, set()
    for path in paths:
        for rel in osmium.FileProcessor(str(path), osmium.osm.RELATION).with_filter(
                osmium.filter.TagFilter(('boundary', 'administrative'))):
            info = boundary_info(rel, parents, identities)
            if info:
                retain(boundaries, rel.id, info)
                if rel.id == KAOHSIUNG:
                    children.update(m.ref for m in rel.members if m.type == 'r' and m.role == 'subarea')
    check(len(children) == 38 and boundaries[KAOHSIUNG]['iso'] == 'TW-KHH', 'Missing Kaohsiung districts')
    check(PENINSULA | {COTAI} <= boundaries.keys(), 'Missing Macau parishes')
    # Enforce any explicit city on the original OSM object, including when a
    # district polygon gives a different result. Never parse a name as an address.
    addresses = {}
    for kind, prefix in ((osmium.osm.NODE, 'node'), (osmium.osm.WAY, 'way'), (osmium.osm.RELATION, 'relation')):
        targets_by_type = {int(r['osm_id'].split('/')[1]) for r in rows if r.get('osm_id', '').startswith(prefix + '/')}
        for obj in objects(kind, targets_by_type):
            if obj.tags.get('addr:city'):
                retain(addresses, f'{prefix}/{obj.id}', obj.tags['addr:city'])
    trail_ids = {r['osm_id'] for r in rows if r.get('scope') == 'trail' and r.get('osm_id')}
    routes = {int(k[9:]) for k in trail_ids if k.startswith('relation/')}
    needed = {int(k[4:]) for k in trail_ids if k.startswith('way/')}
    members, trails, ways, nodes = {}, {}, {}, {}
    for rel in objects(osmium.osm.RELATION, boundaries.keys() | children | routes):
        if rel.id in routes:
            if not any(m.type == 'r' for m in rel.members):
                refs = [m.ref for m in rel.members if m.type == 'w']
                retain(trails, f'relation/{rel.id}', refs)
                needed.update(refs)
            continue
        rings = [(m.ref, m.role) for m in rel.members if m.type == 'w']
        check(all(role in ('outer', 'inner') for _, role in rings), f'Unclassified ring in {rel.id}')
        retain(members, rel.id, rings)
        needed.update(ref for ref, _ in rings)
    for way in objects(osmium.osm.WAY, needed):
        retain(ways, way.id, [n.ref for n in way.nodes])
    node_ids = {ref for ids in ways.values() for ref in ids}
    for node in objects(osmium.osm.NODE, node_ids):
        retain(nodes, node.id, (node.location.lon, node.location.lat))
    lines = {wid: LineString([nodes[n] for n in refs]) for wid, refs in ways.items()
             if len(refs) >= 2 and all(n in nodes for n in refs)}
    for tid in trail_ids:
        if tid.startswith('way/'):
            trails[tid] = [int(tid[4:])]
    return boundaries, children, members, lines, trails, addresses


def geometry(members, lines):
    # OSM cuts off a separate outer component of Kaohsiung. Accept only rings
    # already closed in the source, without stitching gaps or filling holes.
    shapes, omitted = {}, {}
    for rid, rings in members.items():
        missing = [(ref, role) for ref, role in rings if ref not in lines]
        if missing:
            check(rid in (KAOHSIUNG, 2106668) and missing == [(654482084, 'outer')],
                  f'Unexpected missing members in {rid}: {missing}')
            omitted[rid] = [ref for ref, _ in missing]
        segments = [lines[ref] for ref, _ in rings if ref in lines]
        _, cuts, dangles, invalid = shapely.polygonize_full(segments)
        check(cuts.is_empty and dangles.is_empty and invalid.is_empty, f'Broken rings in {rid}')
        shape = shapely.build_area(GeometryCollection(segments))
        check(shape.is_valid and not shape.is_empty, f'Invalid polygon in {rid}')
        shapely.prepare(shape)
        shapes[rid] = shape
    return shapes, omitted


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, default=ROOT / 'scripts/data/city-gaps.json')
    parser.add_argument('--audit', type=Path, default=ROOT / '.cache/additional/city-gaps-audit.json')
    args = parser.parse_args()
    inventory = {r['path']: r['sha256'] for r in json.loads((ROOT / 'data-records/inventory.json').read_text())['files']}
    hashes = {}

    def checked(file):
        path = '.cache/' + file
        with (ROOT / path).open('rb') as stream:
            hashes[path] = hashlib.file_digest(stream, 'sha256').hexdigest()
        check(inventory[path] == hashes[path], f'Bad local evidence: {path}')
        return ROOT / path

    def cached(file):
        return json.loads(checked(file).read_text())

    rows, archives = targets(cached('osm/regions.json'))
    parents = cached('osm/admin-parents.json')
    identities = cached('osm/province-identities.json')
    snapshots = cached('osm/assignment-audit.json')['snapshots']
    check(snapshots['china'] == snapshots['taiwan'] == '2026-10-02T20:21:34Z', 'Different OSM snapshots')
    anchor = macao_anchor(checked('additional/MO.zip'), cached('additional/wikivoyage-en-cities-3ccfa71b9981.json'))
    paths = [checked(f'osm/{key}-travel.osm.pbf') for key in ('china', 'taiwan')]
    boundaries, children, members, lines, trails, addresses = read_parts(paths, rows, parents, identities)
    shapes, omitted = geometry(members, lines)
    land = shapely.union_all([shapes[i] for i in sorted(PENINSULA)])
    peninsula, = [part for part in shapely.get_parts(land) if part.contains(anchor)]
    ids = sorted(shapes)
    tree = shapely.STRtree([shapes[rid] for rid in ids])

    def evaluate(row):
        point = Point(row['longitude'], row['latitude'])
        hits = {ids[i] for i in tree.query(point, predicate='intersects')}
        matched = hits & boundaries.keys()
        if row.get('city_en') or row.get('coordinate_status'):
            return 'existing-english-or-unverified-coordinate', {}
        if row['region'] == 'world':
            return 'outside-domestic-review', {}
        if row['region'] in ('beijing', 'chongqing'):
            return 'prior-municipal-hold', {}
        if row['slug'] in EXTENSIVE or row.get('subtype') == 'range':
            return 'extent-needs-review', {}
        if len(matched) != 1:
            return ('multiple-boundaries' if matched else 'no-verified-group'), {'matches': sorted(matched)}
        rid, = matched
        info = boundaries[rid]
        area = shapes[rid]
        evidence = {'osmRelation': rid}
        if info['region'] != row['region'] or not area.contains(point):
            return 'region-or-boundary-conflict', evidence
        if info['method'] == 'direct-administration' and (not info['city_en'] or row.get('district_zh') != info['city']):
            return 'direct-district-not-confirmed', evidence
        address = addresses.get(row.get('osm_id'))
        if address:
            evidence['osmAddressCity'] = address
            allowed = {info['city'], info['city_en']}
            if info['region'] == 'macao':
                allowed.update({'澳门', '澳門', 'Macau', 'Macao'})
            if address not in allowed:
                return 'conflicting-address-city', evidence
        if rid == KAOHSIUNG:
            districts = hits & children
            if len(districts) != 1 or not shapes[next(iter(districts))].contains(point):
                return 'district-not-confirmed', evidence
            evidence['osmSubarea'] = next(iter(districts))
        if rid in PENINSULA and not peninsula.contains(point):
            return 'off-peninsula', evidence
        if row.get('scope') == 'trail':
            refs = trails.get(row.get('osm_id'))
            if not refs or any(ref not in lines or not area.contains(lines[ref]) for ref in refs):
                return 'unverified-or-crossing-trail', evidence
            evidence['containedWays'] = len(refs)
        return None, evidence

    records, held = [], []
    for row in rows:
        reason, evidence = evaluate(row)
        result = dict(slug=row['slug'], name=row['name_zh'], region=row['region'], source=row['source_id'],
                      coordinates=[row['longitude'], row['latitude']], evidence=evidence)
        if reason:
            held.append(dict(**result, reason=reason))
        else:
            info = boundaries[evidence['osmRelation']]
            check(info['city'] and info['city_en'], f'Missing city labels for {row["slug"]}')
            records.append(dict(**result, city=info['city'], city_en=info['city_en']))

    check(len(records) == 6416, 'Unexpected initial spatial matches')
    checks = source_checks(records, cached('additional/geonames-candidates.json'),
                           cached('additional/overture-candidates.json'),
                           {code: checked(f'additional/{code}.zip') for code in ('CN', 'TW')})
    conflicts = [dict(r, reason=checks[r['slug']]) for r in records if r['slug'] in checks]
    records = [r for r in records if r['slug'] not in checks]
    held.extend(conflicts)
    summary = dict(reviewed=len(rows), filled=len(records), held=len(held),
                   byRegion=dict(sorted(Counter(r['region'] for r in records).items())),
                   reasons=dict(sorted(Counter(r['reason'] for r in held).items())))
    report = dict(baselineCommit=BASELINE, archiveSHA256=archives, evidenceSHA256=hashes,
                  osmSnapshot=snapshots['china'], omittedOuterWays=omitted, coordinateOrder=['longitude', 'latitude'],
                  boundaries={rid: boundaries[rid] for rid in sorted(boundaries)}, summary=summary, records=records,
                  conflicts=conflicts)
    atomic(args.output, report)
    atomic(args.audit, dict(baselineCommit=BASELINE, summary=summary, unresolved=held))
    print(json.dumps(summary, ensure_ascii=False))


if __name__ == '__main__':
    main()
