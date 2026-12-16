import base64, json, sys, urllib.request, time
M = 'gemini-3.1-flash-image'
def b64(p): return base64.b64encode(open(p,'rb').read()).decode()
def gen(prompt, refs, out, aspect='16:9'):
    parts = [{'inlineData': {'mimeType': 'image/png', 'data': b64(r)}} for r in refs] + [{'text': prompt}]
    body = {'contents': [{'role': 'user', 'parts': parts}], 'generationConfig': {'responseModalities': ['IMAGE'], 'imageConfig': {'aspectRatio': aspect}}}
    for a in range(4):
        try:
            req = urllib.request.Request(f'https://generativelanguage.googleapis.com/v1beta/models/{M}:generateContent', data=json.dumps(body).encode(), headers={'Content-Type': 'application/json', 'x-goog-api-key': 'dummy'})
            with urllib.request.urlopen(req, timeout=240) as r: d = json.load(r)
            for p in d['candidates'][0]['content']['parts']:
                if 'inlineData' in p: open(out, 'wb').write(base64.b64decode(p['inlineData']['data'])); return out
            print('no image', str(d)[:200])
        except Exception as e: print('err', e, getattr(e, 'read', lambda: b'')()[:200]); time.sleep(5)
STYLE = ("Same art style as the first reference image: cute chibi webtoon illustration, thick dark-brown outlines, flat soft pastel colors, "
         "big round heads, simple dot eyes, pink cheeks, warm beige palette, clean background. No text, no letters, no logos, no real brands.")
if __name__ == '__main__':
    gen(STYLE + " Character design sheet on a plain cream background, three characters standing side by side, full body, front view: "
        "LEFT: Haru – exactly like the second reference image (Korean young woman, long straight black hair, pink hoodie, jeans, green camera on a strap, tote bag with pins). "
        "MIDDLE: Mio – cheerful Japanese young woman, short bob light-brown hair with a small star hair clip, yellow cardigan over white shirt, navy skirt, a small round character keyholder hanging from her bag. "
        "RIGHT: Kenta – friendly Japanese young man, messy short black hair, round glasses, green parka, backpack full of badges.",
        ['ref_scene.png', 'haru_f.png'], 'cast.png', '16:9')
