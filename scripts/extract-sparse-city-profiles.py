"""Find verifiable Chinese article leads for city directories without a Chinese introduction."""
import hashlib
import json
import math
import re
import sys
import time
from collections import Counter, defaultdict
from urllib.parse import unquote, urlparse
from article_lead import lead
from ordinary_catalog import read_catalog
from data_provenance import ROOT, atomic, download

data = ROOT/'public/data'
patches = json.loads((data/'additional-enrichments.json').read_text())
cities = defaultdict(list)
qids = Counter()
names = Counter()
for base in read_catalog():
    p = {**base, **patches.get(base['slug'], {})}
    if p.get('wikidata_id'):
        qids[p['wikidata_id']] += 1
    if not p.get('duplicate_of'):
        names[p['province_zh'], p.get('city_zh'), p['name_zh']] += 1
    if p.get('city_zh'):
        cities[p['province_zh'], p['city_zh']].append(p)

requests = defaultdict(list)
# Measure the baseline independently of the supplements produced by this command.
def has_prior_description(place):
    source = place.get('description_sources', {}).get('zh', {})
    return bool(place.get('description_zh') and not source.get('transcription') and
                source.get('collection') not in {'sparse-city-profiles', 'mct-visitor-profiles', 'regional-visitor-profiles'})

for group in cities.values():
    if any(has_prior_description(p) for p in group):
        continue
    titles = []
    for p in group:
        if p.get('description_sources', {}).get('zh', {}).get('transcription'):
            continue
        if p.get('duplicate_of') or p.get('coordinate_status') == 'unverified' or p.get('scope') == 'trail':
            continue
        link = p.get('guide_links', {}).get('zh', {})
        url = urlparse(link.get('url', ''))
        article = url.hostname == 'zh.wikipedia.org' and url.path.startswith('/wiki/')
        name = unquote(url.path[6:]).replace('_', ' ') if article else p['name_zh']
        if not article and not (p.get('grade') or re.search('博物馆|纪念馆|遗址|古城|寺|公园|古镇|故居', name)):
            continue
        if not name or '|' in name or '/' in name:
            continue
        titles.append((not article, not p.get('grade'), not p.get('wikidata_id'), p['slug'], name, p))
    for *_, name, place in sorted(titles)[:10]:
        requests[name].append(place)

pages = {}
# Reuse validated individual pages in the existing, revision-bearing source snapshots.
cache_dir = ROOT/'.cache/data'
cached_files = sorted(cache_dir.glob('wp-intros-zh-*.json')) + sorted(cache_dir.glob('wp-sparse-zh-*.json'))
for path in ([] if '--refresh' in sys.argv else cached_files):
    for page in json.loads(path.read_text()).get('query', {}).get('pages', []):
        if page.get('title') in requests and (page.get('lastrevid') or page.get('missing')):
            if page.get('lastrevid', 0) >= pages.get(page['title'], {}).get('lastrevid', 0):
                pages[page['title']] = page
needed = sorted(requests.keys() - pages.keys())
def validate(raw):
    response = json.loads(raw)
    if 'continue' in response or 'error' in response or not response.get('query', {}).get('pages'):
        raise ValueError('Incomplete MediaWiki response')
for start in range(0, len(needed), 20):
    batch = needed[start:start+20]
    params = dict(action='query', format='json', formatversion='2', prop='extracts|pageprops|coordinates|info',
                  exintro='1', explaintext='1', exchars='900', exlimit='20', ppprop='wikibase_item|disambiguation',
                  colimit='max', titles='|'.join(batch))
    key = hashlib.sha256(json.dumps(params, sort_keys=True, ensure_ascii=False).encode()).hexdigest()[:16]
    path = ROOT/f'.cache/data/wp-sparse-zh-{key}.json'
    cached = path.exists() and '--refresh' not in sys.argv
    raw = download(path, 'https://zh.wikipedia.org/w/api.php', source_id='wikipedia',
                   source_version='Article lastrevid in MediaWiki response', params=params, validate=validate, refresh='--refresh' in sys.argv,
                   headers={'User-Agent':'Seekscape/1.0 (https://seekscape.zhaoguhong.com/; city descriptions)'}, timeout=35)
    for page in json.loads(raw)['query']['pages']:
        pages[page['title']] = page
    if not cached:
        time.sleep(1)

matches, audit = [], []
for title, places in requests.items():
    page = pages.get(title, {})
    props = page.get('pageprops', {})
    coords = page.get('coordinates') or []
    qid = props.get('wikibase_item')
    text = lead(page.get('extract'), 'zh')
    if text and re.search(r'(?:判定[為为]|建[于於])。', text):
        text = None
    for p in places:
        reason = 'accepted'
        if not (page.get('lastrevid') and text and coords and qid) or page.get('ns') != 0 or page.get('redirect') or 'disambiguation' in props:
            reason = 'incomplete-or-ambiguous-article'
        elif len(places) != 1 or (p.get('wikidata_id') and (p['wikidata_id'] != qid or qids[qid] != 1)):
            reason = 'identity-conflict'
        elif not p.get('wikidata_id') and (qids[qid] or title != p['name_zh'] or
                                           names[p['province_zh'], p['city_zh'], p['name_zh']] != 1):
            reason = 'name-only-identity-unconfirmed'
        else:
            lat, lon = coords[0]['lat'], coords[0]['lon']
            km = 111.2 * math.hypot(lat - p['latitude'], (lon - p['longitude']) * math.cos(math.radians(lat)))
            if km > (2 if p.get('wikidata_id') else .25):
                reason = 'coordinate-conflict'
        if reason == 'accepted':
            matches.append(dict(slug=p['slug'], name=p['name_zh'], city=p['city_zh'], province=p['province_zh'],
                                revision=page['lastrevid'], title=title, text=text, qid=qid, coordinates=[lat, lon]))
        else:
            audit.append(dict(slug=p['slug'], title=title, reason=reason))
atomic(ROOT/'scripts/data/sparse-city-profiles.json', matches)
atomic(ROOT/'.cache/additional/sparse-city-unmatched.json', audit)
print(len(needed), 'titles requested;', len(matches), 'profiles;', len(audit), 'unresolved')
