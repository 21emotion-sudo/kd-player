#!/usr/bin/env python3
"""일본어 단어장 5,000개 고르기 → out/pick.json

자료: JLPT 단어 목록 (open-anki-jlpt-decks, MIT · 원자료 tanos.co.uk, Jonathan Waller, CC BY) – csv 는 SRC 폴더에 받아 둠
  curl -O https://raw.githubusercontent.com/jamsinclair/open-anki-jlpt-decks/main/src/n5.csv  (n4 n3 n2 도)
순서: 쉬운 단계부터 (N5 → N4 → N3 → N2), 같은 단계 안에서는 실제 쓰이는 빈도(wordfreq) 높은 순. 앞에서 5,000개.
(빈도는 wordfreq 목록에서 표기 그대로 찾음 – MeCab 없이). '～' 붙은 접사, 같은 표기 중복은 뺌.
쓰는 법: pip install wordfreq && python3 pick.py SRC
"""
import csv, json, sys
from pathlib import Path
import math
from wordfreq import get_frequency_dict
FD = get_frequency_dict('ja')
def zipf(w):
    v = FD.get(w, 0)
    return math.log10(v) + 9 if v else 0.0

SRC = Path(sys.argv[1] if len(sys.argv) > 1 else '.')
OUT = Path(__file__).resolve().parent / 'out'; OUT.mkdir(exist_ok=True)
N = 5600   # 뒤에서 표기를 고치고 겹친 것을 빼면 줄어듦 → build 가 앞에서 5,000개
import re
PAR = re.compile(r'\s*[(（][^)）]*[)）]')
seen, rows = set(), []
for lv in (5, 4, 3, 2, 1):
    L = []
    for r in csv.DictReader(open(SRC / f'n{lv}.csv', encoding='utf-8')):
        ja = PAR.sub('', r['expression'].split(';')[0].split('、')[0]).strip()
        kana = PAR.sub('', r['reading'].split(';')[0].split('、')[0]).strip()
        if not ja or '～' in ja or '〜' in ja or '～' in kana or ja in seen: continue
        seen.add(ja)
        f = zipf(ja) or (zipf(kana) - 1.5 if len(kana) >= 3 else 0.0)
        L.append(dict(ja=ja, kana=kana, en=r['meaning'], lv=lv, f=round(f, 2)))
    L.sort(key=lambda x: -x['f'])
    rows += L
rows = rows[:N]
for i, r in enumerate(rows): r['r'] = i + 1
json.dump(rows, open(OUT / 'pick.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=0)
from collections import Counter
print(len(rows), Counter(r['lv'] for r in rows))
print([r['ja'] for r in rows[:40]])
