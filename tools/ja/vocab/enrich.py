#!/usr/bin/env python3
"""out/pick.json → out/enrich.json : 한국어 뜻 · 품사 · 표기 정리 · 예문(일본어·히라가나·한국어) (Gemini, 40개씩)

키는 프록시가 넣음 (코드에는 dummy). 이미 한 묶음은 out/en/NNNN.json 에 있어 건너뜀 → 멈춰도 다시 돌리면 이어서.
쓰는 법: python3 enrich.py [동시 수=6]
"""
import json, os, re, sys, time, urllib.request, urllib.error
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

D = Path(__file__).resolve().parent / 'out'; (D / 'en').mkdir(parents=True, exist_ok=True)
MODEL = os.environ.get('GM', 'gemini-3.8-flash')
B = 40
RULE = """You write a Japanese vocabulary book for KOREAN adult learners (beginner to intermediate).
For EACH input word return one JSON object (same order, same "i"):
- "i": the input index
- "ja": the word in its most common modern written form (e.g. 御飯→ご飯, 終る→終わる, 在る→ある, 曲る→曲がる; keep katakana words in katakana; words usually written in kana stay in kana). Dictionary form for verbs/adjectives.
- "kana": reading of "ja" (hiragana; katakana for katakana words), no spaces
- "ko": short Korean dictionary-style meaning like a vocabulary book: the 1-3 most common senses separated by " · ", no explanations, no romanization. Verbs end in -다.
- "p": part of speech: "v" verb, "n" noun, "a" adjective/adverb, "x" expression/greeting/interjection/other
- "ex": ONE short natural Japanese example sentence (max ~22 characters) using the word as people really say it — daily life, travel in Japan, shopping, food, hobbies, anime fan events. Polite (です/ます) or casual, natural. Kanji as normally written.
- "exKana": the full reading of "ex" in hiragana (katakana words stay katakana), words separated by single spaces and particles (は が を に で へ と も の ね よ か) as separate tokens, keep punctuation 。、！？ attached to the previous token. Write the particle は/へ/を as は/へ/を (not わ/え/お).
- "exB": the exact substring of "ex" that is the target word (as it appears, possibly conjugated)
- "exKo": natural Korean translation of "ex"
- "drop": true ONLY if this entry is an archaic/rare variant spelling, a duplicate of a more common word, or a word adults would almost never use today; else false
STRICT: no real people, celebrities, brands, companies, products, real anime/manga titles, real place names other than common words like 日本/東京/駅. Never mention 韓国 or Korea. Use generic names like ハル, ミオ, ケンタ, 田中さん if a name is needed.
Return ONLY a JSON array."""

def call(words):
    body = {'systemInstruction': {'parts': [{'text': RULE}]},
            'contents': [{'role': 'user', 'parts': [{'text': json.dumps(words, ensure_ascii=False)}]}],
            'generationConfig': {'temperature': 0.3, 'responseMimeType': 'application/json'}}
    req = urllib.request.Request(f'https://generativelanguage.googleapis.com/v1beta/models/{MODEL}:generateContent',
                                 data=json.dumps(body).encode(), headers={'Content-Type': 'application/json', 'x-goog-api-key': 'dummy'})
    with urllib.request.urlopen(req, timeout=240) as r:
        d = json.load(r)
    t = ''.join(p.get('text', '') for p in d['candidates'][0]['content']['parts'])
    return json.loads(t)

def old_cache():
    # 순서를 바꿔 다시 고른 경우: 예전에 만든 것(표기 그대로)은 다시 부르지 않음 – out/pick_*.json + out/enrich_*.json 짝
    C = {}
    for pf in sorted(D.glob('pick_*.json')):
        ef = D / ('enrich_' + pf.name[5:])
        if not ef.exists(): continue
        P0 = json.load(open(pf, encoding='utf-8'))
        for x in json.load(open(ef, encoding='utf-8')):
            if x: C[P0[x['i']]['ja']] = x
    return C
CACHE = None
def job(k):
    global CACHE
    f = D / 'en' / f'{k:04d}.json'
    if f.exists(): return 'skip'
    if CACHE is None: CACHE = old_cache()
    P = json.load(open(D / 'pick.json', encoding='utf-8'))[k * B:(k + 1) * B]
    inp = [dict(i=k * B + j, ja=p['ja'], kana=p['kana'], en=p['en']) for j, p in enumerate(P)]
    if all(p['ja'] in CACHE for p in P):
        json.dump([dict(CACHE[p['ja']], i=x['i']) for p, x in zip(P, inp)], open(f, 'w', encoding='utf-8'), ensure_ascii=False)
        return 'cache'
    have = {x['i']: dict(CACHE[p['ja']], i=x['i']) for p, x in zip(P, inp) if p['ja'] in CACHE}
    need = [x for x in inp if x['i'] not in have]
    for a in range(5):
        try:
            out = call(need)
            got = {o['i']: o for o in out if isinstance(o, dict) and 'i' in o}
            if len(got) < len(need) * 0.9: raise ValueError(f'short {len(got)}/{len(need)}')
            got.update(have)
            json.dump([got.get(x['i']) for x in inp], open(f, 'w', encoding='utf-8'), ensure_ascii=False)
            return f'ok {len(got)}'
        except Exception as e:
            msg = e.read().decode()[:150] if isinstance(e, urllib.error.HTTPError) else str(e)[:150]
            print(k, 'retry', a, msg, flush=True); time.sleep(10 * (a + 1))
    return 'FAIL'

if __name__ == '__main__':
    n = len(json.load(open(D / 'pick.json', encoding='utf-8')))
    ks = list(range((n + B - 1) // B))
    with ThreadPoolExecutor(int(sys.argv[1]) if len(sys.argv) > 1 else 6) as ex:
        for k, r in zip(ks, ex.map(job, ks)): print(k, r, flush=True)
    R = []
    for k in ks:
        f = D / 'en' / f'{k:04d}.json'
        if f.exists(): R += json.load(open(f, encoding='utf-8'))
    json.dump(R, open(D / 'enrich.json', 'w', encoding='utf-8'), ensure_ascii=False)
    print('enrich', len(R), 'none', sum(1 for x in R if not x))
