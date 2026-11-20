"""Read names, grades and district evidence from the municipal scenic directory."""
import re
import sys
from data_provenance import ROOT, atomic, download
from rating_table import Rows

URL = 'https://wglj.sjz.gov.cn/columns/78ae016a-9b7c-4e84-9855-358e950c4b6b/201909/29/e180a7a4-1769-4748-b305-ad6cea23d762.html'
CACHE = ROOT / '.cache/additional'

def parse(data):
    html = data.decode('utf-8-sig')
    text = re.sub(r'<[^>]+>', '', html)
    date = re.search(r'发布时间[：:]\s*(\d{4}-\d\d-\d\d)', text)
    if not date or '石家庄市文化广电和旅游局' not in text:
        raise ValueError('Missing publisher or list publication date')
    table = Rows()
    table.feed(html)
    rows = []
    for cols in table.rows:
        if len(cols) < 5 or not cols[0].isdigit():
            continue
        number, name, grade, address = cols[:4]
        if int(number) != len(rows) + 1 or not name or not re.fullmatch('[1-5]A',grade):
            raise ValueError('Invalid row '+number)
        district = re.match(r'(?:石家庄市)?(平山县|正定县|灵寿县|赞皇县|井陉县|赵县|行唐县|新乐市|晋州市|鹿泉区|藁城区|长安区|井陉矿区)',address)
        row = dict(province_zh='河北省',city_zh='石家庄市',district_zh=district[1] if district else '',
                   name_zh=name,grade=grade,source_url=URL,snapshot=date[1],source_date_kind='list-publication',
                   source_scope='city',source_id='official-a-shijiazhuang')
        if len(cols)>5 and cols[5].strip():
            row['source_note']=cols[5].strip()
        rows.append(row)
    if len(rows)<40 or len({r['name_zh'] for r in rows})!=len(rows):
        raise ValueError('Incomplete municipal list')
    return rows

raw = download(CACHE/'shijiazhuang-a-list.html',URL,source_id='official-a-shijiazhuang',
               source_version='Municipal list publication date in page',refresh='--refresh' in sys.argv,
               validate=parse,headers={'User-Agent':'Mozilla/5.0'})
rows=parse(raw)
atomic(CACHE/'shijiazhuang-a-list.json',rows)
print(len(rows),'municipal designations, published',rows[0]['snapshot'])
