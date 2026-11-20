"""Local acquisition journal shared with the Node importers (no network on import)."""
import datetime
import hashlib
import json
import os
import pathlib
import shutil
import uuid
import requests

ROOT = pathlib.Path(__file__).resolve().parent.parent


def now():
    return datetime.datetime.now(datetime.timezone.utc).isoformat(timespec='milliseconds').replace('+00:00', 'Z')


def relative(path):
    return str(pathlib.Path(path).resolve().relative_to(ROOT.resolve()))


def sidecar(kind, path):
    key = hashlib.sha256(relative(path).encode()).hexdigest()
    return ROOT / f'.cache/provenance/{kind}/{key}.json'


def atomic(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_name(path.name + '.' + str(uuid.uuid4()) + '.tmp')
    temporary.write_bytes(value if isinstance(value, bytes) else json.dumps(value, ensure_ascii=False, indent=2).encode())
    temporary.replace(path)


def read_json(path):
    return json.loads(path.read_text()) if path.exists() else None


def artifact(path):
    path = pathlib.Path(path)
    if not path.exists():
        return {'path': relative(path), 'missing': True}
    info = path.stat()
    identity = {'bytes': info.st_size, 'mtimeNs': str(info.st_mtime_ns), 'ctimeNs': str(info.st_ctime_ns)}
    file = sidecar('fingerprints', path)
    cached = read_json(file)
    if not cached or any(cached.get(key) != value for key, value in identity.items()):
        digest = hashlib.sha256()
        with path.open('rb') as stream:
            while chunk := stream.read(1024 * 1024):
                digest.update(chunk)
        cached = {**identity, 'sha256': digest.hexdigest()}
        atomic(file, cached)
    return {'path': relative(path), **identity, 'sha256': cached['sha256'], 'modifiedAt': datetime.datetime.fromtimestamp(info.st_mtime, datetime.timezone.utc).isoformat(timespec='milliseconds').replace('+00:00', 'Z')}


def snapshot(path):
    file = artifact(path)
    if file.get('missing'):
        return file
    stored = ROOT / f'.cache/provenance/snapshots/{file["sha256"]}/{pathlib.Path(path).name}'
    stored.parent.mkdir(parents=True, exist_ok=True)
    if not stored.exists():
        shutil.copyfile(path, stored)
    return {**file, 'storedPath': relative(stored)}


def event(**entry):
    recorded = now()
    identifier = recorded.replace(':', '-') + '-' + str(uuid.uuid4())
    configuration = read_json(ROOT / 'data-records/sources.json') or {}
    source = next((source for source in configuration.get('sources', []) if source['id'] == entry.get('sourceId')), None)
    context = {'source': {key: source.get(key) for key in ['id', 'name', 'url', 'license', 'version']}} if source else {}
    result = {'schemaVersion': 1, 'id': identifier, 'recordedAt': recorded, **context, **entry}
    atomic(ROOT / f'data-records/history/{identifier}.json', result)
    return result


def reuse(path, **context):
    metadata = read_json(sidecar('cache', path)) or {}
    return event(type='acquisition', mode='cache-reuse', status='success', **context,
                 downloadedAt=metadata.get('downloadedAt'),
                 downloadTimeEvidence=metadata.get('downloadTimeEvidence', 'recorded-network-response' if metadata.get('downloadedAt') else 'unrecorded-legacy-cache'), artifact=artifact(path))


def valid_cache(path, request=None):
    file = artifact(path)
    if file.get('missing'):
        return False
    metadata = read_json(sidecar('cache', path))
    if not metadata:
        return True
    key = hashlib.sha256(json.dumps(request, ensure_ascii=False, separators=(',', ':')).encode()).hexdigest() if request else metadata['requestKey']
    return metadata['requestKey'] == key and metadata['artifact']['sha256'] == file['sha256']


def record_download(path, *, request, source_id, started_at, source_version=None, http_status=200, response_headers=None, mode='network'):
    file = snapshot(path)
    downloaded = now()
    entry = event(type='acquisition', mode=mode, status='success', sourceId=source_id,
                  sourceVersion=source_version, request=request, startedAt=started_at, finishedAt=downloaded,
                  downloadedAt=downloaded, downloadTimeEvidence='recorded-network-response',
                  httpStatus=http_status, responseHeaders=response_headers or {}, artifact=file)
    key = hashlib.sha256(json.dumps(request, ensure_ascii=False, separators=(',', ':')).encode()).hexdigest()
    atomic(sidecar('cache', path), {'requestKey': key, 'requestUrl': request['url'], 'sourceId': source_id, 'sourceVersion': source_version,
                                 'downloadedAt': downloaded, 'httpStatus': http_status, 'artifact': file, 'eventId': entry['id']})
    return entry


def download(path, url, *, source_id, refresh=False, source_version=None, params=None, headers=None, timeout=120, validate=None):
    path = pathlib.Path(path)
    address = requests.Request('GET', url, params=params).prepare().url
    request = {'method': 'GET', 'url': address}
    key = hashlib.sha256(json.dumps(request, ensure_ascii=False, separators=(',', ':')).encode()).hexdigest()
    if not refresh and path.exists():
        try:
            data = path.read_bytes()
            if not data:
                raise ValueError('Empty cache')
            metadata = read_json(sidecar('cache', path))
            if metadata and (metadata['requestKey'] != key or metadata['artifact']['sha256'] != artifact(path)['sha256']):
                raise ValueError('Cache request or checksum changed')
            if validate:
                validate(data)
            reuse(path, sourceId=source_id, sourceVersion=source_version, request=request)
            return data
        except (ValueError, KeyError) as error:
            event(type='cache-validation', status='invalid', sourceId=source_id, request=request, cachePath=relative(path), reason=str(error))
    previous = snapshot(path)
    started = now()
    response = None
    try:
        response = requests.get(url, params=params, headers=headers, timeout=timeout)
        response.raise_for_status()
        if not response.content:
            raise ValueError('Empty response')
        if validate:
            validate(response.content)
        atomic(path, response.content)
        entry = record_download(path, request=request, source_id=source_id, started_at=started, source_version=source_version,
                                http_status=response.status_code, response_headers={'etag': response.headers.get('ETag'), 'lastModified': response.headers.get('Last-Modified'), 'contentLength': response.headers.get('Content-Length')})
        if not previous.get('missing'):
            event(type='cache-replacement', sourceId=source_id, acquisitionEventId=entry['id'], previousArtifact=previous, artifact=entry['artifact'])
        return response.content
    except Exception as error:
        event(type='acquisition', mode='network', status='failed', sourceId=source_id, sourceVersion=source_version,
              request=request, startedAt=started, finishedAt=now(), httpStatus=response.status_code if response is not None else None,
              cachePath=relative(path), error=str(error))
        raise
