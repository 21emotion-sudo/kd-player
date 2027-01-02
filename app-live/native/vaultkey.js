/* 비밀 자료함 – 휴대폰 보안 칩 열쇠 (스토어 앱 1.0.7+ · 안드로이드 Keystore / 아이폰 Secure Enclave)
   window.KDP_VKEY = null (웹·옛 앱) 또는 { available, make, wrap, unwrap, drop, list } – 모두 Promise.
   available() → true/false · make(id) → {existed, strongBox} · wrap(id, b64_32) → 잠긴 b64 · unwrap(id, 잠긴 b64) → b64_32
   drop(id) → undefined (없는 id 도 오류 없음) · list() → ['id', …]   (id = 영문·숫자 1~40자)
   실패하면 Promise 가 오류(code: BAD_ID · BAD_DATA · NO_KEY · MAKE_FAILED · WRAP_FAILED · UNWRAP_FAILED …)로 끝남 */
(function () {
  var C = window.Capacitor;
  window.KDP_VKEY = null;
  if (!C || !C.isNativePlatform || !C.isNativePlatform() || !C.isPluginAvailable || !C.isPluginAvailable('VaultKey')) return;
  /* 12-31 이 파일은 head 에서 돌아 그때의 window.Capacitor 는 브리지(native-bridge.js)가 만든 것 → registerPlugin 이 없음(@capacitor/core 는 body 끝 store.js 에서야 들어옴).
     1.0.7~1.0.19 는 여기서 TypeError 로 멈춰 KDP_VKEY 가 늘 null 이었음. 브리지가 이미 만들어 둔 C.Plugins.X(안드로이드 · 아이폰 JSExport 같은 모양)를 씀.
     ⚠ 되돌리기 금지: 이 고침 뒤에는 방 열쇠가 칩으로 옮겨지므로 옛 줄로 돌아가면 대화방이 '열쇠를 꺼내지 못했어요'로 안 열림 */
  var P = C.registerPlugin ? C.registerPlugin('VaultKey') : C.Plugins && C.Plugins.VaultKey;
  if (!P) return;
  /* 1.0.8 바이오인증(지문 · 얼굴)이 있어야만 풀리는 열쇠 – KDP_VKEY.bio (옛 앱이면 undefined) · 1.0.19 enroll() = 등록 화면 바로가기(안드로이드)
     available() → {ok, why: '' | NONE_ENROLLED | NO_HARDWARE | LOCKED | OTHER} · make(id) → {existed}  (id = 'mnb' + 16진수 32자)
     wrap(id, b64_32, {title}) → 잠긴 b64 (안드로이드는 이때도 지문 창) · unwrap(id, 잠긴, {title}) → b64_32 (부를 때마다 창)
     drop(id) · list() → [id] (창 없음) · 오류 code: CANCELED · BIO_FAILED · BIO_LOCKED · NO_KEY(새 지문·얼굴 등록으로 무효 포함) · BAD_ID · BAD_DATA · NONE_ENROLLED · NO_HARDWARE · MAKE_FAILED */
  var bio;
  if (C.isPluginAvailable('VaultBio')) {
    var B = C.registerPlugin ? C.registerPlugin('VaultBio') : C.Plugins && C.Plugins.VaultBio;
    bio = {
      available: function () { return B.available().then(function (r) { return { ok: !!(r && r.ok), why: (r && r.why) || '' }; }, function () { return { ok: false, why: 'OTHER' }; }); },
      make: function (id) { return B.make({ id: id }).then(function (r) { return { existed: !!(r && r.existed) }; }); },
      wrap: function (id, b64, o) { return B.wrap({ id: id, data: b64, opts: { title: (o && o.title) || '' } }).then(function (r) { return r.value; }); },
      unwrap: function (id, b64, o) { return B.unwrap({ id: id, data: b64, opts: { title: (o && o.title) || '' } }).then(function (r) { return r.value; }); },
      drop: function (id) { return B.drop({ id: id }).then(function () {}); },
      list: function () { return B.list().then(function (r) { return (r && r.ids) || []; }); }
    };
    /* 1.0.19 바이오인증 등록 화면 바로가기 (안드로이드만 · 받는 값 없음) → 열면 resolve · 못 열면 code NO_SCREEN.
       옛 앱·아이폰에는 enroll 이 아예 없음('enroll' in bio === false) → 웹은 단추 대신 안내 글 */
    var hasEnroll = false;
    try { (C.PluginHeaders || []).forEach(function (h) { if (h && h.name === 'VaultBio') (h.methods || []).forEach(function (m) { if (m && m.name === 'enroll') hasEnroll = true; }); }); } catch (e) { }   // 실시간 갱신으로 옛 앱(1.0.18 이하)이 이 파일을 받아도 단추가 안 나오게: 네이티브에 enroll 이 실제로 있을 때만
    if (hasEnroll && C.getPlatform && C.getPlatform() === 'android') bio.enroll = function () { return B.enroll().then(function () {}, function () { var x = new Error('NO_SCREEN'); x.code = 'NO_SCREEN'; throw x; }); };
    bio = Object.freeze(bio);
  }
  /* 12-31 관리 대조: rotate() 는 옛 열쇠 지우기와 칩 열쇠 적기가 한 저장이라, 다시 켠 뒤 칩이 못 내주면 되돌아갈 길이 없음 → 자료함이 '한 번은 옛 열쇠를 남기는' 고침을 넣을 때까지
     1.0.20(21)에서도 옮기지 않음(22). 그 고침 뒤에는 실시간 갱신으로 이 값만 21 로 낮추면 됨(unwrap 은 문을 안 봄 → 묶인 판으로 돌아가도 열림) */
  var MIN_BUILD = 27, gate = null;   /* 12-31 1.0.21 = 빌드 22 → 23 · 1.0.22 = 빌드 23 → 24 · 01-01 1.0.23 = 빌드 24 → 25 · 01-02 1.0.24 = 빌드 25 → 26 · 01-02 1.0.25 = 빌드 26 → 27 (아직 옮기지 않음 – 자료함 고침 29 뒤 실시간 갱신으로 낮춤) */
  function buildOk() {
    if (!(C.getPlatform && C.getPlatform() === 'android')) return Promise.resolve(true);
    if (!gate) gate = Promise.resolve().then(function () {
      var A = C.Plugins && C.Plugins.App; if (!A || typeof A.getInfo !== 'function') return false;
      return A.getInfo().then(function (i) { var n = parseInt(i && i.build, 10); return n >= MIN_BUILD; });
    }).catch(function () { return false; });
    return gate;
  }
  window.KDP_VKEY = Object.freeze({
    bio: bio,
    /* 12-31 방 열쇠가 칩으로 옮겨지는 것(vault.js rotate · newBk 가 available() 이 참일 때만)을 안드로이드 앱 빌드 21(1.0.20)부터로 미룸.
       1.0.19 이하 AAB 안의 vaultkey.js 는 고침 전이라(KDP_VKEY=null) 앱 판이 바뀌어 받은 웹 판이 버려지거나 bad 로 되돌아가면 옮겨진 방 열쇠를 못 꺼냄.
       unwrap · drop · list · bio 는 그대로. 빌드를 못 읽으면 false(옮기지 않음 = 지금 자리 그대로) */
    available: function () { return buildOk().then(function (ok) { return ok ? P.available().then(function (r) { return !!(r && r.value); }, function () { return false; }) : false; }); },
    make: function (id) { return P.make({ id: id }); },
    wrap: function (id, b64) { return P.wrap({ id: id, data: b64 }).then(function (r) { return r.value; }); },
    unwrap: function (id, b64) { return P.unwrap({ id: id, data: b64 }).then(function (r) { return r.value; }); },
    drop: function (id) { return P.drop({ id: id }).then(function () {}); },
    list: function () { return P.list().then(function (r) { return (r && r.ids) || []; }); }
  });
})();
