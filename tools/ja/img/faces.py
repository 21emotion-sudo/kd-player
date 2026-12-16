from concurrent.futures import ThreadPoolExecutor
from gen import gen, STYLE
F = {'haru': 'Haru from the character sheet (LEFT: long black hair, pink hoodie)', 'mio': 'Mio from the character sheet (MIDDLE: brown bob with yellow star clip, yellow cardigan)',
     'kenta': 'Kenta from the character sheet (RIGHT: messy black hair, round glasses, green parka)', 'clerk': 'a friendly anime-shop clerk, young man with short brown hair and a dark-green apron',
     'staff': 'a smiling cafe staff woman with a ponytail and a beige apron and cap', 'guide': 'a kind elderly Japanese man with grey hair and a straw hat',
     'seiyu': 'a young voice actress with long wavy brown hair and a headset microphone', 'artist': 'a doujin artist woman with short purple-tinted hair, glasses and a beret',
     'passer': 'a friendly middle-aged woman with short hair and a scarf'}
def one(k):
    gen(STYLE + ' Avatar portrait: head and shoulders of ' + F[k] + ', facing the viewer, smiling, centered, filling the square, plain soft cream background. No text.',
        ['ref_scene.png', 'cast.png'], f'face_{k}.png', '1:1'); print(k, flush=True)
with ThreadPoolExecutor(5) as ex: list(ex.map(one, F))
