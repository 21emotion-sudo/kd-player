# 말N말 아이콘·스플래시 만들기: 웹 루트 icon-512.png(꽉 찬) · icon-maskable-512.png(안전 범위 반지름 40%) 에서
# 원본 1024: app/resources/icon-1024.png(꽉 찬 · iOS) · icon-maskable-1024.png(안전 범위). 1.0.2 의 안드로이드 그림은 웹 루트 512 에서 만듦 (안드로이드 최대 432px 라 같은 품질)
# 쓰는 법: python3 app/scripts/make-icons.py <저장소 루트>
import sys, os
from PIL import Image, ImageDraw
ROOT = sys.argv[1]; APP = os.path.join(ROOT, 'app')
# 2.9.46 새 로고부터는 1024 원본에서 모두 만듦 (드라이브 40_AI관련/AD_Airport_Diaries 의 말N말_최종_아이콘_1024 · 최종_안드로이드_1024 · 2.9.51)
full = Image.open(os.path.join(APP, 'resources', 'icon-1024.png')).convert('RGB')
mask = Image.open(os.path.join(APP, 'resources', 'icon-maskable-1024.png')).convert('RGB')
BG = mask.getpixel((0, 0))
RES = os.path.join(APP, 'android/app/src/main/res')
def rs(im, n): return im.resize((n, n), Image.LANCZOS)
def circle(im):
    n = im.size[0]; m = Image.new('L', (n * 4, n * 4), 0); ImageDraw.Draw(m).ellipse((0, 0, n * 4 - 1, n * 4 - 1), fill=255)
    out = Image.new('RGBA', (n, n), (0, 0, 0, 0)); out.paste(im, (0, 0), m.resize((n, n), Image.LANCZOS)); return out
dens = {'mdpi': 1, 'hdpi': 1.5, 'xhdpi': 2, 'xxhdpi': 3, 'xxxhdpi': 4}
for d, k in dens.items():
    dd = os.path.join(RES, 'mipmap-' + d)
    rs(full, int(48 * k)).save(os.path.join(dd, 'ic_launcher.png'))
    circle(rs(mask, int(48 * k))).save(os.path.join(dd, 'ic_launcher_round.png'))
    # 적응형 아이콘 앞면 108dp: 안전 원(지름 66dp) = maskable 안전 원(반지름 40%) → maskable 한 변 82.5dp
    n = int(108 * k); s = round(82.5 * k); fg = Image.new('RGB', (n, n), BG); fg.paste(rs(mask, s), ((n - s) // 2, (n - s) // 2))
    fg.save(os.path.join(dd, 'ic_launcher_foreground.png'))
open(os.path.join(RES, 'values/ic_launcher_background.xml'), 'w').write(
    '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#%02X%02X%02X</color>\n</resources>\n' % BG)
# 스플래시 (안드로이드 11 이하 · iOS): 배경색 + 가운데 maskable 그림 (짧은 변의 60% · 새 로고엔 글자가 있어 크게)
def splash(w, h):
    im = Image.new('RGB', (w, h), BG); s = int(min(w, h) * 0.6); im.paste(rs(mask, s), ((w - s) // 2, (h - s) // 2)); return im
for f in ['drawable/splash.png'] + ['drawable-%s-%s/splash.png' % (o, d) for o in ('port', 'land') for d in dens]:
    p = os.path.join(RES, f); w, h = Image.open(p).size; splash(w, h).save(p)
IOS = os.path.join(APP, 'ios/App/App/Assets.xcassets')
for f in os.listdir(os.path.join(IOS, 'AppIcon.appiconset')):
    if f.endswith('.png'):
        p = os.path.join(IOS, 'AppIcon.appiconset', f); n = Image.open(p).size[0]; rs(full, n).save(p)   # iOS 는 알파 없는 RGB
for f in os.listdir(os.path.join(IOS, 'Splash.imageset')):
    if f.endswith('.png'): p = os.path.join(IOS, 'Splash.imageset', f); w, h = Image.open(p).size; splash(w, h).save(p)
print('BG #%02X%02X%02X' % BG)
