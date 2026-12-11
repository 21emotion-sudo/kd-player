#!/usr/bin/env python3
"""자주 쓰는 순위 만들기 → data/rank.json (한 번 정하면 고정)

점수: Gemini 가 표현마다 '해외 건축·공사 회의에서 얼마나 자주 듣나' 를 1~5 로 매김
순서: 점수 높은 것 → 같으면 회의 표현(BASE) 먼저 → 같으면 일반 영어 빈도(wordfreq) 높은 것 → 알파벳
고정: 이미 rank.json 에 있는 표현의 순위는 바꾸지 않음. 새로 생긴 표현만 점수를 매겨 맨 뒤에 붙임
      (처음부터 다시 매기려면 --reset)

쓰는 법:  pip install wordfreq
          GEMINI_API_KEY=... python3 scripts/rank-vocab.py        (vocab.json 을 먼저 만든 뒤)
          node scripts/build-vocab.mjs ../reply-coach-ipad          (rank 를 vocab.json 에 반영)
"""
import json, os, sys, time, urllib.request
from pathlib import Path
from wordfreq import zipf_frequency

ROOT = Path(__file__).resolve().parent.parent
RANK = ROOT / 'data/rank.json'
MODEL = os.environ.get('GEMINI_MODEL', 'gemini-3.5-flash')
BATCH = 120

RUBRIC = """You score English expressions by how OFTEN a Korean architect/engineer hears them in English-language
meetings on international building projects (design coordination, construction site, MEP, contracts, cost,
schedule, supervision, safety, client meetings).
5 = heard in almost every meeting (e.g. deadline, schedule, drawing, submit, approval, as per)
4 = heard often in most project meetings (e.g. shop drawing, RFI, change order, mock-up, punch list)
3 = common in meetings about a particular trade or phase (e.g. formwork, curtain wall, chiller)
2 = specialised term, heard occasionally (e.g. pile cap, fire damper, retention money)
1 = rare / very technical (e.g. ablution, abortive work)
Return ONLY a JSON object mapping each given expression exactly as written to an integer 1-5."""

# 일상 영어(g = daily)는 따로 순위를 매김 (업무 순위는 그대로)
DAILY_RUBRIC = """You score English expressions by how OFTEN a Korean professional living and working in English hears or
needs them in everyday life and everyday workplace conversation (not technical jargon).
5 = heard almost every day (e.g. figure out, make sure, Could you say that again?, actually)
4 = heard often, most weeks (e.g. come up with, run into, it depends, available, issue)
3 = common but not weekly (e.g. put off, look up to, reluctant, in the long run)
2 = occasional (e.g. butter up, meticulous, hit the nail on the head)
1 = rare, literary or old-fashioned
Return ONLY a JSON object mapping each given expression exactly as written to an integer 1-5."""


def gemini(terms, rubric=RUBRIC):
    body = {
        'contents': [{'role': 'user', 'parts': [{'text': rubric + '\n\nExpressions:\n' + '\n'.join(terms)}]}],
        'generationConfig': {'temperature': 0, 'responseMimeType': 'application/json'},
    }
    req = urllib.request.Request(
        f'https://generativelanguage.googleapis.com/v1beta/models/{MODEL}:generateContent',
        data=json.dumps(body).encode(),
        headers={'Content-Type': 'application/json', 'x-goog-api-key': os.environ.get('GEMINI_API_KEY', 'x')},
    )
    for attempt in range(4):
        try:
            with urllib.request.urlopen(req, timeout=180) as r:
                d = json.load(r)
            text = ''.join(p.get('text', '') for p in d['candidates'][0]['content']['parts'] if not p.get('thought'))
            out = json.loads(text)
            return {k: int(v) for k, v in out.items() if str(v).strip().isdigit()}
        except Exception as e:  # noqa: BLE001
            print(f'  다시 시도 {attempt + 1}: {e}', file=sys.stderr)
            time.sleep(5 * (attempt + 1))
    raise SystemExit('Gemini 응답 실패')


def rank_part(items, old, rubric, base_first):
    """old 순서는 그대로, 새 표현만 점수 매겨 뒤에 붙임 → (새 순서, 새 점수)"""
    known = set(old)
    new = [it for it in items if it['en'] not in known]
    if not new:
        return old, {}
    print(f'점수 매길 표현 {len(new)}개 ({MODEL})')
    scores = {}
    for i in range(0, len(new), BATCH):
        part = [it['en'] for it in new[i : i + BATCH]]
        got = gemini(part, rubric)
        miss = [t for t in part if t not in got]
        if miss:
            got.update(gemini(miss, rubric))
        scores.update(got)
        print(f'  {min(i + BATCH, len(new))}/{len(new)}', flush=True)
    sc = lambda it: min(5, max(1, scores.get(it['en'], 1)))
    new.sort(key=lambda it: (-sc(it), 0 if (base_first and it['g'] == 'base') else 1, -zipf_frequency(it['en'], 'en'), it['en'].lower()))
    print('  점수 분포 5..1 =', {s: sum(1 for it in new if sc(it) == s) for s in range(5, 0, -1)})
    return old + [it['en'] for it in new], {it['en']: sc(it) for it in new}


def main():
    vocab = json.loads((ROOT / 'vocab.json').read_text())
    items = vocab['items']
    reset = '--reset' in sys.argv or not RANK.exists()
    prev = {} if reset else json.loads(RANK.read_text())
    work = [it for it in items if it['g'] != 'daily']
    daily = [it for it in items if it['g'] == 'daily']
    order, s1 = rank_part(work, prev.get('order', []), RUBRIC, True)
    dorder, s2 = rank_part(daily, prev.get('daily', []), DAILY_RUBRIC, False)
    RANK.write_text(json.dumps({
        'note': '자주 쓰는 순위 (1위가 맨 앞). order = 업무(회의 표현·건축·공사), daily = 일상 영어. '
                '한 번 정한 순위는 고정 — scripts/rank-vocab.py 가 새 표현만 맨 뒤에 붙임',
        'model': MODEL,
        'scores': {**prev.get('scores', {}), **s1, **s2},
        'order': order,
        'daily': dorder,
    }, ensure_ascii=False, indent=0) + '\n')
    print(f'rank.json: 업무 {len(order)}개 · 일상 {len(dorder)}개')


main()
