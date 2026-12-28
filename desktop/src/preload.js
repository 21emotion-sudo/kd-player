// 화면에 알려 주는 것은 '데스크탑 앱'이라는 표 하나뿐입니다. 컴퓨터를 만지는 기능은 넘기지 않습니다.
const { contextBridge } = require('electron');
if (/^https?:$/.test(location.protocol)) {
  contextBridge.exposeInMainWorld('KDP_DESKTOP', Object.freeze({ v: '0.1.0', os: process.platform }));
  // 크롬의 받아쓰기는 이 앱에서 동작하지 않음(구글 열쇠가 없음) → 없는 것으로 보여야 화면이 '녹음해서 보내기'로 넘어감
  contextBridge.executeInMainWorld({ func: () => { for (const k of ['SpeechRecognition', 'webkitSpeechRecognition']) try { Object.defineProperty(window, k, { value: undefined, configurable: true, writable: true }); } catch (e) { } } });
}
