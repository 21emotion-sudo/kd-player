#!/usr/bin/env python3
"""품사 → data/pos.json (한 번 정하면 고정, 새 표현만 추가)

  v = 동사 (구동사·동사구 포함: sign off on, figure out, submit)
  n = 명사 (명사구·물건/문서 약어 포함: shop drawing, RFI)
  a = 형용사·부사 (on hold 처럼 상태를 말하는 것은 표현)
  x = 표현 (전치사구·접속 표현·문장·관용구: as per, in principle, Could you say that again?)

한 낱말이 여러 품사일 때(purchase 구매/구매하다)는 단어장에 적힌 한국어 뜻(첫 뜻)에 맞춰 고름 — Gemini
쓰는 법:  GEMINI_API_KEY=... python3 scripts/pos-vocab.py   (vocab.json 을 먼저 만든 뒤)
"""
import json, os, sys, time, urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'data/pos.json'
MODEL = os.environ.get('GEMINI_MODEL', 'gemini-3.5-flash')
BATCH = 120

RULES = """Classify each English expression by part of speech, using the Korean meaning given after "=" to decide
(if a word can be several parts of speech, follow the FIRST Korean sense):
"v" = verb or verb phrase, including phrasal verbs (sign off on, figure out, submit, follow up on) - Korean like ~하다/~다
"n" = noun or noun phrase, including abbreviations naming a thing, document or role (shop drawing, RFI, contractor)
"a" = adjective or adverb (fire-rated, mandatory, approximately)
"x" = other expression: prepositional phrase, conjunction-like phrase, sentence, greeting or idiom
      (as per, in principle, on hold, Could you say that again?, on the same page)
Return ONLY a JSON object mapping each expression exactly as given to one of "v","n","a","x"."""


def call(lines):
    body = {'contents': [{'role': 'user', 'parts': [{'text': RULES + '\n\n' + '\n'.join(lines)}]}],
            'generationConfig': {'temperature': 0, 'responseMimeType': 'application/json'}}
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


def main():
    items = json.loads((ROOT / 'vocab.json').read_text())['items']
    old = json.loads(OUT.read_text()) if OUT.exists() and '--reset' not in sys.argv else {'items': {}}
    todo = [it for it in items if it['en'] not in old['items']]
    print(f'품사 매길 표현 {len(todo)}개 ({MODEL})')
    res = {}

    def run(part):
        return call([f"{it['en']} = {it['ko']}" for it in part])

    for rnd in range(2):  # 빠진 것은 한 번 더
        left = [it for it in todo if res.get(it['en']) not in ('v', 'n', 'a', 'x')]
        if not left:
            break
        with ThreadPoolExecutor(4) as ex:
            for got in ex.map(run, [left[i : i + BATCH] for i in range(0, len(left), BATCH)]):
                for k, v in got.items():
                    k = k.split(' = ')[0].strip()
                    if v in ('v', 'n', 'a', 'x'):
                        res[k] = v
        print(f'  {rnd + 1}차: {sum(1 for it in todo if it["en"] in res)}/{len(todo)}')
    old['items'].update({it['en']: res[it['en']] for it in todo if it['en'] in res})
    old['model'] = MODEL
    old['note'] = 'v 동사(구동사 포함) · n 명사 · a 형용사·부사 · x 표현. 한국어 첫 뜻 기준, Gemini 로 매김'
    OUT.write_text(json.dumps(old, ensure_ascii=False, indent=0) + '\n')
    c = {p: sum(1 for v in old['items'].values() if v == p) for p in 'vnax'}
    print(f'pos.json: {len(old["items"])}개 {c} · 못 매긴 것 {sum(1 for it in todo if it["en"] not in res)}개')


main()
