#!/usr/bin/env python3
"""새 드라마 Day N 의 표현 10개를 일본어 단어장(ja/voc/data/vocab.json)에 넣고 소리도 만듦 – 매일 제작 5번 뒤에

쓰는 법 (저장소 맨 위에서): python3 tools/ja/vocab/add_day.py N
  ja/data 의 epNN.json · words.json 이 먼저 있어야 함 (assemble_ja.py · gen_words.py 다음)
"""
import hashlib, json, sys, datetime
from pathlib import Path
HERE = Path(__file__).resolve().parent; REPO = HERE.parent.parent.parent
sys.argv = [sys.argv[0], str(REPO / 'ja/data')] + sys.argv[1:]
import kd, audio
V = REPO / 'ja/voc/data/vocab.json'
aid = lambda en, kana: hashlib.sha1((en + '|' + kana).encode()).hexdigest()[:10]
d = json.load(open(V, encoding='utf-8'))
for n in [int(x) for x in sys.argv[2:]]:
    day = kd.day(n)
    for it in day['items']: it['au'] = aid(it['en'], it['kana'])
    d['kd']['days'] = sorted([x for x in d['kd']['days'] if x['day'] != n] + [day], key=lambda x: x['day'])
    out = REPO / 'ja/voc/audio'
    audio.batch(([dict(id=it['au'], t=it['kana'].replace('〜', '').replace('～', '')) for it in day['items']], out))
    print('Day', n, [it['en'] for it in day['items']])
d['counts']['kd'] = sum(len(x['items']) for x in d['kd']['days'])
d['v'] = 'ja-' + datetime.date.today().isoformat() + f"-{len(d['items'])}-{len(d['kd']['days'])}"
json.dump(d, open(V, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
print('vocab.json', d['v'])
