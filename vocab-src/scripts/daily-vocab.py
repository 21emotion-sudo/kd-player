#!/usr/bin/env python3
"""일상 영어 단어장 → data/daily.json (Reply Coach 자료와 별도, 한 번 만들어 고정)

  pv   : 구동사 — 짝말(up, out, off …)별로 일상·직장 대화에서 자주 쓰는 것 (Gemini)
  expr : 일상·직장 대화 표현 — 상황(되묻기, 동의, 부탁 …)별 (Gemini)
  word : 일상 단어 — 실제 영어 빈도(wordfreq) 1,000~6,000위에서 공부할 만한 것만 Gemini 가 고르고 뜻을 붙임
         (너무 쉬운 말·고유명사·변화형은 뺌)

이미 업무 단어장(vocab.json 의 회의 표현·건축·공사)에 있는 표현은 넣지 않음.
쓰는 법:  pip install wordfreq
          GEMINI_API_KEY=... python3 scripts/daily-vocab.py
          python3 scripts/rank-vocab.py && python3 scripts/pron-vocab.py && python3 scripts/pos-vocab.py
          node scripts/build-vocab.mjs ../reply-coach-ipad
"""
import json, os, re, sys, time, urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from wordfreq import top_n_list

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'data/daily.json'
MODEL = os.environ.get('GEMINI_MODEL', 'gemini-3.5-flash')

KO_RULE = (
    'Korean meaning ("ko"): short dictionary-style Korean like a vocabulary book, the 1-3 most common senses '
    'separated by " · ", no explanations, no romanization. For verbs end with -하다/-다 form.'
)

PARTICLES = ['up', 'out', 'off', 'on', 'down', 'over', 'back', 'in', 'away', 'through', 'around', 'about',
             'along', 'across', 'ahead', 'forward', 'apart', 'together', 'by', 'into / onto / with / for (three-word phrasal verbs)']
TOPICS = [
    'greetings, small talk and catching up', 'agreeing and disagreeing politely', 'giving and asking for opinions',
    'asking someone to repeat or clarify, checking understanding', 'making requests and asking for help',
    'making suggestions and offers', 'thanking, apologising and responding', 'scheduling, rescheduling and appointments',
    'phone and video calls (connection, mute, screen share)', 'common email phrases', 'reacting and showing feelings',
    'praising and encouraging', 'declining, postponing and setting limits', 'explaining, giving examples and summarising',
    'time pressure, deadlines and being busy', 'eating out, team dinners and drinks', 'travel and business trips',
    'when something goes wrong, complaints and solving problems', 'hedging and showing how sure you are',
    'common workplace idioms (e.g. on the same page, ballpark figure)', 'everyday idioms Korean learners often meet',
]


def call(prompt):
    body = {'contents': [{'role': 'user', 'parts': [{'text': prompt}]}],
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
            return out if isinstance(out, list) else []
        except Exception as e:  # noqa: BLE001
            print(f'  다시 시도 {attempt + 1}: {e}', file=sys.stderr)
            time.sleep(5 * (attempt + 1))
    return []


def clean(rows, kind):
    out = []
    for r in rows:
        if not isinstance(r, dict):
            continue
        en = re.sub(r'\s+', ' ', str(r.get('en', ''))).strip()
        ko = re.sub(r'\s+', ' ', str(r.get('ko', ''))).strip()
        if en and ko and len(en) <= 60 and re.search(r'[a-zA-Z]', en) and re.search(r'[가-힣]', ko):
            out.append({'en': en, 'ko': ko, 'kind': kind})
    return out


def pv(particle):
    return clean(call(
        f'List up to 40 of the most commonly used English phrasal verbs with the particle(s) "{particle}" that a Korean '
        'professional should know for everyday life and workplace conversation (most common first). Write them in base '
        'form, use "sb"/"sth" only if needed for meaning (prefer none). ' + KO_RULE +
        ' Return ONLY a JSON array of {"en":..., "ko":...}.'), 'pv')


def expr(topic):
    return clean(call(
        f'List 25 short, natural English expressions native speakers use very often in everyday and workplace '
        f'conversation for: {topic}. Short chunks or short sentences (max ~7 words), the way people actually say them, '
        'no names. ' + KO_RULE.replace('For verbs end with -하다/-다 form.', 'Give the natural Korean equivalent.') +
        ' Return ONLY a JSON array of {"en":..., "ko":...}.'), 'expr')


def words(batch):
    return clean(call(
        'From the English words below keep ONLY words worth studying for a Korean adult at intermediate level who works '
        'in English. Skip: very basic words most Korean adults already know (e.g. house, go, happy, water, friend), '
        'proper nouns and names, abbreviations, inflected forms (plural, past, -ing, comparative) when the base form is '
        'the real word, function words, profanity, internet slang, and construction/architecture jargon. ' + KO_RULE +
        ' Return ONLY a JSON array of {"en":..., "ko":...} for the kept words, en exactly as given.\n\n' + '\n'.join(batch)), 'word')


def main():
    have = {it['en'].lower() for it in json.loads((ROOT / 'vocab.json').read_text())['items'] if it['g'] != 'daily'}
    jobs = [(pv, p) for p in PARTICLES] + [(expr, t) for t in TOPICS]
    cand = [w for w in top_n_list('en', 6000)[1000:6000] if re.fullmatch(r"[a-z][a-z'-]{2,}", w) and w not in have]
    jobs += [(words, cand[i : i + 150]) for i in range(0, len(cand), 150)]
    print(f'만들 묶음 {len(jobs)}개 (구동사 {len(PARTICLES)} · 표현 {len(TOPICS)} · 단어 후보 {len(cand)}개)')
    rows = []
    with ThreadPoolExecutor(4) as ex:
        for i, got in enumerate(ex.map(lambda j: j[0](j[1]), jobs)):
            rows += got
            if (i + 1) % 10 == 0:
                print(f'  {i + 1}/{len(jobs)}', flush=True)
    seen = set(have)
    items = []
    for r in rows:  # 앞에 나온 것(구동사 → 표현 → 단어) 우선, 대소문자·끝 문장부호 무시하고 중복 빼기
        k = r['en'].lower().rstrip('.!?')
        if k in seen:
            continue
        seen.add(k)
        items.append(r)
    OUT.write_text(json.dumps({
        'note': '일상 영어 (Reply Coach 자료와 별도). Gemini 로 만듦 — 구동사(짝말별)·대화 표현(상황별)·일상 단어(wordfreq 1,000~6,000위에서 고름)',
        'model': MODEL,
        'items': items,
    }, ensure_ascii=False, indent=0) + '\n')
    kinds = {k: sum(1 for i in items if i['kind'] == k) for k in ('pv', 'expr', 'word')}
    print(f'daily.json: {len(items)}개 {kinds}')


main()
