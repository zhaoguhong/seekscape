"""Select complete, attributable introductory sentences from a MediaWiki extract."""
import re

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
