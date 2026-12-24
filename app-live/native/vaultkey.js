/* 비밀 자료함 – 휴대폰 보안 칩 열쇠 (스토어 앱 1.0.7+ · 안드로이드 Keystore / 아이폰 Secure Enclave)
   window.KDP_VKEY = null (웹·옛 앱) 또는 { available, make, wrap, unwrap, drop, list } – 모두 Promise.
   available() → true/false · make(id) → {existed, strongBox} · wrap(id, b64_32) → 잠긴 b64 · unwrap(id, 잠긴 b64) → b64_32
   drop(id) → undefined (없는 id 도 오류 없음) · list() → ['id', …]   (id = 영문·숫자 1~40자)
   실패하면 Promise 가 오류(code: BAD_ID · BAD_DATA · NO_KEY · MAKE_FAILED · WRAP_FAILED · UNWRAP_FAILED …)로 끝남 */
(function () {
  var C = window.Capacitor;
  window.KDP_VKEY = null;
  if (!C || !C.isNativePlatform || !C.isNativePlatform() || !C.isPluginAvailable || !C.isPluginAvailable('VaultKey')) return;
  var P = C.registerPlugin('VaultKey');
  /* 1.0.8 지문·얼굴이 있어야만 풀리는 열쇠 – KDP_VKEY.bio (옛 앱이면 undefined)
     available() → {ok, why: '' | NONE_ENROLLED | NO_HARDWARE | LOCKED | OTHER} · make(id) → {existed}  (id = 'mnb' + 16진수 32자)
     wrap(id, b64_32, {title}) → 잠긴 b64 (안드로이드는 이때도 지문 창) · unwrap(id, 잠긴, {title}) → b64_32 (부를 때마다 창)
     drop(id) · list() → [id] (창 없음) · 오류 code: CANCELED · BIO_FAILED · BIO_LOCKED · NO_KEY(새 지문·얼굴 등록으로 무효 포함) · BAD_ID · BAD_DATA · NONE_ENROLLED · NO_HARDWARE · MAKE_FAILED */
  var bio;
  if (C.isPluginAvailable('VaultBio')) {
    var B = C.registerPlugin('VaultBio');
    bio = Object.freeze({
      available: function () { return B.available().then(function (r) { return { ok: !!(r && r.ok), why: (r && r.why) || '' }; }, function () { return { ok: false, why: 'OTHER' }; }); },
      make: function (id) { return B.make({ id: id }).then(function (r) { return { existed: !!(r && r.existed) }; }); },
      wrap: function (id, b64, o) { return B.wrap({ id: id, data: b64, opts: { title: (o && o.title) || '' } }).then(function (r) { return r.value; }); },
      unwrap: function (id, b64, o) { return B.unwrap({ id: id, data: b64, opts: { title: (o && o.title) || '' } }).then(function (r) { return r.value; }); },
      drop: function (id) { return B.drop({ id: id }).then(function () {}); },
      list: function () { return B.list().then(function (r) { return (r && r.ids) || []; }); }
    });
  }
  window.KDP_VKEY = Object.freeze({
    bio: bio,
    available: function () { return P.available().then(function (r) { return !!(r && r.value); }, function () { return false; }); },
    make: function (id) { return P.make({ id: id }); },
    wrap: function (id, b64) { return P.wrap({ id: id, data: b64 }).then(function (r) { return r.value; }); },
    unwrap: function (id, b64) { return P.unwrap({ id: id, data: b64 }).then(function (r) { return r.value; }); },
    drop: function (id) { return P.drop({ id: id }).then(function () {}); },
    list: function () { return P.list().then(function (r) { return (r && r.ids) || []; }); }
  });
})();
