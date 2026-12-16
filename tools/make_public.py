#!/usr/bin/env python3
"""Public player = the owner build (me-d68b88c2) minus the owner-only parts.
   Removes: the AI access-code prompt (kdp.k) and the admin panel. (v1.15: server 'ask' stays – the server limits it per plan.)
   Keeps: "Claude 앱에서 묻기" (the user's own Claude) and the optional own-Gemini-key box (key stays on the user's phone).
   Usage: python3 tools/make_public.py .   (from the repo; the guide workflow runs it on every push)   (writes <repo>/index.html, sw.js, version.json from the owner build)"""
import sys, re, pathlib, shutil
R = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else '.'); O = R / 'me-d68b88c2'
s = (O / 'index.html').read_text(encoding='utf-8')
def sub1(a, b, label, count=1):
    global s
    n = s.count(a)
    if n != count: raise SystemExit(f'{label}: {n}')
    s = s.replace(a, b)
# 1. no server-side AI (owner's key) and no access-code prompt
# (v1.15: the server 'ask' route stays – subscribers get AI questions from the server, the key never leaves it)
i = s.index('/* owner lock:'); j = s.index('async function gs1(fn, ...args) {')
s = s[:i] + 'async function gs(fn, ...args) { return gs1(fn, ...args); }\n' + s[j:]
sub1("    const k = localStorage.getItem('kdp.k'); if (k) q.set('k', k);\n", '', 'kdp.k')
sub1("/* the owner's own Gemini key, kept only on this phone; the app asks Gemini directly (without one: the server, see askAI) */",
     "/* optional: the user's OWN Gemini key, kept only on this phone; the app asks Gemini directly (without one: the server's daily share, see askAI) */", 'comment')
sub1('앱 안에서 바로 답을 받으려면 Gemini 키가 필요해요.', '앱 안에서 바로 답을 받으려면 <b>본인</b> Gemini 키가 필요해요 (무료로 만들 수 있어요). 키가 없어도 "Claude 앱에서 묻기"는 됩니다.', 'nokey')
s, nk = re.subn(r'<div class="lb">(AI [^<·]*?) · Gemini API 키 <span id="akKeySt"></span></div>', r'<div class="lb">\1 · 내 Gemini API 키 (선택) <span id="akKeySt"></span></div>', s)
if nk != 1: raise SystemExit(f'keylabel: {nk}')
# 1b. no 구독자 관리 (owner's roster tool): every /* admin:start */…/* admin:end */ and <!-- admin:start -->…<!-- admin:end --> block
s, na = re.subn(r"/\* admin:start.*?/\* admin:end \*/\n?", '', s, flags=re.S)
s, nh = re.subn(r"[ \t]*<!-- admin:start -->.*?<!-- admin:end -->\n?", '', s, flags=re.S)
if na < 4 or nh < 1: raise SystemExit(f'admin blocks: js/css {na}, html {nh}')
# 2. public defaults: office mode off (owner's personal preference)
sub1("wake: true, office: true, me: 'Joe'", "wake: true, office: false, me: 'Joe'", 'office')
for bad in ['kdp.k', 'ASK_CODE', 'owner lock', 'adminSet', 'admSet', 'admin:']:
    if bad in s: raise SystemExit('left over: ' + bad)
(R / 'index.html').write_text(s, encoding='utf-8')
shutil.copy(O / 'sw.js', R / 'sw.js')            # PFX-aware: does not wipe the owner build's cache
shutil.copy(O / 'version.json', R / 'version.json')
if (O / 'img').is_dir(): shutil.copytree(O / 'img', R / 'img', dirs_exist_ok=True)
if (O / 'fonts').is_dir(): shutil.copytree(O / 'fonts', R / 'fonts', dirs_exist_ok=True)   # 1.50.0: 앱에 넣은 글꼴 (OFL)   # 1.32.0: 시작 화면 그림 · 대화 상대 얼굴
print('public build written from owner build', re.search(r"const VER = '([\d.]+)'", s).group(1))
