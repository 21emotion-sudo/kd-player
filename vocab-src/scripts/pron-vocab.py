#!/usr/bin/env python3
"""발음기호(IPA)와 강세 위치 만들기 → data/pron.json (한 번 정하면 고정, 새 표현만 추가)

  ipa : 미국식 IPA (ˈ 주강세, ˌ 부강세)            예: ˈʃɑp ˌdrɔɪɪŋ səbˈmɪtəl
  syl : 원래 철자 그대로 + 음절 사이 '·' + 강세 음절 앞 'ˈ'   예: ˈshop ˈdraw·ing sub·ˈmit·tal

Gemini 가 만들고, 이 스크립트가 확인함:
  - syl 에서 · ˈ 를 빼면 원래 표현과 글자 하나까지 같아야 함
  - 낱말 하나짜리는 CMU 발음사전(미국식)의 주강세 음절과 맞는지 비교 → 안 맞으면 사전 정보를 주고 한 번 더 물음
    (그래도 다르면 그대로 두고 목록에 남김: 사전과 실제 회의 발음이 다른 경우도 있음)

쓰는 법:  pip install cmudict
          GEMINI_API_KEY=... python3 scripts/pron-vocab.py     (vocab.json 을 먼저 만든 뒤)
          node scripts/build-vocab.mjs ../reply-coach-ipad       (pron 을 vocab.json 에 반영)
"""
import json, os, re, sys, time, urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import cmudict

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'data/pron.json'
MODEL = os.environ.get('GEMINI_MODEL', 'gemini-3.5-flash')
BATCH = 60
CMU = cmudict.dict()

RULES = """For each English expression (used in architecture / construction / project meetings) give:
"ipa": General American IPA of the whole expression, no slashes, words separated by spaces, primary stress ˈ and
       secondary stress ˌ placed before the stressed syllable. Abbreviations: spell out letters (RFI → ˌɑɹ ɛf ˈaɪ)
       unless normally said as a word (BIM → bɪm, HVAC → ˈeɪtʃ væk).
"syl": the expression EXACTLY as given (same letters, same case, same spaces, hyphens and punctuation) with
       "·" inserted between syllables inside each word, and "ˈ" inserted immediately before the main stressed
       syllable of each stressed word (at most one ˈ per word; none on unstressed function words such as
       a, an, the, of, to, in, on, for, by, and, or, as, at). For spelled-out abbreviations each letter is a
       syllable (R·F·ˈI). Removing every · and ˈ from "syl" must give back the expression unchanged.
Return ONLY a JSON array of objects {"en": <expression as given>, "ipa": ..., "syl": ...}, one per expression."""

VOWEL = re.compile(r'\d')


def call(prompt):
    body = {
        'contents': [{'role': 'user', 'parts': [{'text': prompt}]}],
        'generationConfig': {'temperature': 0, 'responseMimeType': 'application/json'},
    }
    req = urllib.request.Request(
        f'https://generativelanguage.googleapis.com/v1beta/models/{MODEL}:generateContent',
        data=json.dumps(body).encode(),
        headers={'Content-Type': 'application/json', 'x-goog-api-key': os.environ.get('GEMINI_API_KEY', 'x')},
    )
    for attempt in range(4):
        try:
            with urllib.request.urlopen(req, timeout=240) as r:
                d = json.load(r)
            text = ''.join(p.get('text', '') for p in d['candidates'][0]['content']['parts'] if not p.get('thought'))
            return json.loads(text)
        except Exception as e:  # noqa: BLE001
            print(f'  다시 시도 {attempt + 1}: {e}', file=sys.stderr)
            time.sleep(5 * (attempt + 1))
    return []


def strip(s):
    return s.replace('·', '').replace('ˈ', '')


def cmu_stress(word):
    """CMU 사전의 주강세 음절 번호들 (0부터). 없으면 None"""
    prons = CMU.get(word.lower())
    if not prons:
        return None
    out = set()
    for p in prons:
        vs = [ph for ph in p if VOWEL.search(ph)]
        for i, ph in enumerate(vs):
            if ph.endswith('1'):
                out.add((i, len(vs)))
    return out


def syl_stress(syl):
    """syl 의 (강세 음절 번호, 음절 수). 강세 없으면 None"""
    parts = syl.split('·')
    for i, p in enumerate(parts):
        if 'ˈ' in p:
            return (i, len(parts))
    return None


def check(en, r):
    """문제 없으면 None, 있으면 이유"""
    if not isinstance(r, dict) or not r.get('ipa') or not r.get('syl'):
        return '빈 값'
    if strip(r['syl']) != en:
        return f'철자 다름: {r["syl"]}'
    if re.fullmatch(r"[a-z]+", en):  # 낱말 하나(소문자)는 CMU 사전과 강세 비교
        c = cmu_stress(en)
        s = syl_stress(r['syl'])
        if c and s and s[1] in {n for _, n in c} and (s[0], s[1]) not in c:
            want = sorted(i + 1 for i, n in c if n == s[1])
            return f'강세: CMU 는 {want}번째 음절'
    return None


def ask(terms, hints=None):
    lines = [f'{t}    (note: {hints[t]})' if hints and t in hints else t for t in terms]
    got = call(RULES + '\n\nExpressions:\n' + '\n'.join(lines))
    out = {}
    for r in got if isinstance(got, list) else []:
        if isinstance(r, dict) and r.get('en') in terms:
            out[r['en']] = {'ipa': str(r.get('ipa', '')).strip().strip('/'), 'syl': str(r.get('syl', '')).strip()}
    return out


FIX = """Each line is: expression <TAB> IPA. In the IPA some single English words were split by spaces into
syllables. Rewrite the IPA so that each English word is ONE space-separated chunk (hyphenated or spelled-out
abbreviations may stay split). Do not change, add or remove any symbol or stress mark - only remove spaces.
Return ONLY a JSON object mapping each expression exactly as given to the corrected IPA."""


def too_split(en, ipa):
    """낱말 안에 빈칸이 들어간 IPA (예: ˈkɔɹ bəl). 약어·& 가 있으면 글자별로 읽어 늘 수 있어 봐 줌"""
    if re.search(r'\b[A-Z0-9]{2,}\b|[A-Z]\.|&', en):
        return False
    return len(ipa.split()) > len(re.split(r'[\s\-/]+', en))


def fix_spaces(store, terms):
    bad = [t for t in terms if t in store and store[t].get('ipa') and too_split(t, store[t]['ipa'])]
    print(f'낱말 안 빈칸 고치기: {len(bad)}개')
    def one(part):
        got = call(FIX + '\n\n' + '\n'.join(f"{t}\t{store[t]['ipa']}" for t in part))
        return got if isinstance(got, dict) else {}
    fixed = 0
    with ThreadPoolExecutor(4) as ex:
        for got in ex.map(one, [bad[i : i + 80] for i in range(0, len(bad), 80)]):
            for t, ipa in got.items():
                if t in store and isinstance(ipa, str):
                    ipa = ipa.strip().strip('/')
                    # 기호는 그대로, 빈칸만 줄었을 때만 받아들임
                    if ipa.replace(' ', '') == store[t]['ipa'].replace(' ', '') and len(ipa.split()) < len(store[t]['ipa'].split()):
                        store[t]['ipa'] = ipa
                        fixed += 1
    print(f'  고침 {fixed}개 · 남은 것 {sum(1 for t in bad if too_split(t, store[t]["ipa"]))}개')


def main():
    items = json.loads((ROOT / 'vocab.json').read_text())['items']
    old = json.loads(OUT.read_text()) if OUT.exists() and '--reset' not in sys.argv else {'items': {}}
    if '--fix-spaces' in sys.argv:  # 이미 만든 것도 다시 확인
        fix_spaces(old['items'], list(old['items']))
        OUT.write_text(json.dumps(old, ensure_ascii=False, indent=0) + '\n')
        return
    todo = [it['en'] for it in items if it['en'] not in old['items']]
    print(f'발음 만들 표현 {len(todo)}개 ({MODEL})')
    batches = [todo[i : i + BATCH] for i in range(0, len(todo), BATCH)]
    res = {}
    done = 0
    with ThreadPoolExecutor(4) as ex:
        for got in ex.map(ask, batches):
            res.update(got)
            done += 1
            print(f'  {done}/{len(batches)} 묶음', flush=True)

    # 확인 → 문제 있는 것은 이유를 붙여 한 번 더
    bad = {t: check(t, res.get(t)) for t in todo}
    bad = {t: why for t, why in bad.items() if why}
    print(f'1차 확인: 문제 {len(bad)}개 → 다시 물음')
    hints = {t: ('main stress per CMU dictionary: ' + why.split('CMU 는 ')[1] + ' syllable') if 'CMU' in why else 'keep the exact spelling' for t, why in bad.items()}
    retry = list(bad)
    with ThreadPoolExecutor(4) as ex:
        for got in ex.map(lambda b: ask(b, hints), [retry[i : i + 30] for i in range(0, len(retry), 30)]):
            for t, r in got.items():
                if not check(t, r) or (check(t, res.get(t)) or '').startswith(('빈', '철자')):
                    res[t] = r
    left = {t: check(t, res.get(t)) for t in todo}
    left = {t: why for t, why in left.items() if why}
    # 철자가 틀린 syl 은 버림 (강세 표시 없이 원래 글자로 보임), 강세만 다른 것은 남김
    for t, why in left.items():
        if why.startswith(('빈', '철자')) and t in res:
            res[t] = {'ipa': res[t].get('ipa', ''), 'syl': ''}
    old['items'].update({t: res[t] for t in todo if t in res})
    fix_spaces(old['items'], todo)
    old['model'] = MODEL
    old['note'] = 'ipa = 미국식 IPA, syl = 철자 + 음절(·) + 주강세(ˈ). 자동 생성(Gemini) + CMU 사전 강세 확인'
    old['unresolved'] = {**{k: v for k, v in old.get('unresolved', {}).items() if k not in todo}, **left}
    OUT.write_text(json.dumps(old, ensure_ascii=False, indent=0) + '\n')
    print(f'pron.json: {len(old["items"])}개 · 아직 확인 안 된 것 {len(left)}개')
    for t, why in list(left.items())[:15]:
        print(f'  {t}: {why}')


if __name__ == '__main__':
    main()
