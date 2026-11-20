"""Describe uniquely identified monuments using only the official register's factual fields."""
import json
import re
import sys
from collections import defaultdict
from data_provenance import ROOT, atomic, download
from ordinary_catalog import read_catalog
from rating_table import Rows

source=next(s for s in json.loads((ROOT/'data-records/sources.json').read_text())['sources'] if s['id']=='national-heritage-2019')
url=source['url']
def parse(raw):
    table=Rows()
    table.feed(raw.decode('utf-8'))
    # Entries merged into a previous designation have separate numbering and are not independent sites.
    records=[r for r in table.rows if len(r)==5 and re.fullmatch(r'8-(?!0000)\d{4}-[1-6]-\d{3}',r[1])]
    if len(records)!=762 or len({r[1] for r in records})!=762:raise ValueError('Incomplete eighth national register')
    return records

raw=download(ROOT/'.cache/data/national-heritage-2019.html',url,source_id=source['id'],source_version=source['version'],headers={'User-Agent':'Mozilla/5.0'},timeout=35,validate=parse,refresh='--refresh' in sys.argv)
places=defaultdict(list)
for p in read_catalog():places[p['name_zh']].append(p)
periods={'新石器时代':'Neolithic period','旧石器时代':'Palaeolithic period','春秋':'Spring and Autumn period','战国':'Warring States period','商':'Shang dynasty','西周':'Western Zhou dynasty','汉':'Han dynasty','汉晋':'Han and Jin dynasties','北朝':'Northern Dynasties','北齐':'Northern Qi dynasty','北魏':'Northern Wei dynasty','隋唐':'Sui and Tang dynasties','唐宋':'Tang and Song dynasties','唐':'Tang dynasty','北宋':'Northern Song dynasty','元':'Yuan dynasty','元明':'Yuan and Ming dynasties','明':'Ming dynasty','清':'Qing dynasty','明清':'Ming and Qing dynasties','民国':'Republican period'}
types={'1':('古遗址','archaeological sites'),'2':('古墓葬','historic tombs'),'3':('古建筑','historic architecture'),'4':('石窟寺及石刻','cave temples and stone carvings'),'5':('近现代重要史迹及代表性建筑','modern historic sites and architecture'),'6':('其他','other protected sites')}
notes=[];audit=[]
for _,number,name,era,address in parse(raw):
    matches=[]
    for p in places[name]:
        province,city,district=p['province_zh'],p.get('city_zh') or '',p.get('district_zh')
        if district and address in (province+district,province+city+district) and p.get('scope')!='trail':
            matches.append(p)
    log=dict(record=number,name=name,address=address)
    if len(matches)!=1:
        audit.append(dict(**log,status='no-unique-administrative-match',candidates=[p['slug'] for p in matches]))
        continue
    p=matches[0]
    category,category_en=types[number.split('-')[2]]
    if re.fullmatch(r'\d{4}(?:～\d{4})?年',era):
        period=era[:-1].replace('～','–')
    elif all(part in periods for part in era.split('至')):
        period=' through the '.join(periods[part] for part in era.split('至'))
        period='the '+period
    else:
        period=None
    zh=f'{name}位于{address}。国务院2019年公布的文物名录将它列入“{category}”，年代记为{era}。'
    en=f'The 2019 national heritage register includes this place in its {category_en} category and dates it to {period}.' if period else None
    for lang,note in [('zh',zh),('en',en)]:
        if note:
            notes.append(dict(slug=p['slug'],name=name,lang=lang,text=note,kind='national-heritage',url=url,sourceLanguage='zh',record=number))
    audit.append(dict(**log,slug=p['slug'],status='matched'))
atomic(ROOT/'.cache/additional/national-heritage-intros.json',notes)
atomic(ROOT/'.cache/additional/national-heritage-intro-audit.json',audit)
print('National heritage names with matching province, district and unique place:',sum(r['status']=='matched' for r in audit))
