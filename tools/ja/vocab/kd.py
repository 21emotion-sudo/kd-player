#!/usr/bin/env python3
"""드라마 Day마다 표현 10개 → out/kd.json  (영어 단어장의 '다이어리 표현 10개'와 같은 자리)

- 8개: 그 Day의 '오늘의 표현 3 · 오늘의 단어 5' (ja/data/words.json, 예문 = 드라마 속 대사)
- 2개: 그 Day 대사에서 Gemini 가 더 고름 (예문 = 그 대사 그대로)
쓰는 법: python3 kd.py DATA [N…]   (DATA = 저장소 ja/data, N 없으면 모든 Day. 이미 out/kd/NN.json 이 있으면 건너뜀)
"""
import json, sys, urllib.request, os
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from hangul import conv

D = Path(__file__).resolve().parent / 'out'; (D / 'kd').mkdir(parents=True, exist_ok=True)
DATA = Path(sys.argv[1])
MODEL = os.environ.get('GM', 'gemini-3.8-flash')
RULE = """From this Japanese drama episode (lines of dialogue with readings and Korean), pick exactly 2 MORE useful expressions for Korean learners
that are NOT in the "already" list: short natural chunks people really say (2-12 characters, e.g. 〜てもいいですか, お願いします), taken verbatim from one dialogue line.
Return a JSON array of 2 objects: {"i": line index, "en": the expression exactly as in the line, "kana": its hiragana reading (no spaces), "ko": short Korean meaning}."""

def gem(payload):
    body = {'systemInstruction': {'parts': [{'text': RULE}]}, 'contents': [{'role': 'user', 'parts': [{'text': json.dumps(payload, ensure_ascii=False)}]}],
            'generationConfig': {'temperature': 0.2, 'responseMimeType': 'application/json'}}
    req = urllib.request.Request(f'https://generativelanguage.googleapis.com/v1beta/models/{MODEL}:generateContent', data=json.dumps(body).encode(),
                                 headers={'Content-Type': 'application/json', 'x-goog-api-key': 'dummy'})
    with urllib.request.urlopen(req, timeout=180) as r: d = json.load(r)
    return json.loads(''.join(p.get('text', '') for p in d['candidates'][0]['content']['parts']))

def day(n):
    f = D / 'kd' / f'{n:02d}.json'
    if f.exists(): return json.load(open(f, encoding='utf-8'))
    ep = json.load(open(DATA / f'ep{n:02d}.json', encoding='utf-8'))
    W = [w for w in json.load(open(DATA / 'words.json', encoding='utf-8'))['words'] if w['n'] == n]
    its = [dict(en=w['ja'], ko=w['ko'], kana=w['kana'].replace(' ', ''), kr=w['kr'], ex=w['ex']['ja'], exKana=w['ex']['kana'], exKo=w['ex']['ko'], exB=w['ja']) for w in W]
    L = [dict(i=i, s=l['s'], ja=l['ja'], kana=l['kana'], ko=l['ko']) for i, l in enumerate(ep['lines']) if l['s'] not in ('T', 'N', 'D', 'E', 'W')]
    have = {x['en'] for x in its}
    for a in range(4):
        try:
            add = [x for x in gem(dict(already=sorted(have), lines=L)) if x.get('en') and x['en'] not in have and 0 <= int(x['i']) < len(ep['lines']) and x['en'] in ep['lines'][int(x['i'])]['ja']]
            if len(add) >= 2: break
        except Exception as e: print(n, 'retry', e, flush=True)
    for x in add[:2]:
        l = ep['lines'][int(x['i'])]
        its.append(dict(en=x['en'], ko=x['ko'], kana=x['kana'], kr=conv(x['kana']), ex=l['ja'], exKana=l['kana'], exKo=l['ko'], exB=x['en']))
    out = dict(day=n, date='', title=ep['ja'], title_ko=ep['ko'], items=its)
    json.dump(out, open(f, 'w', encoding='utf-8'), ensure_ascii=False)
    return out

if __name__ == '__main__':
    I = json.load(open(DATA / 'index.json', encoding='utf-8'))
    ns = [int(x) for x in sys.argv[2:]] or [e['n'] for e in I['eps']]
    for n in ns:
        d = day(n); print(n, len(d['items']), [x['en'] for x in d['items']][-2:], flush=True)
