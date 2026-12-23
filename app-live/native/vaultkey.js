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
  window.KDP_VKEY = Object.freeze({
    available: function () { return P.available().then(function (r) { return !!(r && r.value); }, function () { return false; }); },
    make: function (id) { return P.make({ id: id }); },
    wrap: function (id, b64) { return P.wrap({ id: id, data: b64 }).then(function (r) { return r.value; }); },
    unwrap: function (id, b64) { return P.unwrap({ id: id, data: b64 }).then(function (r) { return r.value; }); },
    drop: function (id) { return P.drop({ id: id }).then(function () {}); },
    list: function () { return P.list().then(function (r) { return (r && r.ids) || []; }); }
  });
})();
