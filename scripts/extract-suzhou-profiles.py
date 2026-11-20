"""Join original museum notes and factual heritage dates to unique Suzhou sites."""
import json
import re
import sys
from collections import Counter, defaultdict
from data_provenance import ROOT, atomic, download
from ordinary_catalog import read_catalog
from rating_table import Rows

source=next(s for s in json.loads((ROOT/'data-records/sources.json').read_text())['sources'] if s['id']=='suzhou-place-facts')
pages={}
for key,url in zip(['museums','heritage','scholar-en','pingtan-en','dongyuan','tongjing','guihua','huqiu','east-taihu'],source['downloadUrls'],strict=True):
    def validate(raw):
        html=raw.decode('utf-8')
        if '</html>' not in html.lower() or len(html)<15000:raise ValueError('Incomplete municipal source '+key)
    raw=download(ROOT/f'.cache/data/suzhou-profile-{key}.html',url,source_id=source['id'],source_version='Municipal publication at recorded URL',headers={'User-Agent':'Mozilla/5.0'},timeout=35,validate=validate,refresh='--refresh' in sys.argv)
    pages[key]=(url,raw.decode('utf-8'))

def table(key):
    parser=Rows()
    parser.feed(pages[key][1])
    return [row for row in parser.rows if row and row[0].isdigit()]

def compact(text):return re.sub(r'\s+','',text)
sites=defaultdict(list)
for p in read_catalog():
    if p.get('province_zh')=='江苏省' and p.get('city_zh')=='苏州市':
        sites[p['name_zh'],p.get('district_zh')].append(p)
rows=[]
audit=[]
def store(name,district,topic,zh,en,record):
    hits=sites[name,district]
    log=dict(name=name,district=district,source=topic,record=record)
    if len(hits)!=1:
        audit.append(dict(**log,status='no-unique-place',candidates=[p['slug'] for p in hits]))
        return
    p=hits[0]
    lang_source='en' if topic.endswith('-en') else 'zh'
    for lang,note in [('zh',zh),('en',en)]:
        if note:
            rows.append(dict(slug=p['slug'],name=name,lang=lang,text=note,provider='suzhou',url=pages[topic][0],sourceLanguage=lang_source,record=record,kind=topic))
    audit.append(dict(**log,slug=p['slug'],status='matched'))

museums={compact(r[2]):compact(r[3]) for r in table('museums') if len(r)==6}
for name,district,ref,anchor,zh,en in json.loads((ROOT/'scripts/data/suzhou-place-notes.json').read_text()):
    key=ref if ref in pages else 'museums'
    text=pages[key][1] if key==ref else museums[ref]
    if anchor not in text:raise ValueError('Museum source changed: '+name)
    store(name,district,key,zh,en,ref)

districts={'工业园区':'苏州工业园区','昆山':'昆山市','太仓':'太仓市','常熟':'常熟市','张家港':'张家港市'}
periods={'元':'the Yuan dynasty','北宋':'the Northern Song dynasty','唐至宋':'the Tang through Song dynasties','宋':'the Song dynasty','元—清':'the Yuan through Qing dynasties','商周':'the Shang and Zhou periods','宋-清':'the Song through Qing dynasties','宋明清':'the Song, Ming and Qing dynasties','宋至民国':'the Song dynasty through the Republican period','新石器':'the Neolithic period','新石器时代':'the Neolithic period','明':'the Ming dynasty','明、清':'the Ming and Qing dynasties','明清':'the Ming and Qing dynasties','春秋':'the Spring and Autumn period','民国':'the Republican period','清':'the Qing dynasty','清代':'the Qing dynasty','清、民国':'the Qing dynasty and the Republican period','西周':'the Western Zhou dynasty','梁代':'the Liang dynasty'}
levels={'国保':('全国重点文物保护单位','national'),'省保':('江苏省文物保护单位','provincial'),'市保':('市级文物保护单位','municipal')}
records=table('heritage')
if len(records)<850 or any(len(r)!=9 for r in records):raise ValueError('Unexpected heritage table')
keys=Counter((compact(r[1]),r[3]) for r in records)
for number,name,level,district,era,address,batch,date,kind in records:
    name=compact(name); era=compact(era); record=f'{district}/{name}/{date}'
    if keys[name,district]!=1:
        audit.append(dict(record=record,status='multiple-source-rows'));continue
    district=districts.get(district,district)
    match=re.fullmatch(r'(.*?)(始建|重建)?',era)
    period,event=match.groups()
    translated=periods.get(period)
    if re.fullmatch(r'\d{4}年(?:-\d{4}年)?',period):translated=period.replace('年','').replace('-','–')
    designation,level_en=levels[level]
    zh=f'{name}位于{district}{address.strip()}。苏州文物名录将其列为{designation}，年代记作“{era}”。'
    en=None
    if translated:
        dates=f'It records a rebuilding in {translated}.' if event=='重建' else f'It dates the original construction to {translated}.' if event=='始建' else f'The period recorded for the site is {translated}.'
        en=f"Suzhou’s heritage register lists this site under {level_en} protection. {dates}"
    store(name,district,'heritage',zh,en,record)
priority = json.loads((ROOT/'scripts/data/suzhou-priority-notes.json').read_text())
def validate_priority(raw):
    if '</html>' not in raw.decode('utf-8').lower():
        raise ValueError('Incomplete municipal article')
for key,url in priority['pages'].items():
    raw = download(ROOT/f'.cache/data/suzhou-priority-{key}.html',url,source_id='suzhou-priority',source_version='Municipal publication at recorded URL',headers={'User-Agent':'Mozilla/5.0'},timeout=35,validate=validate_priority,refresh='--refresh' in sys.argv)
    pages[key] = (url,raw.decode('utf-8'))
by_id = {p['slug']:p for records in sites.values() for p in records}
for slug,name,topic,anchor,zh,en in priority['notes']:
    p = by_id.get(slug)
    if not p or p['name_zh'] != name or compact(anchor) not in compact(pages[topic][1]):
        raise ValueError(f'Priority note identity or source changed: {slug} / {anchor}')
    for lang,note in [('zh',zh),('en',en)]:
        if note:
            rows.append(dict(slug=slug,name=name,lang=lang,text=note,url=pages[topic][0],sourceLanguage='en' if topic.endswith('-en') else 'zh',record=anchor,kind=topic))
    audit.append(dict(slug=slug,name=name,source=topic,record=anchor,status='matched'))
atomic(ROOT/'.cache/additional/suzhou-intros.json',rows)
atomic(ROOT/'.cache/additional/suzhou-intro-audit.json',audit)
print('Suzhou museum and heritage records matched:',Counter(r['source'] for r in audit if r['status']=='matched'))
