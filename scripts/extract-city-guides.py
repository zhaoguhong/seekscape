"""Collect named see-listings from regional travel guides, retaining page revisions."""
import hashlib
import json
import math
import re
import sys
from concurrent.futures import ThreadPoolExecutor

from data_provenance import ROOT, atomic, download
from place_boundaries import PlaceBoundaries

# A selected city guide from each administrative region, plus smaller destinations.
# Zhejiang is covered separately by the established eleven-city import.
groups = [
    ('beijing', '北京', 'Beijing'), ('tianjin', '天津', 'Tianjin'),
    ('hebei', '承德', 'Chengde'), ('shanxi', '大同', 'Datong'),
    ('inner-mongolia', '呼和浩特', 'Hohhot'), ('liaoning', '沈阳', 'Shenyang'),
    ('jilin', '长春', 'Changchun'), ('heilongjiang', '哈尔滨', 'Harbin'),
    ('shanghai', '上海', 'Shanghai'), ('jiangsu', '苏州', 'Suzhou'),
    ('jiangsu', '南京', 'Nanjing'), ('anhui', '歙县', 'She County'),
    ('fujian', '泉州', 'Quanzhou'), ('jiangxi', '景德镇', 'Jingdezhen'),
    ('shandong', '济南', 'Jinan'), ('henan', '洛阳', 'Luoyang'),
    ('hubei', '武汉', 'Wuhan'), ('hunan', '长沙', 'Changsha'),
    ('guangdong', '潮州', 'Chaozhou'), ('guangxi', '桂林', 'Guilin'),
    ('hainan', '海口', 'Haikou'), ('chongqing', '重庆', 'Chongqing'),
    ('sichuan', '成都', 'Chengdu'), ('guizhou', '贵阳', 'Guiyang'),
    ('yunnan', '大理', 'Dali'), ('tibet', '拉萨', 'Lhasa'),
    ('shaanxi', '西安', "Xi'an"), ('gansu', '敦煌', 'Dunhuang'),
    ('qinghai', '西宁', 'Xining'), ('ningxia', '银川', 'Yinchuan'),
    ('xinjiang', '喀什', 'Kashgar'), ('taiwan', '台南', 'Tainan'),
    ('hong-kong', '香港', 'Hong Kong'), ('macao', '澳门', 'Macau'),
]
cache = ROOT / '.cache/additional'
rejected, listings, pages = [], [], []


def fetch_batch(job):
    language, batch = job
    titles = {r[1 if language == 'zh' else 2]: r[0] for r in batch}
    key = hashlib.sha256('|'.join(titles).encode()).hexdigest()[:12]
    path = cache / f'wikivoyage-{language}-cities-{key}.json'
    def validate(raw):
        if not isinstance(json.loads(raw).get('query', {}).get('pages'), list):
            raise ValueError('Missing MediaWiki pages')
    raw = download(path, f'https://{language}.wikivoyage.org/w/api.php',
                   params={'action':'query','format':'json','formatversion':'2','titles':'|'.join(titles),
                           'prop':'revisions','rvprop':'ids|timestamp|content','rvslots':'main','redirects':'1'},
                   headers={'User-Agent':'Seekscape/1.0 (travel directory; public listing research)'},
                   source_id='wikivoyage', source_version='MediaWiki page revisions in response',
                   refresh='--refresh' in sys.argv, validate=validate)
    query = json.loads(raw)['query']
    for redirect in query.get('normalized', []) + query.get('redirects', []):
        if redirect['from'] in titles:
            titles[redirect['to']] = titles[redirect['from']]
    return language, titles, query['pages']


jobs = [(lang, groups[i:i+6]) for lang in ('zh', 'en') for i in range(0, len(groups), 6)]
with ThreadPoolExecutor(max_workers=2) as pool:
    responses = list(pool.map(fetch_batch, jobs))
bounds = PlaceBoundaries()
for lang, titles, response in responses:
    for page in response:
        title = page['title']
        rev = next(iter(page.get('revisions', [])), {})
        pages.append({'language':lang, 'title':title, 'revision':rev.get('revid'), 'region':titles.get(title)})
        body = re.sub(r'<!--.*?-->', '', rev.get('slots', {}).get('main', {}).get('content', ''), flags=re.S)
        # Only discrete sightseeing listings. Ignore nested templates conservatively.
        for match in re.finditer(r'\{\{\s*see\s*\|((?:[^{}]|\{(?!\{)|\}(?!\}))*?)\}\}', body, re.I | re.S):
            fields = {k.lower():v.strip() for k,v in re.findall(r'(?:^|\|)\s*(\w+)\s*=\s*([^|]*)', match[1])}
            name = fields.get('name', '')
            ref = {'language':lang, 'article':title, 'name':name, 'revision':rev['revid']}
            # Avoid publishing prose, multiple names joined in one field, or wiki markup.
            pattern = r'[\u3400-\u9fff][\u3400-\u9fff0-9·（）()－-]{1,38}'
            zh = next((s for s in (name, fields.get('alt','')) if re.fullmatch(pattern, s)), '')
            try:
                lat, lon = float(fields.get('lat','')), float(fields.get('long',''))
                if not (math.isfinite(lat) and math.isfinite(lon) and 18 <= lat <= 54 and 73 <= lon <= 136):
                    raise ValueError()
            except ValueError:
                rejected.append({**ref, 'reason':'missing-or-invalid-coordinates'})
                continue
            if not zh:
                rejected.append({**ref, 'reason':'no-unambiguous-chinese-name'})
                continue
            admin = bounds.assign(lon, lat)
            if not admin or admin['region_id'] != titles.get(title):
                rejected.append({**ref, 'reason':'article-region-coordinate-conflict'})
                continue
            listings.append({**admin, **ref, 'pageid':page['pageid'], 'snapshot':rev['timestamp'],
                             'name_zh':zh, 'name_en':name if lang == 'en' and re.fullmatch(r"[A-Za-zÀ-ž0-9 '.,&’()/-]+",name) else '',
                             'latitude':lat,'longitude':lon,
                             'wikidata_id':fields.get('wikidata') if re.fullmatch(r'Q\d+', fields.get('wikidata','')) else None})
atomic(cache / 'city-guide-listings.json', listings)
atomic(cache / 'city-guide-extraction.json', {'pages':pages, 'accepted':len(listings), 'rejected':rejected})
print(f'{len(pages)} article results, {len(listings)} named sightseeing listings with checked coordinates')
