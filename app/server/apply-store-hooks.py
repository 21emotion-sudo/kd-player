#!/usr/bin/env python3
"""Code.gs (v5.0 ~ v5.8.0 확인, v5.8.0 = 17줄)에 스토어 앱용 연결 줄을 넣습니다. 넣은 줄에는 모두 '// [store]' 표시가 붙습니다.

  python3 apply-store-hooks.py Code.gs > Code_store.gs

이미 들어가 있으면 그대로 두고, 기준 문장을 못 찾으면 멈춥니다 (서버가 크게 바뀐 경우 → 손으로 넣기).
"""
import re
import sys

src = open(sys.argv[1], encoding='utf-8').read()
if '// [store]' in src:
    sys.stdout.write(src)
    sys.exit(0)

HOOKS = [
    # 1. RevenueCat 웹훅은 POST ?fn=rc
    ("function doPost(e) {\n",
     "function doPost(e) {\n  if (e && e.parameter && e.parameter.fn === 'rc') return rcHook_(e);   // [store]\n"),
    # 1b. 앱에서 온 요청은 잠금 안내 문구를 앱용으로
    ("function api_(p) {\n",
     "function api_(p) {\n  if (+p.app) storeAppMode_();   // [store]\n"),
    # 3. 앱 표시(app=1) + 심사용 계정
    ("    if (p.type === 'google') return loginGoogle_(String(p.cred || ''), extra);\n",
     "    if (+p.app) extra.app = 1;   // [store]\n"
     "    if (p.type === 'code') { var rv = reviewLogin_(p); if (rv) return rv; }   // [store]\n"
     "    if (p.type === 'google') return loginGoogle_(String(p.cred || ''), extra);\n"),
    # 4. 앱에서 온 사람은 승인 없이
    ("function enter_(email, extra) {\n",
     "function enter_(email, extra) {\n  if (extra && extra.app) return appEnter_(email, extra);   // [store]\n"),
    # 5. 후원 잔 수 · 계정 삭제 (v5.8.0부터 ai 뒤에 talk·say·conv 가 붙어서 'unknown fn' 줄 바로 앞에 넣음)
    ("\n  throw new Error('unknown fn');",
     "\n  if (p.fn === 'store') return store_(email);   // [store]\n"
     "  if (p.fn === 'storeSync') return rcSync_(email);   // [store]\n"
     "  if (p.fn === 'delAcct') return delAcct_(email);   // [store]\n"
     "  if (p.fn === 'adReward') return adReward_(email, me, p);   // [store] 보상형 광고\n"
     "  throw new Error('unknown fn');"),
    # 6. 명단 Q열(커피 응원)을 읽음
    ("hero: String(v[i][14] || '').trim(), nd: parseInt(v[i][15], 10) || 0 };",
     "hero: String(v[i][14] || '').trim(), nd: parseInt(v[i][15], 10) || 0, tips: parseInt(v[i][16], 10) || 0 };   // [store] tips"),
    # 7. 앱에 잔 수를 알려 줌
    ("  return { email: email, paid: paid,",
     "  return { tips: r.tips || 0,   // [store] tips\n    email: email, paid: paid,"),
]

# 2. 서버가 스토어 기능을 안다는 표시 (버전 숫자는 무엇이든)
CFG = re.compile(r"(if \(p\.fn === 'cfg'\) return \{ auth: true, gid: prop_\('GOOGLE_CLIENT_ID'\) \|\| '', v: '?[\d.]+'?(?:, [^;{}]*?)?) \};")   # v5.9.3+: 뒤에 ai: … 같은 칸이 붙어도 됨
if len(CFG.findall(src)) != 1:
    sys.exit('cfg 줄을 찾지 못함')
src = CFG.sub(lambda m: m.group(1) + ", store: 1 };   // [store] store: 1", src)

# 8. 앱에서는 로그인 거절 문구에도 '관리자에게 문의' 대신 앱용 문구 (whyNot_ 이 있는 서버만)
WHY = "function whyNot_(email, st) {\n"
if src.count(WHY) == 1:
    src = src.replace(WHY, WHY + "  if (STORE_APP_) return storeWhyNot_(email, st);   // [store]\n")

# 9. v5.7.0+: '내 이름으로 듣기'(named)는 스토어 무료 체험 중에도 막음 (결정 9: 무료 체험 제외) – named 줄이 있는 서버만
NAMED = re.compile(r"^(  var named = [^\n]*;[^\n]*\n)", re.M)
if len(NAMED.findall(src)) == 1:
    src = NAMED.sub(lambda m: m.group(1) + "  if (named && pl !== 'comp' && email !== OWNER && storeTrial_(email)) named = false;   // [store] 스토어 무료 체험 중 제외\n", src)

# 10. v5.8.0+: 스토어 무료 체험 중에는 AI 회화·드라마 목소리·내 대화를 막음 (오너 결정 2026-12-15 "체험중에는 막아줘") – talk 이 있는 서버만
ENDED = re.compile(r"^(  if \(me\.ended && /\^\([^)]*\btalk\b[^)]*\)\$/\.test\(p\.fn\)\) throw new Error\(me\.endText\);[^\n]*\n)", re.M)
if len(ENDED.findall(src)) == 1:
    src = ENDED.sub(lambda m: m.group(1) + "  if (/^(talk|say|conv)$/.test(p.fn) && me.plan !== 'comp' && email !== OWNER && storeTrial_(email)) throw new Error(STORE_TRIAL_NO);   // [store] 스토어 무료 체험 중 제외\n", src)

# 11. v5.5.9+: 보상형 광고로 연 지난 Day 하나 (무료 회원, 24시간) – 무료 회원(liteLib_)이 있는 서버만
LITEOK = "  var ok = function (f) { var d = fileDay_(f.name); return !d || d === best; };\n"
LITETHROW = "    if (dl && dl !== liteDay_(me)) throw new Error("
if src.count(LITEOK) == 1 and src.count(LITETHROW) == 1:
    src = src.replace(LITEOK, LITEOK + "  var adD = storeAdDay_(me.email); me.adDay = adD && adD < best ? adD : 0; if (me.adDay) ok = (function (o) { return function (f) { return o(f) || fileDay_(f.name) === adD; }; })(ok);   // [store] 보상형 광고\n")
    src = src.replace(LITETHROW, "    if (dl && dl === storeAdDay_(me.email)) return;   // [store] 보상형 광고로 연 Day\n" + LITETHROW)

for old, new in HOOKS:
    n = src.count(old)
    if n != 1:
        sys.exit('기준 문장을 %d번 찾음 (1번이어야 함): %r' % (n, old[:80]))
    src = src.replace(old, new)

sys.stdout.write(src)
