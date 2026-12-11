#!/usr/bin/env python3
"""예문 → data/examples.json (표현마다 짧은 영어 예문 + 한국어 번역, 한 번 만들어 고정·새 표현만 추가)

외우기는 낱말만 보는 것보다 쓰이는 문장과 함께 볼 때 훨씬 오래 남음 (특히 동사·구동사)
  - 단어장에 적힌 한국어 뜻(첫 뜻)으로 쓰인 예문, 12단어 안팎
  - 건축·회의 용어는 현장·설계·회의 장면, 일상 영어는 일상·직장 장면
  - 표현 자체가 문장이면 짧은 대화 (A: … / B: …)
쓰는 법:  GEMINI_API_KEY=... python3 scripts/example-vocab.py   (vocab.json 을 먼저 만든 뒤)
"""
import json, os, re, sys, time, urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'data/examples.json'
MODEL = os.environ.get('GEMINI_MODEL', 'gemini-3.5-flash')
BATCH = 50

RULES = """For each line "expression = Korean meaning [context]" write ONE short, natural example sentence (max ~12 words)
that uses the expression in exactly that meaning, and a natural Korean translation.
Context "work": architecture / construction site / design coordination / project meeting scenes.
Context "daily": everyday life or ordinary office conversation.
If the expression is itself a full sentence or reply, write a 2-turn mini dialogue: "A: ... / B: <expression>".
Use the expression as written (verbs may be inflected: figure out -> figured it out). Plain, useful, no names except
"we/you/they", no quotes. Korean: natural spoken Korean, not literal.
Return ONLY a JSON object mapping each expression exactly as given to {"ex": "...", "ko": "..."}."""


def call(lines):
    body = {'contents': [{'role': 'user', 'parts': [{'text': RULES + '\n\n' + '\n'.join(lines)}]}],
            'generationConfig': {'temperature': 0.3, 'responseMimeType': 'application/json'}}
    req = urllib.request.Request(
        f'https://generativelanguage.googleapis.com/v1beta/models/{MODEL}:generateContent',
        data=json.dumps(body).encode(),
        headers={'Content-Type': 'application/json', 'x-goog-api-key': os.environ.get('GEMINI_API_KEY', 'x')})
    for attempt in range(4):
        try:
            with urllib.request.urlopen(req, timeout=240) as r:
                d = json.load(r)
            text = ''.join(p.get('text', '') for p in d['candidates'][0]['content']['parts'] if not p.get('thought'))
            out = json.loads(text)
            return out if isinstance(out, dict) else {}
        except Exception as e:  # noqa: BLE001
            print(f'  다시 시도 {attempt + 1}: {e}', file=sys.stderr)
            time.sleep(5 * (attempt + 1))
    return {}


def ok(en, r):
    if not isinstance(r, dict):
        return False
    ex, ko = str(r.get('ex', '')).strip(), str(r.get('ko', '')).strip()
    if not ex or not ko or not re.search(r'[가-힣]', ko) or len(ex) > 160:
        return False
    # 표현의 첫 낱말(4글자까지 어간)이 예문에 들어 있어야 함 (go → went 같은 불규칙은 봐 줌)
    w = re.findall(r"[A-Za-z]+", en)
    if not w:
        return True
    stem = w[0].lower()[:4] if len(w[0]) > 3 else w[0].lower()
    irregular = {'go': 'went|gone', 'get': 'got', 'take': 'took', 'make': 'made', 'come': 'came', 'run': 'ran',
                 'bring': 'brought', 'think': 'thought', 'keep': 'kept', 'hold': 'held', 'give': 'gave', 'put': 'put',
                 'set': 'set', 'break': 'broke', 'fall': 'fell', 'find': 'found', 'leave': 'left', 'send': 'sent',
                 'catch': 'caught', 'buy': 'bought', 'sell': 'sold', 'tell': 'told', 'say': 'said', 'pay': 'paid',
                 'stand': 'stood', 'win': 'won', 'lose': 'lost', 'write': 'wrote|written', 'drive': 'drove',
                 'sit': 'sat', 'feel': 'felt', 'meet': 'met', 'lead': 'led', 'build': 'built', 'spend': 'spent',
                 'see': 'saw|seen', 'do': 'did|done', 'be': 'is|are|was|were', 'have': 'has|had', 'shut': 'shut',
                 'blow': 'blew', 'draw': 'drew', 'eat': 'ate', 'speak': 'spoke', 'wake': 'woke', 'throw': 'threw'}
    alt = irregular.get(w[0].lower())
    return bool(re.search(stem + ('|' + alt if alt else ''), ex.lower()))


def main():
    items = json.loads((ROOT / 'vocab.json').read_text())['items']
    old = json.loads(OUT.read_text()) if OUT.exists() and '--reset' not in sys.argv else {'items': {}}
    todo = [it for it in items if it['en'] not in old['items']]
    print(f'예문 만들 표현 {len(todo)}개 ({MODEL})', flush=True)
    res = {}
    for rnd in range(3):
        left = [it for it in todo if not ok(it['en'], res.get(it['en']))]
        if not left:
            break
        with ThreadPoolExecutor(4) as ex:
            batches = [left[i : i + BATCH] for i in range(0, len(left), BATCH)]
            for got in ex.map(lambda b: call([f"{it['en']} = {it['ko']} [{'daily' if it['g'] == 'daily' else 'work'}]" for it in b]), batches):
                for k, v in got.items():
                    k = k.split(' = ')[0].strip()
                    if ok(k, v):
                        res[k] = {'ex': v['ex'].strip(), 'ko': v['ko'].strip()}
        print(f'  {rnd + 1}차: {sum(1 for it in todo if it["en"] in res)}/{len(todo)}', flush=True)
    old['items'].update({it['en']: res[it['en']] for it in todo if it['en'] in res})
    old['model'] = MODEL
    old['note'] = '예문(ex) + 한국어 번역(ko). Gemini 로 만듦 — 단어장 뜻(첫 뜻) 기준'
    OUT.write_text(json.dumps(old, ensure_ascii=False, indent=0) + '\n')
    print(f'examples.json: {len(old["items"])}개 · 못 만든 것 {sum(1 for it in todo if it["en"] not in res)}개')


main()
