#!/usr/bin/env python3
"""에어포트 다이어리(The Airport Diaries) 하루치 → 단어 10개 → data/kd.json (+ 발음기호·소리)

다이어리는 평일마다 따로 만들어져 Google Drive 에 올라옴 (이 저장소는 읽기만):
  - Kuwait_Diaries_days_VolN.md : 날마다 본문. 중요한 표현은 **표현** (뜻) 으로 굵게, 끝에 'Today's expressions'
  - Kuwait_Diaries_DayNNN_ko.json : 줄마다 한국어 번역 (s 말한 사람, k 첫 몇 낱말, ko 번역)
두 파일을 내려받아 넘기면:
  1. 그날 표현 후보를 모음 (Today's expressions 먼저, 그다음 본문의 굵은 표현, (복습) 표시는 뒤로)
  2. Gemini 가 10개를 고르고 사전형으로 정리 (keeping me in the loop → keep someone in the loop), 품사
     - 이미 앞선 날 다이어리 단어로 넣은 것, 사람·회사 이름, 'status B' 같은 기호는 뺌
  3. 예문 = 그 표현이 나온 대화 줄, 번역 = ko.json 의 같은 줄
  4. 발음기호·강세(pron-vocab.py 와 같은 규칙), 소리 MP3(audio-vocab.py 와 같은 목소리)
  5. data/kd.json 에 그날(날짜·Day 번호·제목)로 저장 (같은 Day 가 있으면 바꿈)
앱은 단어장에서 그 날짜의 단어 아래에 '에어포트 다이어리' 로 붙여 보여 줌 (다이어리가 나온 그날. 시작일이 있는 구독자는 그 사람의 Day N 날)

쓰는 법:  GEMINI_API_KEY=... python3 scripts/kd-vocab.py --md days.md --ko Day014_ko.json --day 14 [--trk pmc_arch] [--n 10] [--dry]
          --trk: 트랙(역할_분야). 2026-12-14 v2부터 트랙마다 다이어리가 따로 있어 트랙마다 한 번씩 돌림 (english/tracks/<트랙>/days.md + ko/).
                 kd.json 의 날마다 trk 가 붙고(없으면 pmc_arch), 서버 v5.5.3 이 구독자의 그날 트랙 것만 보냄. 중복 제외도 같은 트랙 안에서만.
          (--dry: kd.json·소리를 만들지 않고 고른 결과만 보여 줌)
"""
import argparse, importlib.util, json, os, re, sys, time, urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'data/kd.json'
MODEL = os.environ.get('GEMINI_MODEL', 'gemini-3.5-flash')


def load(name):
    spec = importlib.util.spec_from_file_location(name.replace('-', '_'), ROOT / 'scripts' / f'{name}.py')
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m


def unescape(s):
    """Drive 가 마크다운을 글로 줄 때 붙는 \\ 를 뗌 (\\*\\* → **, \\~ → ~)"""
    return re.sub(r'\\([\\`*_{}\[\]()#+\-.!~|>])', r'\1', s).replace(' ', ' ')


BOLD = re.compile(r'\*\*(.+?)\*\*(?:\s*\(([^()]*(?:\([^()]*\)[^()]*)*)\))?')


def plain(s):
    """굵은 표시와 그 뒤 (뜻) 을 지운 글"""
    return re.sub(r'\s+', ' ', BOLD.sub(lambda m: m.group(1), s)).strip()


def section(md, day):
    parts = re.split(r'^##\s+(?=Day\s+\d+)', unescape(md), flags=re.M)
    for p in parts:
        m = re.match(r'Day\s+(\d+)\s*·\s*(\d{4})\.(\d{2})\.(\d{2})[^·\n]*·\s*(.+)', p)
        if m and int(m.group(1)) == day:
            return {'date': f'{m.group(2)}-{m.group(3)}-{m.group(4)}', 'title': m.group(5).strip(), 'body': p}
    sys.exit(f'Day {day} 를 md 에서 찾지 못함')


def lines_of(body):
    """대화·서술 줄: [{s 말한 사람('' = 서술), raw, text}]"""
    out = []
    for ln in body.split('\n')[1:]:
        ln = ln.strip()
        if not ln or ln.startswith('- ') or re.fullmatch(r"\*?Today's expressions\*?", ln):
            continue
        if re.match(r"\*?Today's expressions", ln):
            break
        m = re.match(r'^([A-Z][A-Za-z .\'-]{0,30}):\s+(.+)$', ln)
        if m and not ln.startswith('*'):
            out.append({'s': m.group(1).strip(), 'raw': m.group(2), 'text': plain(m.group(2))})
        else:
            raw = ln.strip('*').strip()
            out.append({'s': '', 'raw': raw, 'text': plain(raw).strip('*').strip()})
    return out


def todays(body):
    m = re.search(r"Today's expressions\*?\s*\n(.*)", body, re.S)
    if not m:
        return []
    out = []
    for ln in m.group(1).split('\n'):
        mm = re.match(r'^\s*-\s+(.+?)(\s*\(복습\))?\s*:\s*(.+)$', ln.strip())
        if mm:
            out.append({'en': mm.group(1).strip(), 'ko': mm.group(3).strip(), 'review': bool(mm.group(2))})
    return out


def norm(s):
    return re.sub(r'[^a-z0-9]', '', s.lower())


def ko_for(lines, ko_json):
    """각 줄 → ko.json 의 번역 (말한 사람이 같고, k 로 시작하는 것을 차례로 맞춤)"""
    kl = ko_json.get('lines', [])
    j = 0
    res = []
    for ln in lines:
        found = None
        for t in range(j, len(kl)):
            k = norm(kl[t].get('k', ''))
            if k and (kl[t].get('s', '') or '') == ln['s'] and norm(ln['text']).startswith(k):
                found = t
                break
        if found is not None:
            res.append(kl[found].get('ko', ''))
            j = found + 1
        else:
            res.append('')
    return res


def gemini(prompt):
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
            return json.loads(''.join(p.get('text', '') for p in d['candidates'][0]['content']['parts'] if not p.get('thought')))
        except Exception as e:  # noqa: BLE001
            print(f'  다시 시도 {attempt + 1}: {e}', file=sys.stderr)
            time.sleep(5 * (attempt + 1))
    return None


PICK = """You build a Korean learner's vocabulary list from one episode of an English diary about a construction
professional (the episode's protagonist) on a new airport terminal project in the Gulf region (fictional; never name a real country, city,
airport, authority or company in anything you write). Below are CANDIDATE expressions in priority order,
then the numbered lines of the episode.

Choose exactly {n} expressions to study today (fewer only if there are not enough good ones):
- Keep the priority order: "today" candidates first, then the other bold expressions, "review" ones last.
- Skip anything in ALREADY (learned on earlier days), people/company/place names, codes and labels such as
  "status B", "status C", "NFPA 101", numbers.
- Merge duplicates (one entry for "push back" / "push back on").
- "en": the dictionary form a learner should memorise, in lower case unless it must be capitalised:
  "keeping me in the loop" -> "keep someone in the loop", "signs off on" -> "sign off on", "pushed back" -> "push back".
  Keep set phrases as they are ("the bottom line", "for the record", "at the latest").
- "ko": a short Korean meaning based on the diary's gloss (no trailing period).
- "p": part of speech: v (verb, incl. phrasal verbs), n (noun), a (adjective/adverb), x (other expression/phrase).
- "line": the number of the episode line where it is used (prefer a dialogue line), and "used": the exact words
  as they appear in that line (copy them exactly, e.g. "keeping me in the loop").
Return ONLY a JSON array of objects {{"en","ko","p","line","used","cand"}} where "cand" is the candidate number.

ALREADY: {already}

CANDIDATES:
{cands}

LINES:
{lines}"""


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--md', required=True)
    ap.add_argument('--ko', required=True)
    ap.add_argument('--day', type=int, required=True)
    ap.add_argument('--n', type=int, default=10)
    ap.add_argument('--trk', default='pmc_arch', help='track <role>_<field> (default pmc_arch)')
    ap.add_argument('--dry', action='store_true')
    ap.add_argument('--out', default=str(OUT))
    a = ap.parse_args()

    sec = section(Path(a.md).read_text(encoding='utf-8'), a.day)
    ko_json = json.loads(unescape(Path(a.ko).read_text(encoding='utf-8')))
    lines = lines_of(sec['body'])
    kos = ko_for(lines, ko_json)
    out_path = Path(a.out)
    kd = json.loads(out_path.read_text()) if out_path.exists() else {'days': []}
    # 앞선 날(Day 번호가 작은 날)에 넣은 단어만 뺌 — 무료 구독자가 보는 앞쪽 날이 늘 10개로 꽉 차게 (뒤 날과 겹치는 것은 괜찮음)
    trk = a.trk.strip().lower()
    if not re.fullmatch(r'[a-z]+_[a-z]+', trk):
        sys.exit(f'--trk 형식이 틀림: {a.trk} (예: pmc_arch)')
    same = lambda d: (d.get('trk') or 'pmc_arch') == trk
    # 트랙마다 따로: 같은 트랙의 앞선 날 단어만 뺌
    already = [it['en'] for d in kd['days'] if same(d) and d['day'] < a.day for it in d['items']]

    # 후보: Today's expressions(복습 아님) → 본문 굵은 표현(나온 순) → (복습)
    cands, seen = [], set()
    def add(en, ko, kind, line=None):
        k = norm(en)
        if k and k not in seen:
            seen.add(k)
            cands.append({'en': en, 'ko': ko, 'kind': kind, 'line': line})
    for t in todays(sec['body']):
        if not t['review']:
            add(t['en'], t['ko'], 'today')
    for i, ln in enumerate(lines):
        for m in BOLD.finditer(ln['raw']):
            add(m.group(1), (m.group(2) or '').strip(), 'bold', i)
    for t in todays(sec['body']):
        if t['review']:
            add(t['en'], t['ko'], 'review')

    prompt = PICK.format(
        n=a.n,
        already=', '.join(already) or '(none)',
        cands='\n'.join(f'{i + 1}. [{c["kind"]}] {c["en"]} — {c["ko"]}' + (f'  (line {c["line"] + 1})' if c['line'] is not None else '') for i, c in enumerate(cands)),
        lines='\n'.join(f'{i + 1}. {(ln["s"] + ": ") if ln["s"] else ""}{ln["text"]}' for i, ln in enumerate(lines)))
    got = gemini(prompt)
    picked = []
    seen_en = {norm(x) for x in already}
    for r in got if isinstance(got, list) else []:
        if not isinstance(r, dict) or not str(r.get('en', '')).strip() or not str(r.get('ko', '')).strip():
            continue
        en = str(r['en']).strip()
        if norm(en) in seen_en:
            continue
        seen_en.add(norm(en))
        li = r.get('line')
        li = li - 1 if isinstance(li, int) and 1 <= li <= len(lines) else None
        used = str(r.get('used') or '').strip()
        if li is not None and used and used.lower() not in lines[li]['text'].lower():
            used = ''
        if li is None:  # 표현이 나온 줄 찾기
            for i, ln in enumerate(lines):
                if norm(en)[:6] and norm(en)[:6] in norm(ln['text']):
                    li = i
                    break
        it = {'en': en, 'ko': str(r['ko']).strip()}
        if r.get('p') in ('v', 'n', 'a', 'x'):
            it['p'] = r['p']
        if li is not None:
            it['ex'] = lines[li]['text']
            if kos[li]:
                it['exKo'] = kos[li]
            if used:
                it['exB'] = used
        picked.append(it)
        if len(picked) >= a.n:
            break
    if not picked:  # Gemini 가 안 되면 후보 그대로 앞에서부터
        print('  Gemini 고르기 실패 → 후보 순서대로', file=sys.stderr)
        for c in cands:
            if norm(c['en']) in seen_en or not c['ko']:
                continue
            seen_en.add(norm(c['en']))
            it = {'en': c['en'], 'ko': c['ko']}
            if c['line'] is not None:
                it['ex'] = lines[c['line']]['text']
                if kos[c['line']]:
                    it['exKo'] = kos[c['line']]
                it['exB'] = c['en']
            picked.append(it)
            if len(picked) >= a.n:
                break

    print(f'[{trk}] Day {a.day} · {sec["date"]} · {sec["title"]} — 후보 {len(cands)}개 중 {len(picked)}개')
    for it in picked:
        print(f'  {it["en"]} [{it.get("p", "?")}] = {it["ko"]}\n      {it.get("ex", "")}\n      {it.get("exKo", "")}')
    if a.dry:
        return

    # 발음기호·강세
    pron = load('pron-vocab')
    terms = [it['en'] for it in picked]
    pr = pron.ask(terms)
    bad = [t for t in terms if pron.check(t, pr.get(t)) is not None]
    if bad:
        pr.update(pron.ask(bad, {t: pron.check(t, pr.get(t)) for t in bad}))
    for it in picked:
        p = pr.get(it['en'])
        if p and p.get('ipa'):
            it['ipa'] = p['ipa']
            if p.get('syl') and pron.strip(p['syl']) == it['en']:
                it['syl'] = p['syl']

    # 소리
    audio = load('audio-vocab')
    audio.OUT.mkdir(parents=True, exist_ok=True)
    for it in picked:
        r = audio.make({'en': it['en']})
        if (audio.OUT / f'{audio.aid(it["en"])}.mp3').exists():
            it['au'] = audio.aid(it['en'])
        print(f'  소리 {it["en"]}: {r}')

    day = {'day': a.day, 'trk': trk, 'date': sec['date'], 'title': sec['title'], 'title_ko': ko_json.get('title_ko', ''), 'items': picked}
    # 같은 Day·같은 트랙만 바꿈. 정렬: Day 순, 같은 Day 안에서는 pmc_arch 가 맨 앞 (트랙을 모르는 옛 서버 v5.5.2 이하는 그날 첫 것 = pmc_arch 를 씀)
    kd['days'] = sorted([d for d in kd['days'] if not (d['day'] == a.day and same(d))] + [day], key=lambda d: (d['day'], (d.get('trk') or 'pmc_arch') != 'pmc_arch', d.get('trk') or ''))
    out_path.write_text(json.dumps(kd, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
    print(f'{out_path.relative_to(ROOT) if out_path.is_relative_to(ROOT) else out_path}: {len(kd["days"])}개 (Day×트랙)')


if __name__ == '__main__':
    main()
