"""Extract factual names and grades. Keep the month precision printed in the table."""
import re
import sys
from rating_table import Rows
from data_provenance import ROOT, atomic, download

url = 'https://wlt.xizang.gov.cn/zwgk_69/gkml/ggfw/202510/t20251023_505529.html'
def parse(data):
    html = data.decode('utf-8-sig')
    date = re.search(r'截至\s*(\d{4})\s*年\s*(\d{1,2})\s*月', re.sub(r'<[^>]+>', '', html))
    if not date:
        raise ValueError('Table cutoff missing')
    snapshot = f'{date[1]}-{int(date[2]):02d}'
    parser = Rows()
    parser.feed(html)
    records = []
    for row in parser.rows:
        if not row or not row[0].isdigit():
            continue
        number, name, city, source_grade = row[:4]
        grade = '1A' if source_grade == 'A' else source_grade
        if int(number) != len(records)+1 or not name or not re.fullmatch('[1-5]A',grade) or not city.endswith(('市','地区')):
            raise ValueError(('Unexpected official row',row))
        records.append(dict(name_zh=name,province_zh='西藏自治区',city_zh=city,district_zh='',grade=grade,source_grade=source_grade,snapshot=snapshot,source_url=url))
    if len(records)<150:
        raise ValueError('Incomplete table')
    return records
cache = ROOT / '.cache/additional'
raw = download(cache / 'tibet-a-list.html',url,headers={'User-Agent':'Mozilla/5.0'},source_id='official-a-tibet',source_version='Reference month printed in the table',refresh='--refresh' in sys.argv,validate=parse)
rows = parse(raw)
atomic(cache / 'tibet-a-list.json', rows)
print(len(rows), 'designations as of', rows[0]['snapshot'])
