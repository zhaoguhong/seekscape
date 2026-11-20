"""Extract coordinate-bearing sightseeing listings from Zhejiang travel guides.

Only structured names / coordinates / links are retained. No article bodies,
admission prices or opening hours are republished as current facts.
"""
import concurrent.futures
import hashlib
import json
import re
import sys
import requests
from place_boundaries import PlaceBoundaries, ROOT
import data_provenance as provenance

cache = ROOT / '.cache/additional'
cities = ['杭州','宁波','温州','湖州','嘉兴','绍兴','金华','衢州','舟山','台州','丽水']
english = ['Hangzhou','Ningbo','Wenzhou','Huzhou','Jiaxing','Shaoxing','Jinhua','Quzhou','Zhoushan','Taizhou (Zhejiang)','Lishui']


def query(lang, titles):
    file = cache / f'wikivoyage-{lang}-zhejiang.json'
    params={'action':'query','format':'json','formatversion':'2','titles':'|'.join(titles),'prop':'revisions|langlinks','rvprop':'content|ids|timestamp','rvslots':'main','lllimit':'max','redirects':'1'}
    def validate(data):
        if 'pages' not in json.loads(data).get('query', {}):
            raise ValueError('Missing Wikivoyage pages')
    data = provenance.download(file, f'https://{lang}.wikivoyage.org/w/api.php', params=params, source_id='wikivoyage', refresh='--refresh' in sys.argv, headers={'User-Agent':'Seekscape/0.3 (open travel-map listing importer)'}, timeout=90, validate=validate)
    return lang, json.loads(data)


boundaries = PlaceBoundaries()
accepted, rejected = [], []
with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
    results = list(pool.map(lambda pair: query(*pair), [('zh',cities),('en',english)]))
for lang, data in results:
    for page in data.get('query',{}).get('pages',[]):
        revision = page.get('revisions',[{}])[0]
        text = revision.get('slots',{}).get('main',{}).get('content','')
        if not text:
            continue
        title = page['title']
        for kind, body in re.findall(r'\{\{\s*(see|do)\s*\|(.+?)\}\}',text,re.I|re.S):
            fields = {k:v.strip() for k,v in re.findall(r'(\w+)\s*=\s*([^|]*)',body)}
            try:
                lat, lon = float(fields.get('lat','')), float(fields.get('long',''))
            except ValueError:
                continue
            original = re.sub(r"'{2,5}|\[\[|\]\]",'',fields.get('name','')).strip()
            alt = fields.get('alt','')
            zh = original if re.search(r'[\u4e00-\u9fff]',original) else (re.search(r'[\u4e00-\u9fff][\u4e00-\u9fff·（）()\d\s]+',alt) or [None])[0]
            if not zh:
                continue
            admin = boundaries.assign(lon,lat)
            if not admin or admin['region_id']!='zhejiang':
                rejected.append({'name':zh,'article':title,'latitude':lat,'longitude':lon,'reason':'listing-outside-Zhejiang'})
                continue
            # Hiking trails, sports facilities and generic activities need actual
            # route geometry. See-listings can safely represent named places.
            if kind.lower()=='do' and re.search(r'游泳|影院|电影院|体育馆|租|骑行|cycling|swimming|cinema',original,re.I):
                continue
            key = hashlib.sha256(f'{page["pageid"]}:{zh}'.encode()).hexdigest()[:16]
            accepted.append({'id':key,'name_zh':zh.strip(),'name_en':original if lang=='en' else '', 'latitude':lat,'longitude':lon,'kind':kind.lower(),'pageid':page['pageid'],'revision':revision.get('revid'),'snapshot':revision.get('timestamp'),'language':lang,'article':title,'wikidata_id':fields.get('wikidata') if re.fullmatch(r'Q\d+',fields.get('wikidata','')) else None,**admin})
(cache / 'wikivoyage-listings.json').write_text(json.dumps(accepted, ensure_ascii=False))
(cache / 'wikivoyage-audit.json').write_text(json.dumps({'acceptedListings':len(accepted),'rejected':rejected},ensure_ascii=False,indent=2))
print(f'Wikivoyage: {len(accepted)} listings; {len(rejected)} misplaced coordinates rejected',flush=True)
