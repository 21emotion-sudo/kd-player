/* 휴대폰 음성 인식 (오너 12-21 ②: 스픽처럼 빠르게 – 말하는 동안 글자가 뜨고, 끝나면 글만 서버로).
   앱(네이티브 Stt 플러그인이 있는 판, 1.0.3~)에서만 window.SpeechRecognition 을 휴대폰 음성 인식으로 채움.
   웹 코드(AI 대화 tkMic · 따라 말하기 rd)는 원래 SpeechRecognition 을 쓰는 길이 있어 그대로 탐.
   녹음을 서버로 보내는 길(tkVOn – 말이 끝나고 1.5초 기다린 뒤 녹음 전체를 올림)은 앱에서 끔.
   플러그인이 없는 옛 앱판·웹에서는 아무것도 하지 않음 (실시간 갱신으로 받아도 안전). index.html 의 head 맨 끝에서 먼저 읽힘. */
(function () {
  var C = window.Capacitor;
  if (!C || !C.isNativePlatform || !C.isNativePlatform() || !C.isPluginAvailable || !C.isPluginAvailable('Stt')) return;
  var Stt = C.registerPlugin('Stt'), cur = null;

  function list(text, fin) {   // SpeechRecognitionResultList 흉내: e.results[i][0].transcript · isFinal
    var r = [{ transcript: text, confidence: 1 }]; r.isFinal = fin; r.item = function (i) { return r[i]; };
    var l = [r]; l.item = function (i) { return l[i]; }; return l;
  }
  function fire(rec, name, ev) { try { var f = rec['on' + name]; if (typeof f === 'function') f.call(rec, ev); } catch (e) { setTimeout(function () { throw e; }); } }

  Stt.addListener('stt', function (d) {
    var r = cur; if (!r || !d) return;
    if (d.type === 'start') { if (!r._started) { r._started = true; fire(r, 'start', {}); fire(r, 'audiostart', {}); } }
    else if (d.type === 'speech') fire(r, 'speechstart', {});
    else if (d.type === 'partial') { if (r.interimResults) fire(r, 'result', { results: list(d.text || '', false), resultIndex: 0 }); }
    else if (d.type === 'final') fire(r, 'result', { results: list(d.text || '', true), resultIndex: 0 });
    else if (d.type === 'error') fire(r, 'error', { error: d.error || 'aborted' });
    else if (d.type === 'end') { cur = null; fire(r, 'end', {}); }
  });

  function Rec() { this.lang = 'en-US'; this.interimResults = false; this.continuous = false; this.maxAlternatives = 1; }
  Rec.prototype.start = function () {
    var self = this;
    // 2.9.59 빠른 대화(TK.live) 중에는 웹이 마이크를 직접 씀 → 휴대폰 음성 인식은 켜지 않음 (마이크 겹침 방지)
    if (typeof TK !== 'undefined' && TK && TK.live) { setTimeout(function () { fire(self, 'error', { error: 'aborted' }); fire(self, 'end', {}); }, 0); return; }
    if (cur && cur !== this) { var old = cur; cur = null; fire(old, 'end', {}); }
    cur = this; this._started = false;
    Stt.start({ lang: this.lang || 'en-US' }).catch(function (e) {
      if (cur !== self) return; cur = null;
      fire(self, 'error', { error: (e && e.code) || 'not-allowed' }); fire(self, 'end', {});
    });
  };
  Rec.prototype.stop = function () { if (cur === this) Stt.stop(); };
  Rec.prototype.abort = function () { if (cur === this) Stt.abort(); };
  Rec.prototype.addEventListener = function (n, f) { this['on' + n] = f; };

  window.SpeechRecognition = window.webkitSpeechRecognition = Rec;
  window.KDP_STT = 1;
  // 녹음을 서버로 올리는 길 끄기 – 웹 스크립트가 tkVOn 을 만든 뒤에 바꿈
  document.addEventListener('DOMContentLoaded', function () { if (typeof window.tkVOn === 'function') window.tkVOn = function () { return false; }; });
})();
