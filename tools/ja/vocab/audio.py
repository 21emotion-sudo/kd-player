#!/usr/bin/env python3
"""단어 소리 → ja/voc/audio/<id>.mp3  (영어 단어장의 audio-vocab.py 와 같은 방식, 일본어)

- 읽는 글: 히라가나(가타카나 말은 그대로) – 한자 읽기를 틀리지 않게
- 10개씩 한 번에 읽히고(。로 끊음) 무음 자리에서 나눔. 나눈 수가 다르면 그 묶음은 하나씩 다시 읽힘
- 앞뒤 무음 자르기 → MP3 32kbps 모노. 이미 있는 파일은 건너뜀
쓰는 법: python3 audio.py LIST.json OUTDIR [동시 수=4]   (LIST = [{"id":..., "t": 읽을 글}])
"""
import base64, json, os, subprocess, sys, tempfile, time, urllib.request, urllib.error
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

MODELS = ['gemini-3.8-flash-lite-tts', 'gemini-3.8-flash-tts', 'gemini-2.5-flash-preview-tts']
VOICE = os.environ.get('TTS_VOICE', 'Kore')
TRIM = ('silenceremove=start_periods=1:start_threshold=-42dB:start_silence=0.04,'
        'areverse,silenceremove=start_periods=1:start_threshold=-42dB:start_silence=0.12,areverse,apad=pad_dur=0.08')

def tts(text, mi=0):
    body = {'contents': [{'parts': [{'text': text}]}], 'generationConfig': {'responseModalities': ['AUDIO'],
            'speechConfig': {'voiceConfig': {'prebuiltVoiceConfig': {'voiceName': VOICE}}}}}
    req = urllib.request.Request(f'https://generativelanguage.googleapis.com/v1beta/models/{MODELS[mi]}:generateContent', data=json.dumps(body).encode(),
                                 headers={'Content-Type': 'application/json', 'x-goog-api-key': 'dummy'})
    with urllib.request.urlopen(req, timeout=180) as r: j = json.load(r)
    d = base64.b64decode(j['candidates'][0]['content']['parts'][0]['inlineData']['data'])
    if d[:4] == b'RIFF':
        i = 12
        while i + 8 <= len(d):
            cid = d[i:i + 4]; sz = int.from_bytes(d[i + 4:i + 8], 'little')
            if cid == b'data': d = d[i + 8:i + 8 + sz]; break
            i += 8 + sz + (sz & 1)
    k = d.find(b'C2PA')
    if k > 0: d = d[:k]
    return d[:len(d) // 2 * 2]

def tts_retry(text):
    for a in range(6):
        try: return tts(text, min(a // 2, len(MODELS) - 1))
        except Exception as e:
            msg = e.read().decode()[:120] if isinstance(e, urllib.error.HTTPError) else str(e)[:120]
            print('  retry', a, msg, flush=True); time.sleep(8 * (a + 1))
    raise RuntimeError('tts failed: ' + text[:30])

def silences(pcm):
    with tempfile.NamedTemporaryFile(suffix='.raw') as f:
        f.write(pcm); f.flush()
        r = subprocess.run(['ffmpeg', '-hide_banner', '-f', 's16le', '-ar', '24000', '-ac', '1', '-i', f.name, '-af', 'silencedetect=noise=-40dB:d=0.18', '-f', 'null', '-'],
                           capture_output=True, text=True).stderr
    S, st = [], None
    for ln in r.splitlines():
        if 'silence_start:' in ln: st = float(ln.split('silence_start:')[1].split()[0])
        elif 'silence_end:' in ln and st is not None: S.append((st, float(ln.split('silence_end:')[1].split('|')[0]))); st = None
    return S

def mp3(pcm, dst):
    subprocess.run(['ffmpeg', '-hide_banner', '-loglevel', 'error', '-y', '-f', 's16le', '-ar', '24000', '-ac', '1', '-i', '-', '-af', TRIM, '-ac', '1', '-b:a', '32k', str(dst)],
                   input=pcm, check=True)

def batch(job):
    items, out = job
    todo = [x for x in items if not (out / f"{x['id']}.mp3").exists()]
    if not todo: return 'skip'
    if len(todo) > 1:
        pcm = tts_retry('。\n'.join(x['t'] for x in todo) + '。')
        dur = len(pcm) / 48000
        S = [s for s in silences(pcm) if s[0] > 0.05 and s[1] < dur - 0.05]
        if len(S) >= len(todo) - 1:
            cut = sorted(sorted(S, key=lambda s: s[0] - s[1])[:len(todo) - 1])
            pts = [0] + [int((a + b) / 2 * 24000) * 2 for a, b in cut] + [len(pcm)]
            for x, a, b in zip(todo, pts, pts[1:]): mp3(pcm[a:b], out / f"{x['id']}.mp3")
            return f'ok {len(todo)}'
    for x in todo: mp3(tts_retry(x['t'] + '。'), out / f"{x['id']}.mp3")
    return f'single {len(todo)}'

if __name__ == '__main__':
    L = json.load(open(sys.argv[1], encoding='utf-8')); out = Path(sys.argv[2]); out.mkdir(parents=True, exist_ok=True)
    jobs = [(L[i:i + 10], out) for i in range(0, len(L), 10)]
    with ThreadPoolExecutor(int(sys.argv[3]) if len(sys.argv) > 3 else 4) as ex:
        for k, r in enumerate(ex.map(batch, jobs)): print(k * 10, r, flush=True)
    print('files', len(list(out.glob('*.mp3'))))
