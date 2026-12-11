#!/usr/bin/env python3
"""발음 소리 파일 → public/audio/<id>.mp3 (표현마다 하나, 이미 있으면 건너뜀)

iPhone 에서 브라우저 음성 합성(speechSynthesis)은 무음 모드·홈 화면 앱에서 소리가 안 나는 일이 많아서,
미리 녹음한 MP3 를 <audio> 로 틂 (무음 스위치와 상관없이 나오고, 받아 두면 인터넷 없이도 됨)
  - 소리: Gemini TTS (미국 영어, 목소리 하나로 통일) → 앞뒤 무음 자르기 → MP3 32kbps 모노
  - id: 영어 표현의 sha1 앞 10글자 (build-vocab.mjs 와 같은 규칙)
  - --check N: 무작위 N개를 받아쓰기(Gemini)로 되들어 보고 다른 것을 알려 줌
쓰는 법:  GEMINI_API_KEY=... python3 scripts/audio-vocab.py [--check 60]   (ffmpeg 필요)
"""
import base64, hashlib, json, os, random, subprocess, sys, tempfile, time, urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'public/audio'
TTS_MODEL = os.environ.get('TTS_MODEL', 'gemini-3.8-flash-tts')
VOICE = os.environ.get('TTS_VOICE', 'Kore')
KEY = os.environ.get('GEMINI_API_KEY', 'x')


def aid(en):
    return hashlib.sha1(en.encode('utf-8')).hexdigest()[:10]


def post(model, body, timeout=120):
    req = urllib.request.Request(
        f'https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent',
        data=json.dumps(body).encode(), headers={'Content-Type': 'application/json', 'x-goog-api-key': KEY})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.load(r)


def tts(text):
    body = {'contents': [{'parts': [{'text': text}]}],
            'generationConfig': {'responseModalities': ['AUDIO'],
                                 'speechConfig': {'voiceConfig': {'prebuiltVoiceConfig': {'voiceName': VOICE}}}}}
    d = post(TTS_MODEL, body)
    part = d['candidates'][0]['content']['parts'][0]['inlineData']
    raw = base64.b64decode(part['data'])
    if 'wav' not in part['mimeType']:  # L16 PCM → wav 머리 붙이기
        import io, wave
        buf = io.BytesIO()
        with wave.open(buf, 'wb') as w:
            w.setnchannels(1); w.setsampwidth(2); w.setframerate(24000); w.writeframes(raw)
        raw = buf.getvalue()
    return raw


TRIM = ('silenceremove=start_periods=1:start_threshold=-42dB:start_silence=0.04,'
        'areverse,silenceremove=start_periods=1:start_threshold=-42dB:start_silence=0.12,areverse,'
        'apad=pad_dur=0.08')


def make(it):
    dst = OUT / f"{aid(it['en'])}.mp3"
    if dst.exists():
        return 'skip'
    for attempt in range(4):
        try:
            wav = tts(it['en'])
            with tempfile.NamedTemporaryFile(suffix='.wav') as f:
                f.write(wav); f.flush()
                tmp = dst.with_suffix('.tmp.mp3')
                subprocess.run(['ffmpeg', '-hide_banner', '-loglevel', 'error', '-y', '-i', f.name, '-af', TRIM,
                                '-ac', '1', '-ar', '22050', '-c:a', 'libmp3lame', '-b:a', '32k', str(tmp)], check=True)
            dur = float(subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', str(tmp)],
                                       capture_output=True, text=True).stdout.strip() or 0)
            words = len(it['en'].split())
            if not 0.25 <= dur <= 1.6 + words * 0.9:  # 너무 짧거나 길면(딴말·긴 무음) 다시
                tmp.unlink(missing_ok=True)
                raise ValueError(f'길이 {dur:.2f}s')
            tmp.rename(dst)
            return 'ok'
        except Exception as e:  # noqa: BLE001
            err = e
            time.sleep(3 * (attempt + 1))
    print(f'  실패 {it["en"]}: {err}', file=sys.stderr)
    return 'fail'


def transcribe(path):
    b = base64.b64encode(path.read_bytes()).decode()
    d = post('gemini-3.5-flash', {'contents': [{'parts': [{'inlineData': {'mimeType': 'audio/mp3', 'data': b}},
             {'text': 'Transcribe exactly what is spoken (English), nothing else.'}]}], 'generationConfig': {'temperature': 0}})
    return ''.join(p.get('text', '') for p in d['candidates'][0]['content']['parts'] if not p.get('thought')).strip()


def norm(s):
    return ''.join(c for c in s.lower() if c.isalnum())


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    items = json.loads((ROOT / 'vocab.json').read_text())['items']
    todo = [it for it in items if not (OUT / f"{aid(it['en'])}.mp3").exists()]
    print(f'소리 만들 표현 {len(todo)}개 / 전체 {len(items)} ({TTS_MODEL}, {VOICE})', flush=True)
    res = {'ok': 0, 'skip': 0, 'fail': 0}
    with ThreadPoolExecutor(int(os.environ.get('JOBS', '6'))) as ex:
        for i, r in enumerate(ex.map(make, todo)):
            res[r] += 1
            if (i + 1) % 200 == 0:
                print(f'  {i + 1}/{len(todo)} {res}', flush=True)
    print(f'끝: {res}', flush=True)
    if '--check' in sys.argv:
        n = int(sys.argv[sys.argv.index('--check') + 1])
        random.seed(1)
        sample = random.sample([it for it in items if (OUT / f"{aid(it['en'])}.mp3").exists()], n)
        with ThreadPoolExecutor(4) as ex:
            heard = list(ex.map(lambda it: transcribe(OUT / f"{aid(it['en'])}.mp3"), sample))
        bad = [(it['en'], h) for it, h in zip(sample, heard) if norm(it['en']) != norm(h)]
        print(f'받아쓰기 확인 {n}개: 글자까지 같음 {n - len(bad)}개. 다른 것(약어·대소문자 차이 포함):')
        for en, h in bad:
            print(f'  {en!r} → {h!r}')


if __name__ == '__main__':
    main()
