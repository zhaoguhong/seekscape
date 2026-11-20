"""Acquire short, native-language introductions for catalog places with verifiable identities."""
import hashlib
import json
import math
import re
import sys
import time
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor

from data_provenance import ROOT, atomic, download
from ordinary_catalog import read_catalog

cache = ROOT / '.cache/data'
places = read_catalog()
by_slug = {p['slug']:p for p in places}
qids = Counter(p.get('wikidata_id') for p in places)
names = Counter((p.get('city_zh'),p['name_zh']) for p in places)
grades = json.loads((ROOT/'public/data/grade-enrichments.json').read_text())
entities = json.loads((ROOT/'.cache/additional/selected-place-profiles.json').read_text())
sources = {'zh':defaultdict(list),'en':defaultdict(list)}
for item in entities:
    place = by_slug[item['slug']]
    entity = item['entity']
    qid = entity.get('id')
    if not qid or place.get('wikidata_id') != qid or qids[qid] != 1 or place.get('grade') or place['slug'] in grades:
        continue
    for lang in sources:
        link = entity.get('sitelinks',{}).get(lang+'wiki',{})
        if link.get('title'):
            sources[lang][link['title']].append(place)

# Local names without identifiers are admitted only with an exact, unique title and a nearby article coordinate.
for p in places:
    if p.get('province_zh')=='江苏省' and p.get('city_zh')=='苏州市' and names['苏州市',p['name_zh']]==1 and re.search('馆|园|寺|塔|桥|墓|遗址|故居|古镇|道院|祠|山庄',p['name_zh']):
        entries=sources['zh'][p['name_zh']]
        if not any(r['slug']==p['slug'] for r in entries):
            entries.append(p)

def lead(text,lang):
    # Discard ellipses, broken parentheses, citations, pronunciation guides and operational advice.
    line=next(iter((text or '').strip().splitlines()),'').strip()
    if re.search(r'^(?:以下|List of)|may refer to|可以指|可以指代|可能指',line,re.I):
        return
    if lang=='en':
        line=re.sub(r"\s*\((?:traditional Chinese:|simplified Chinese:|Chinese:|pinyin:|Mandarin:|pronounced |Chinese pronunciation:)[^()]*\)",'',line,flags=re.I)
    if lang=='zh':
        bits=re.findall(r'[^。！？]+[。！？]',line)
    else:
        chunks=re.split(r'(?<=[.!?])\s+(?=[A-Z“"])',line)
        bits=[]
        buffer=''
        for chunk in chunks:
            buffer=(buffer+' '+chunk).strip()
            if re.search(r'\b(?:St|Mt|Dr|Mr|Mrs|Ms|No|Prof|Rev|Jr|Sr|[A-Z])\.$',buffer):
                continue
            if buffer.endswith(('.', '!', '?', '."', '.”')):
                bits.append(buffer)
            buffer=''
    size=210 if lang=='zh' else 530
    current=''
    for bit in bits[:3]:
        bit=bit.strip()
        if re.search(r'\[|\]|…|\.{3}|[{}]|https?:|开放时间|门票|营业时间|opening hours|admission fee|门票|票价|暂停开放|暂时关闭|臨時關閉|临时关闭|即将|目前正在|currently closed|temporarily closed|as of (?:this|last) year|will reopen|\bcitation needed\b',bit,re.I):break
        if re.search(r'(?<![a-z])(?:[AＡ]{2,5}|[1-5一二三四五][\s-]*[aAＡ])(?:\b|[级級旅游景區区])|[AＡ][级級]|(?:five|four|three|two|one)[ -]A\b|(?:免费|免費|免票|票價|門票|開放時間|暂停营业|暫停開放|scenic (?:area|attraction) rat(?:ing|ed)|admission is free|closed (?:to|for)|temporarily|opening times)',bit,re.I):
            break
        if bit.count('(')!=bit.count(')') or bit.count('（')!=bit.count('）'):break
        if len(current)+len(bit)>size:break
        current+=(' ' if current and lang=='en' else '')+bit
    if len(current)>=(18 if lang=='zh' else 60) and (lang!='zh' or re.search('[\u3400-\u9fff]',current)):
        return current

def fetch(lang):
    out=[]; log=[]
    titles=sorted(sources[lang],key=lambda n:(not any(p.get('city_zh')=='苏州市' for p in sources[lang][n]),n))
    for pos in range(0,len(titles),20):
        batch=titles[pos:pos+20]
        params=dict(action='query',format='json',formatversion='2',prop='extracts|pageprops|coordinates|info',exintro='1',explaintext='1',exchars='900',exlimit='20',ppprop='wikibase_item|disambiguation',colimit='max',titles='|'.join(batch))
        path=cache/f'wp-intros-{lang}-{hashlib.sha256(json.dumps(params,sort_keys=True,ensure_ascii=False).encode()).hexdigest()[:16]}.json'
        def validate(raw):
            data=json.loads(raw)
            if not data.get('query',{}).get('pages') or 'error' in data or 'continue' in data:raise ValueError('Incomplete article response: '+str(data.get('error') or data.get('continue')))
        cached=path.exists() and '--refresh' not in sys.argv
        for attempt in range(4):
            try:
                raw=download(path,'https://'+lang+'.wikipedia.org/w/api.php',source_id='wikipedia',source_version='Article lastrevid in MediaWiki response',params=params,refresh='--refresh' in sys.argv,headers={'User-Agent':'Seekscape/1.0 (https://seekscape.zhaoguhong.com/; place descriptions)'},timeout=35,validate=validate)
                break
            except Exception:
                if attempt==3:raise
                time.sleep(4*(attempt+1))
        query=json.loads(raw)['query']
        normalized={r['to']:r['from'] for r in query.get('normalized',[])}
        for page in query['pages']:
            title=normalized.get(page['title'],page['title'])
            matches=sources[lang].get(title,[])
            points=page.get('coordinates') or []
            props=page.get('pageprops',{})
            desc=lead(page.get('extract'),lang)
            for p in matches:
                reason='accepted'
                same_id=props.get('wikibase_item') and props.get('wikibase_item')==p.get('wikidata_id') and qids[p.get('wikidata_id')]==1
                if not desc or page.get('ns')!=0 or not page.get('lastrevid') or 'disambiguation' in props or page.get('redirect'):reason='no-stable-lead'
                elif not points or len(matches)!=1 or not props.get('wikibase_item'):reason='identity-or-coordinate-missing'
                elif not same_id and (lang!='zh' or title!=p['name_zh'] or p.get('wikidata_id') or qids[props['wikibase_item']] or p.get('city_zh')!='苏州市'):reason='different-identity'
                else:
                    lat,lon=points[0]['lat'],points[0]['lon']
                    km=111.2*math.hypot(lat-p['latitude'],(lon-p['longitude'])*math.cos(math.radians(lat)))
                    if km>(2 if same_id else .25):reason='coordinate-conflict'
                log.append(dict(slug=p['slug'],language=lang,title=title,status=reason,revision=page.get('lastrevid')))
                if reason=='accepted':
                    out.append(dict(slug=p['slug'],name=p['name_zh'],lang=lang,text=desc,provider='Wikipedia',revision=page['lastrevid'],url=f"https://{lang}.wikipedia.org/w/index.php?oldid={page['lastrevid']}"))
        if not cached:time.sleep(1.5)
    return out,log

with ThreadPoolExecutor(max_workers=2) as pool:
    results=list(pool.map(fetch,sources))
atomic(ROOT/'.cache/additional/article-intros.json',[r for rows,_ in results for r in rows])
atomic(ROOT/'.cache/additional/article-intro-audit.json',[r for _,logs in results for r in logs])
print('Accepted article introductions:',[len(rows) for rows,_ in results])
