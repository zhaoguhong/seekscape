"""Download open geographic / POI data. No geocoder, key or server is needed."""
import concurrent.futures
import datetime
import hashlib
import json
import os
import pathlib
import sys
import time
import zipfile
import io
import xml.etree.ElementTree as ET
import duckdb
import requests
from place_boundaries import PlaceBoundaries
import data_provenance as provenance

ROOT = pathlib.Path(__file__).resolve().parent.parent
CACHE = ROOT / '.cache/additional'
CACHE.mkdir(parents=True, exist_ok=True)
RELEASE = '2026-09-23.1'
REFRESH = '--refresh' in sys.argv


def download(name, url):
    path = CACHE / name
    def validate(data):
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            archive.getinfo(path.stem + '.txt')
    provenance.download(path, url, source_id='geonames', refresh=REFRESH, validate=validate)
    return path


def geonames():
    # Provider transport partitions are combined before applying identical rules.
    existing = ROOT / '.cache/data-research-2026-10-04/CN.zip'
    if not REFRESH and existing.exists() and not (CACHE / 'CN.zip').exists():
        (CACHE / 'CN.zip').write_bytes(existing.read_bytes())
        provenance.event(type='cache-copy', sourceId='geonames', input=provenance.artifact(existing), artifact=provenance.artifact(CACHE / 'CN.zip'), downloadedAt=None, note='Existing research download reused; no new network request.')
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        files = list(pool.map(lambda code: download(f'{code}.zip', f'https://download.geonames.org/export/dump/{code}.zip'), ['CN', 'TW', 'HK', 'MO']))
    selected = {'MT', 'MTS', 'PK', 'HLL', 'RDGE', 'PASS', 'VAL', 'CAVE', 'VLC', 'LK', 'LKS', 'SPNG', 'WLL', 'BCH', 'PRK', 'RESN', 'GDN', 'MUS', 'TMPL', 'MNMT', 'HSTS', 'RUIN'}
    rows = []
    for path in files:
        with zipfile.ZipFile(path) as archive:
            for line in archive.open(path.stem + '.txt'):
                r = line.decode('utf-8').rstrip('\n').split('\t')
                if len(r) != 19 or r[7] not in selected:
                    continue
                rows.append({'id': r[0], 'name': r[1], 'ascii': r[2], 'aliases': r[3].split(',') if r[3] else [], 'latitude': float(r[4]), 'longitude': float(r[5]), 'feature': r[7], 'country': r[8], 'admin1': r[10], 'admin2': r[11], 'elevation': r[15], 'modified': r[18]})
    (CACHE / 'geonames-candidates.json').write_text(json.dumps(rows, ensure_ascii=False))
    print(f'GeoNames: {len(rows)} natural / cultural candidates', flush=True)


def overture():
    output = CACHE / 'overture-candidates.json'
    boundaries = PlaceBoundaries()
    envelopes = {}
    for attributes, geometry in boundaries.provinces + boundaries.fallback + [v for v in boundaries.cities + boundaries.districts if v[0]['verified']]:
        bounds = geometry.bounds
        previous = envelopes.setdefault(attributes['region_id'], list(bounds))
        previous[0] = min(previous[0], bounds[0]); previous[1] = min(previous[1], bounds[1])
        previous[2] = max(previous[2], bounds[2]); previous[3] = max(previous[3], bounds[3])
    envelope_filter = ' OR '.join(f'(bbox.xmin BETWEEN {x1} AND {x2} AND bbox.ymin BETWEEN {y1} AND {y2})' for x1,y1,x2,y2 in envelopes.values())
    # bbox is only the download filter; polygon assignment happens before import.
    categories = ['park', 'garden', 'national_park', 'nature_reserve', 'museum', 'art_gallery', 'historic_site', 'monument', 'landmark', 'tourist_attraction', 'tourist_information', 'beach', 'mountain', 'lake', 'waterfall', 'cave', 'scenic_lookout', 'temple', 'buddhist_temple', 'taoist_temple', 'religious_site', 'amusement_park', 'zoo', 'aquarium', 'recreational_trail_or_path']
    placeholders = ','.join('?' for _ in categories)
    query = f'''SELECT id, names, bbox.xmin AS longitude, bbox.ymin AS latitude,
        basic_category, sources, confidence
        FROM read_parquet(?) WHERE bbox.xmin BETWEEN 73 AND 136 AND bbox.ymin BETWEEN 18 AND 54
        AND ({envelope_filter})
        AND basic_category IN ({placeholders}) AND confidence >= 0.7
        AND regexp_matches(CAST(names AS VARCHAR), '[一-龥]')
        AND operating_status IS DISTINCT FROM 'permanently_closed' '''
    signature = hashlib.sha256((RELEASE + query + json.dumps(categories)).encode()).hexdigest()
    signature_file = CACHE / 'overture-signature.txt'
    part_files = list(CACHE.glob(f'overture-part-{RELEASE}-{signature[:10]}-*.json'))
    if not REFRESH and output.exists() and output.stat().st_size > 3 and signature_file.exists() and signature_file.read_text() == signature and part_files and all(provenance.valid_cache(path) for path in part_files):
        provenance.reuse(output, sourceId='overture', sourceVersion=RELEASE, representation='combined-range-query-results', querySignature=signature)
        urls_file = CACHE / 'overture-urls.json'
        if urls_file.exists():
            for index, url in enumerate(json.loads(urls_file.read_text())):
                part = CACHE / f'overture-part-{RELEASE}-{signature[:10]}-{index}.json'
                if part.exists():
                    provenance.reuse(part, sourceId='overture', sourceVersion=RELEASE, request={'method':'PARQUET-RANGE-QUERY','url':url,'sql':query,'parameters':categories,'signature':signature})
        print('Overture: using cached extraction', flush=True)
        return
    # Regional HTTPS URLs avoid redirects through the global S3 endpoint and
    # still support Parquet range reads and bounding-box predicate pushdown.
    bucket = 'https://overturemaps-us-west-2.s3.us-west-2.amazonaws.com'
    prefix = f'release/{RELEASE}/theme=places/type=place/'
    paths = []
    params = {'list-type':'2', 'prefix':prefix}
    while True:
        name = hashlib.sha256(json.dumps(params,sort_keys=True).encode()).hexdigest()[:16]
        listing_bytes = provenance.download(CACHE / f'overture-listing-{RELEASE}-{name}.xml', bucket, params=params, source_id='overture', source_version=RELEASE, refresh=REFRESH, timeout=45, validate=ET.fromstring)
        listing = ET.fromstring(listing_bytes)
        ns = {'s':'http://s3.amazonaws.com/doc/2006-03-01/'}
        paths.extend(bucket + '/' + v.text for v in listing.findall('s:Contents/s:Key',ns) if v.text.endswith('.parquet'))
        token = listing.find('s:NextContinuationToken',ns)
        if token is None:
            break
        params['continuation-token'] = token.text
    provenance.atomic(CACHE / 'overture-urls.json', paths)
    duckdb.connect().execute('INSTALL httpfs;').close()
    print(f'Overture: extracting {len(paths)} files within {len(envelopes)} region envelopes', flush=True)
    def extract_part(pair):
        index, path = pair
        part = CACHE / f'overture-part-{RELEASE}-{signature[:10]}-{index}.json'
        request = {'method':'PARQUET-RANGE-QUERY','url':path,'sql':query,'parameters':categories,'signature':signature}
        if not REFRESH and provenance.valid_cache(part, request):
            provenance.reuse(part, sourceId='overture', sourceVersion=RELEASE, request=request)
            return index, json.loads(part.read_text())
        previous = provenance.snapshot(part)
        acquisition_started = provenance.now()
        con = duckdb.connect()
        con.execute('LOAD httpfs; SET threads=4; SET external_threads=4; SET memory_limit=\'512MB\'; SET enable_http_metadata_cache=true; SET http_timeout=20; SET http_retries=1;')
        proxy = os.environ.get('HTTPS_PROXY') or os.environ.get('https_proxy')
        if proxy:
            con.execute('SET http_proxy=?', [proxy])
        try:
            cursor = con.execute(query, [path, *categories])
            names = [v[0] for v in cursor.description]
            rows = [dict(zip(names,r)) for r in cursor.fetchall()]
            temporary = part.with_suffix('.tmp.json')
            temporary.write_text(json.dumps(rows, ensure_ascii=False))
            temporary.replace(part)
            entry = provenance.record_download(part, request=request, source_id='overture', source_version=RELEASE, started_at=acquisition_started, http_status=None, mode='network-range-query')
            if not previous.get('missing'):
                provenance.event(type='cache-replacement', sourceId='overture', acquisitionEventId=entry['id'], previousArtifact=previous, artifact=entry['artifact'])
            return index, rows
        except Exception as error:
            provenance.event(type='acquisition', mode='network-range-query', status='failed', sourceId='overture', sourceVersion=RELEASE, request=request, startedAt=acquisition_started, finishedAt=provenance.now(), cachePath=provenance.relative(part), error=str(error))
            raise
        finally:
            con.close()
    rows = []
    started = time.monotonic()
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        futures = {pool.submit(extract_part,pair) for pair in enumerate(paths)}
        completed = 0
        while futures:
            done, futures = concurrent.futures.wait(futures,timeout=30,return_when=concurrent.futures.FIRST_COMPLETED)
            for future in done:
                index, part_rows = future.result()
                rows.extend(part_rows)
                completed += 1
                print(f'Overture file {index+1}: {len(part_rows)} candidates; {completed}/{len(paths)} complete', flush=True)
            if not done:
                print(f'Overture extraction: {round(time.monotonic()-started)}s; {completed}/{len(paths)} files complete', flush=True)
    rows.sort(key=lambda row:row['id'])
    temporary = output.with_suffix('.tmp.json')
    temporary.write_text(json.dumps(rows, ensure_ascii=False))
    temporary.replace(output)
    signature_file.write_text(signature)
    print(f'Overture: {len(rows)} candidates, release {RELEASE}', flush=True)


if __name__ == '__main__':
    geonames()
    overture()
    (CACHE / 'extraction.json').write_text(json.dumps({'processedAt': provenance.now(), 'overtureRelease': RELEASE, 'acquisitionHistory': 'data-records/history/', 'note': 'Processing time is not the download time; cache reuse is recorded separately.'}, indent=2))
