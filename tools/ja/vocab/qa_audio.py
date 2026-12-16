#!/usr/bin/env python3
"""소리 검사: 무작위 N개를 받아쓰기(Gemini)로 되들어 읽을 글(히라가나)과 비교
쓰는 법: python3 qa_audio.py LIST.json DIR [N=30]"""
import base64, json, random, sys, unicodedata, urllib.request
from concurrent.futures import ThreadPoolExecutor
L = json.load(open(sys.argv[1], encoding='utf-8')); D = sys.argv[2]; N = int(sys.argv[3]) if len(sys.argv) > 3 else 30
import pykakasi; K = pykakasi.kakasi()
def h(s): return ''.join(x['hira'] for x in K.convert(s)).replace(' ', '').replace('。', '').replace('、', '').replace('ー', '').replace('？', '').replace('?', '').replace('！', '').replace('〜', '').replace('～', '')
def ask(x):
    b = base64.b64encode(open(f"{D}/{x['id']}.mp3", 'rb').read()).decode()
    body = {'contents': [{'role': 'user', 'parts': [{'text': 'Transcribe this short Japanese audio. Reply with the words in hiragana/katakana only, nothing else.'}, {'inlineData': {'mimeType': 'audio/mpeg', 'data': b}}]}], 'generationConfig': {'temperature': 0}}
    req = urllib.request.Request('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent', data=json.dumps(body).encode(), headers={'Content-Type': 'application/json', 'x-goog-api-key': 'dummy'})
    with urllib.request.urlopen(req, timeout=120) as r: d = json.load(r)
    t = ''.join(p.get('text', '') for p in d['candidates'][0]['content']['parts']).strip()
    return x, t, h(t) == h(x['t'])
S = random.sample(L, min(N, len(L)))
bad = 0
with ThreadPoolExecutor(6) as ex:
    for x, t, ok in ex.map(ask, S):
        if not ok: bad += 1; print('DIFF', x['id'], x['t'], '→', t)
print(f'{len(S) - bad}/{len(S)} same')
