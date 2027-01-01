"""2.3.12 출장 시리즈 그림 (SER=trip) → ja/data/trip/img/  (tools/ja/img 에서)
  python3 trip.py cast        – 인물 설정 cast_trip.png (다온 = 처음 화면 '내 역할' 그림 daon_m.png 와 같게)
  python3 trip.py faces       – face_<key>.webp
  python3 trip.py N [N…]      – 장면 epNN.webp  (만든 뒤 꼭 열어 보고 글자·여러 칸·겹침이 있으면 다시)
"""
import json, sys, os
from PIL import Image
from concurrent.futures import ThreadPoolExecutor
from gen import gen, STYLE
OUT = '/home/user/kd-player/ja/data/trip/img'; os.makedirs(OUT, exist_ok=True)
F = {'daon': 'Daon from the character sheet (LEFT: young Korean office worker man, short black hair, navy suit, white shirt)',
     'mori': 'Ms. Morikawa from the character sheet (second: Japanese woman in her thirties, shoulder-length brown hair, grey jacket, ID lanyard)',
     'takagi': 'Mr. Takagi from the character sheet (third: Japanese section chief, fifties, short grey hair, rectangular glasses, dark suit, warm smile)',
     'hayase': 'Hayase from the character sheet (RIGHT: young Japanese engineer man, light-brown hair, blue work jacket)',
     'driver': 'a kind Japanese taxi driver man in his sixties with a grey cap and white gloves',
     'front': 'a polite young hotel front-desk woman with a neat bun and a dark-green uniform and scarf',
     'uketsuke': 'a friendly company receptionist woman with a short black bob and a light-blue uniform',
     'tenin': 'a cheerful young izakaya staff man with a navy headband (no letters) and a navy happi coat'}
EXTRA = {'driver': 'a taxi driver with a grey cap', 'front': 'a hotel front-desk woman', 'uketsuke': 'a company receptionist woman', 'tenin': 'an izakaya staff man with a headband'}
EXTRA_EP = {6: {'tenin': 'a cheerful morning-market vendor man in a rubber apron and a plain headscarf, behind a stall of dried fish'}}
# 그 Day 그림에만 더 적는 말
NOTE = {9: 'Props: Daon (navy suit, black hair) holds a tall glass of BROWN ICED TEA with ice cubes, NOT beer; Hayase (blue work jacket) holds a mug of beer; they clink the two glasses and both smile happily. The izakaya staff man with the navy headband and navy happi coat stands behind with an empty tray. NO blackboard, NO menu board, no paper on the walls; walls are plain wood with lanterns. Other guests are not shown. '}
def cast():
    gen(STYLE + " Character design sheet on a plain cream background, four characters standing side by side, full body, front view: "
        "LEFT: Daon – exactly like the second reference image (young Korean office worker man, short black hair, navy suit, white shirt, holding a folder). "
        "SECOND: Ms. Morikawa – Japanese businesswoman in her thirties, shoulder-length brown hair, grey jacket and skirt, company ID lanyard, kind smile. "
        "THIRD: Mr. Takagi – Japanese section chief in his fifties, short grey hair, rectangular glasses, dark suit and tie, a little stern but warm. "
        "RIGHT: Hayase – young Japanese factory engineer man, light-brown hair, blue work jacket over a T-shirt, cheerful.",
        ['ref_scene.png', 'daon_m.png'], 'cast_trip.png', '16:9')
def face(k):
    p = f'/tmp/face_trip_{k}.png'
    r = gen(STYLE + ' Avatar portrait: head and shoulders of ' + F[k] + ', facing the viewer, smiling, centered, filling the square, plain soft cream background. No text.',
            ['ref_scene.png', 'cast_trip.png'], p, '1:1')
    if r: Image.open(r).convert('RGB').resize((256, 256), Image.LANCZOS).save(f'{OUT}/face_{k}.webp', quality=82); print(k, flush=True)
def scene(n):
    d = json.load(open(f'/home/user/kd-player/ja/data/trip/ep{n:02d}.json'))
    nar = ' '.join(l['ko'] for l in d['lines'] if l['s'] == 'N')
    who = ['Daon'] + [x for k, x in (('mori', 'Ms. Morikawa'), ('takagi', 'Mr. Takagi'), ('hayase', 'Hayase')) if k in d['chars']] + [{**EXTRA, **EXTRA_EP.get(n, {})}[k] for k in d['chars'] if k in EXTRA]
    p = (STYLE + " Use the second reference image as the character sheet: Daon (navy suit, short black hair), Ms. Morikawa (brown hair, grey jacket), Mr. Takagi (grey hair, glasses), Hayase (blue work jacket) "
         "must look exactly like that sheet. One wide scene illustration for a Japanese-learning drama episode about a first business trip, titled '" + d['ko'] + "'. "
         "Scene (Korean description): " + nar + " Characters in the scene: " + ', '.join(who) + ". "
         "Setting is a small fictional Japanese seaside city (no famous real landmarks, no Mt. Fuji, no real company logos). "
         "ONE single continuous scene in one frame – NOT a comic page, no panels, no split screen, no collage, no inset pictures, each character appears only ONCE (one moment in time). "
         + NOTE.get(n, '') + "ZERO text anywhere: signs, screens, name cards, menus and boards are blank or show only simple shapes; never write any letters in any language.")
    r = gen(p, ['ref_scene.png', 'cast_trip.png'], f'/tmp/trip_ep{n:02d}.png'); print(n, r, flush=True)
    if r:
        im = Image.open(r).convert('RGB'); im = im.resize((1100, round(1100 * im.height / im.width)), Image.LANCZOS)
        im.save(f'{OUT}/ep{n:02d}.webp', quality=80)
if __name__ == '__main__':
    a = sys.argv[1:]
    if a[:1] == ['cast']: cast()
    elif a[:1] == ['faces']:
        with ThreadPoolExecutor(4) as ex: list(ex.map(face, a[1:] or list(F)))
    else:
        with ThreadPoolExecutor(3) as ex: list(ex.map(scene, [int(x) for x in a]))
