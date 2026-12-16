"""일본어 Day 장면 그림 → ja/data/img/epNN.webp (영어 다이어리와 같은 그림체)
쓰는 법 (tools/ja/img 에서): python3 scenes.py N [N…]  – 만든 뒤 그림을 꼭 열어 보고 글자·여러 칸·인물 겹침이 있으면 다시 (또는 gen() 으로 고치기)
참고 그림: ref_scene.png (영어 다이어리 그림체) · haru_f.png (하루) · cast.png (하루·미오·켄타 설정)
"""
import json, sys
from PIL import Image
from concurrent.futures import ThreadPoolExecutor
from gen import gen, STYLE
EXTRA = {'clerk': 'a shop clerk in an apron', 'staff': 'a cafe staff member in uniform', 'guide': 'a kind elderly local man', 'seiyu': 'a voice actress on a small event stage holding a microphone',
         'artist': 'a doujin artist behind a table of self-made booklets', 'passer': 'a passer-by'}
def prompt(n):
    d = json.load(open(f'/home/user/kd-player/ja/data/ep{n:02d}.json'))
    L = [l for l in d['lines'] if l['s'] in ('N',)]
    nar = ' '.join(l['ko'] for l in L)
    who = [k for k in d['chars'] if k in EXTRA]
    return (STYLE + " Use the third reference image as the character sheet: Haru (pink hoodie, long black hair), Mio (brown bob, star clip, yellow cardigan), Kenta (glasses, green parka) "
            "must look exactly like that sheet. One wide scene illustration for a Japanese-learning drama episode titled '" + d['ko'] + "'. "
            "Scene (Korean description): " + nar + " Characters in the scene: " + ', '.join(['Haru'] + [c.capitalize() for c in d['chars'] if c in ('mio', 'kenta')] + [EXTRA[w] for w in who]) +
            ". The anime the friends love is a fictional magical-girl anime called Sora (a girl with a blue star motif) – show only original made-up goods, no real characters. "
            "Setting is a small fictional Japanese town (no famous real landmarks, no Mt. Fuji). "
            "ONE single continuous scene in one frame – NOT a comic page, no panels, no split screen, no collage, no inset pictures. "
            "ZERO text anywhere: signs, posters, screens, goods and boards are blank or show only simple shapes like stars; never write the word Sora or any letters in any language.")
def one(n):
    p = prompt(n); r = gen(p, ['ref_scene.png', 'haru_f.png', 'cast.png'], f'/tmp/ep{n:02d}.png'); print(n, r, flush=True)
    if r:
        im = Image.open(r).convert('RGB'); im = im.resize((1100, round(1100 * im.height / im.width)), Image.LANCZOS)
        im.save(f'/home/user/kd-player/ja/data/img/ep{n:02d}.webp', quality=80)
ns = [int(x) for x in sys.argv[1:]] or list(range(1, 11))
with ThreadPoolExecutor(4) as ex: list(ex.map(one, ns))
