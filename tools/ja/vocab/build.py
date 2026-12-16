#!/usr/bin/env python3
"""out/enrich.json + out/kd/NN.json → out/vocab.json (일본어 단어장 자료) + out/tts.json (만들 소리 목록)

- 단어: 표기를 고친 뒤 겹친 것·drop 뺀 앞 5,000개, r = 1..5000 (쉬운 단계부터 자주 쓰는 순)
- 드라마 표현: Day마다 10개 (kd.py)
- au = sha1(단어|읽기) 앞 10글자 → ja/voc/audio/<au>.mp3
쓰는 법: python3 build.py  → cp out/vocab.json ../../../ja/voc/data/  ·  python3 audio.py out/tts.json ../../../ja/voc/audio
"""
import glob, hashlib, json, sys, datetime
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from hangul import conv
D = Path(__file__).resolve().parent / 'out'
aid = lambda en, kana: hashlib.sha1((en + '|' + kana).encode()).hexdigest()[:10]
P = json.load(open(D / 'pick.json', encoding='utf-8')); E = json.load(open(D / 'enrich.json', encoding='utf-8'))
items, seen = [], set()
for x in E:
    if not x or x.get('drop') or not x.get('ja') or not x.get('ko') or x['ja'] in seen: continue
    seen.add(x['ja']); kana = x.get('kana') or P[x['i']]['kana']
    items.append(dict(r=len(items) + 1, en=x['ja'], ko=x['ko'], g='daily', p=x.get('p') if x.get('p') in ('v', 'n', 'a', 'x') else 'x', alt=[kana], kana=kana, kr=conv(kana),
                      au=aid(x['ja'], kana), ex=x.get('ex', ''), exKana=x.get('exKana', ''), exKo=x.get('exKo', ''), exB=x['exB'] if x.get('exB') and x['exB'] in x.get('ex', '') else '', lv=P[x['i']]['lv']))
    if len(items) == 5000: break
days = []
for f in sorted(glob.glob(str(D / 'kd' / '*.json'))):
    d = json.load(open(f, encoding='utf-8'))
    for it in d['items']: it['au'] = aid(it['en'], it['kana'])
    days.append(d)
v = 'ja-' + datetime.date.today().isoformat() + f'-{len(items)}-{len(days)}'
out = dict(v=v, items=items, kd=dict(days=days), counts=dict(total=len(items), daily=len(items), base=0, aec=0, work=0, kd=sum(len(d['items']) for d in days)),
           source=dict(jlpt='JLPT 단어 (open-anki-jlpt-decks, MIT · 원자료 tanos.co.uk, CC BY) · 뜻·예문은 자동 생성'))
json.dump(out, open(D / 'vocab.json', 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
T, ids = [], set()
for it in items + [x for d in days for x in d['items']]:
    if it['au'] in ids: continue
    ids.add(it['au']); T.append(dict(id=it['au'], t=it['kana'].replace('〜', '').replace('～', '')))
json.dump(T, open(D / 'tts.json', 'w', encoding='utf-8'), ensure_ascii=False)
from collections import Counter
print(v, len(items), Counter(i['lv'] for i in items), 'kd', len(days), 'tts', len(T), 'size', (D / 'vocab.json').stat().st_size // 1024, 'KB')
