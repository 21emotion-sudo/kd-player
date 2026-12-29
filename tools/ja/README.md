# 일본어 드라마 '애니덕후 하루의 성지 여행' 제작 도구

오너 결정 (2026-12-17): "Day 8까지 다 들은 사람이 있다면 11 이후로도 하루하루 만들어 줘".
조건이 채워지면 **평일(한국 시간)마다 새 Day 하나**를 만든다. 주말에는 만들지 않는다 (영어 드라마와 같음).

## 조건 확인
- 서버 v5.10.4 이상: `GET <API>?fn=cfg` 응답의 `jm` = 관리자를 뺀 회원이 다 들은 가장 큰 Day.
  `<API>`는 관리자판 index.html의 `const API = '…'` 값.
- `jm` 이 8 이상이면 제작한다. 서버가 아직 v5.10.4 전이면 (jm 없음) 만들지 않는다.
- 회원이 처음 Day 8에 닿으면 서버가 관리자에게 메일을 한 번 보낸다.

## 하루 제작 순서 (Day N = ja/data/index.json 의 마지막 n + 1)
1. `src/eps.txt` 끝에 `@N` 블록을 쓴다. 한 줄 = `말하는 사람|일본어|가나(띄어쓰기)|한국어`.
   - 순서: `T`(제목) → `N`/대사 → `D|会話|かいわ|대화` 앞뒤 구분은 지난 Day와 같게 → `E` 오늘의 표현 3 → `W` 오늘의 단어 5.
   - 말하는 사람: haru(나) mio kenta clerk staff guide seiyu artist passer, 해설 N. 새 사람은 `tts_ja.py` VOICE와
     `assemble_ja.py` CH, `ja/index.html` COL·SIDE에 같이 넣는다.
   - 지킬 것: 실제 나라·도시·회사·작품·브랜드·사람 이름 없음, 가상 애니 『きらめき坂のソラ』·가상 동네 風見町, '韓国' 대신
     "旅行で来ました" / "海の向こうから来ました". 표현·단어는 덕질 현장에서 자주 쓰는 것부터, 앞 Day와 겹치지 않게.
2. `python3 build.py` – 가나 검사 (다른 줄은 kakasi 오독인지 보고, 소리가 틀릴 말은 `tts_ja.py` SUB에 가나로).
3. `python3 tts_ja.py N` – Gemini TTS (키는 프록시가 넣음, 코드에는 dummy). `pcm/NN/` 에 쌓임.
4. `python3 qa.py N` – 받아쓰기 비교. 0.85 아래 줄 중 일본어가 틀린 줄만 pcm 지우고 3번 다시 (W·E의 한국어 부분 오차는 무시).
5. `out` = 저장소 `ja/data` 복사본: `python3 assemble_ja.py out N` → `python3 gen_words.py out` → `ja/data`에 epNN.mp3·epNN.json·index.json·words.json 복사.
5-0. 장면 그림: `cd tools/ja/img && python3 scenes.py N` → `ja/data/img/epNN.webp` (영어 다이어리 그림체). 그림을 열어 보고 글자·여러 칸·인물 겹침이 있으면 다시. 새 인물이 나오면 `faces.py` 의 F 에 넣고 `face_<key>.webp` 도.
5-1. 일본어 단어장에 그 Day의 드라마 표현 10개 넣기: `python3 tools/ja/vocab/add_day.py N` (저장소 맨 위에서) → `ja/voc/data/vocab.json` 과 `ja/voc/audio/` 새 mp3 를 같은 커밋에.
6. 플레이어 판 올림 없이 `ja/` 만 바뀌면 main 에 올리면 끝 (공개판 자동 빌드는 관리자판 변경 때만 돎 – ja/는 그대로 서비스됨).
   커밋 메시지: `일본어 Day N: <제목>`.

## 상급 (2026-12-17~) – 3단계부터는 이름이 "중급(B2)" (아래 3단계 참고)
영어 드라마처럼 Day마다 **중급 + 상급** 두 판. 상급 = 같은 Day·같은 장면·같은 사람(그림 `img/epNN.webp` 그대로)을
원어민 속도·말투로 다시 쓴 것 (친구끼리 반말, 점원·스태프 경어, 관용구·덕질 말, 긴 문장, 줄 수 중급의 1.3배쯤).
앱은 상급도 중급과 같은 화면·같은 한글 번역 설정으로 보여 준다 (1.63.0~, 오너: "상급 다이어리도 UI 똑같이").
- 대본: `src/eps_adv.txt` (형식·블록 `@N` 은 eps.txt 와 같음). T → N/대사 → D(日記。+2줄) → E 3 → W 5.
  E·W 는 N2~N1 수준, 그 Day 중급·앞 상급 Day와 겹치지 않게, **본문(대사·N·D)에 글자 그대로** 나와야 함 (gen_words 가 예문을 찾음).
- 모든 도구는 `ADV=1` (또는 `--adv`) 로 상급: 대본 `src/eps_adv.txt`, 소리 `pcm_adv/NN/`, 결과 `<out>/adv/epNN.json·epNN.mp3·words.json`,
  `index.json` 은 `"adv": [{n,ja,ko,dur}…]` 목록만 바꿈 (중급으로 다시 만들어도 `"adv"` 는 지켜짐).
  상급 epNN.json 은 중급과 같은 모양 + `"adv":1`, `audio` 는 `adv/` 기준 이름. 상급 단어장은 `ja/data/adv/words.json` (id 앞에 `a`).
- 상급 소리는 원래 속도 (atempo 1.0, 줄 사이 0.42초). TTS 읽기 고침은 `tts_ja.py` 의 `SUB_ADV` (중급 SUB 와 따로).

### Day N 만들 때 (위 순서 1~5 를 중급 다음에 상급으로 한 번 더)
1. `src/eps_adv.txt` 끝에 `@N` (중급 `@N` 과 같은 장면·인물).
2. `ADV=1 python3 build.py` – kakasi 비교 + **furigana mismatch 0** 이어야 함 (한자 덩어리 → 가나 맞추기, 앱 후리가나와 같은 규칙).
3. `ADV=1 python3 tts_ja.py N` → `ADV=1 python3 qa.py N` (0.85 아래 줄 중 일본어가 틀린 줄만 `pcm_adv/NN/cKKK.pcm` 지우고 다시, 읽기 틀리면 SUB_ADV 에).
4. `ADV=1 python3 assemble_ja.py out N` → `ADV=1 python3 gen_words.py out` → `ja/data/adv/` 에 epNN.mp3·epNN.json·words.json, `ja/data/index.json` 복사.
5. 커밋은 중급과 같이: `일본어 Day N: <제목>` (index.json 의 eps·adv 와 그 파일들을 같은 커밋에).

## 3단계 (2026-12-19~)
오너 결정: 일본어 드라마도 영어처럼 **세 단계**. 중급(B1) = `eps` (지금까지의 중급) · 중급(B2) = `adv` (지금까지의 '상급') · 상급(C1) = `c1` (새로).
매일 새 Day 는 애니덕후(haru)·출장(trip) 둘 다 **B1 + B2 + C1** 을 만든다 (같은 Day·같은 장면·같은 사람·같은 그림 `img/epNN.webp`, 그림은 B1 때 한 번만).
- 모든 도구에 `C1=1` (또는 `--c1`) 을 붙이면 C1 (`ADV=1` 과 같이 못 씀). `SER=trip` 과는 같이 씀.
  | | 대본 | 소리 | 결과 |
  |---|---|---|---|
  | 애니덕후 B2 | `src/eps_adv.txt` | `pcm_adv/` | `ja/data/adv/` |
  | 애니덕후 C1 | `src/eps_c1.txt` | `pcm_c1/` | `ja/data/c1/` |
  | 출장 B2 | `src/eps_trip_adv.txt` | `pcm_trip_adv/` | `ja/data/trip/adv/` |
  | 출장 C1 | `src/eps_trip_c1.txt` | `pcm_trip_c1/` | `ja/data/trip/c1/` |
- C1 epNN.json 은 B1·B2 와 같은 모양 + `"c1":1` (`adv` 키 없음), `audio` 는 `c1/` 기준 이름 (`ep01.mp3`).
  `index.json` 은 C1 로 만들면 `"c1": [{n,ja,ko,dur}…]` 목록만 바뀜 (B1 로 다시 만들어도 `adv`·`c1` 이 지켜지고, B2 로 만들어도 `c1` 이 지켜짐).
- C1 단어장 `…/c1/words.json` (id 앞 `c`, 제목 '상급(C1) 표현·단어장'). B2 단어장 제목은 '중급(B2) 표현·단어장'.
- C1 소리는 B2 처럼 원래 속도 (atempo 1.0, 줄 사이 0.42초). 읽기 고침: 애니덕후 C1 = `tts_ja.py` 의 `SUB_C1`, 출장 B2·C1 = `SUB_TRIP_HI`. QA 결과 `qa_c1_N.json` · `qa_trip_c1_N.json`.
- 순서 (Day N, C1): `src/eps_c1.txt` 에 `@N` → `C1=1 python3 build.py` (furigana mismatch 0) → `C1=1 python3 tts_ja.py N` → `C1=1 python3 qa.py N`
  → `C1=1 python3 assemble_ja.py ../../ja/data N` → `C1=1 python3 gen_words.py ../../ja/data`. 출장은 앞에 `SER=trip`.
- **C1 쓰기 규칙**: JLPT N1 / 원어민에 가까운 말. 더 넓은 어휘, 관용구·사자성어(자연스러운 곳에), 출장은 섬세한 경어
  (クッション言葉 '恐れ入りますが'·'差し支えなければ', 謙譲語Ⅱ '申します·参ります·いたします', 비즈니스 관용 표현), 接続表現으로 이은 긴 문장,
  N 줄에 속마음(내적 독백). 줄 수는 B1 의 1.5~1.6배. E 3·W 5 는 N1 수준, **본문에 글자 그대로**, 그 Day 의 B1·B2 와 앞 C1 Day 와 겹치지 않게. D(日記) 는 다른 판과 같게.
- **출장 B2 쓰기 규칙**: 애니덕후 B2 와 같음 (원어민 속도·자연스러운 말, 줄 수 B1 의 1.3배, E·W N2~N1). 거래처에는 丁寧語·尊敬語·謙譲語,
  早瀬くん 과는 친해진 뒤에만 반말.
- 커밋은 그 Day 의 index.json 과 B1·B2·C1 파일을 같이 (`일본어 Day N: <제목>`).

## 스토어 앱
스토어 앱은 빌드할 때 ja/data를 앱 안에 넣지만, 1.61.4 스토어 빌드부터는 먼저 공개판 `ja/data/`에서 받고(5초 제한) 실패하면 앱 안 파일을 쓴다.
소리도 JSON을 받은 곳에서 받는다.
- **index.json에 새 Day를 넣을 때는 그 Day의 epNN.json·epNN.mp3, 바뀐 words.json을 같은 커밋에 함께 올린다.** 앱은 index를 보고 그 Day를 공개판에서 받기 때문이다.
- 앱이 기대는 ja/index.html 문장 3개 (바꾸면 앱출시 세션에 알린다, 각 1번):
  - `async function getJSON(u) { const r = await fetch(u, { cache: 'no-cache' }); if (!r.ok) throw new Error(r.status); return r.json(); }`
  - ``au.src = `data/${EP.audio}`;``
  - `const u = new URL('data/' + file, location.href).href;`

## 일본어 단어장 (ja/voc/, 2026-12-17~)
영어 단어장과 같은 앱(vocab-src)의 일본어판 – `cd vocab-src && npm run ja` 로 만들어 `ja/voc/` 에 넣음 (data/·audio/ 는 그대로 둠).
- 단어: 평일마다 20개 (자주 쓰는 순 5,000개) + 그날 드라마 Day의 표현 10개. 구독자 전용 (무료 회원 잠금, 말앤말이 'kdj.acc' 로 상태를 넘김).
- 자료 만들기 (한 번, `tools/ja/vocab/`): `pick.py SRC` (JLPT csv – open-anki-jlpt-decks, MIT · 원자료 tanos.co.uk CC BY) → `enrich.py` (Gemini: 뜻·품사·예문)
  → `kd.py ../../../ja/data` (Day마다 10개) → `build.py` → `cp out/vocab.json ../../../ja/voc/data/` → `audio.py out/tts.json ../../../ja/voc/audio` → `qa_audio.py out/tts.json ../../../ja/voc/audio 40`.
- out/ 은 커밋하지 않음 (.gitignore). 매일 새 Day는 위 5-1 (add_day.py) 만.
- 일본어 단어 자료는 영어와 달리 공개 저장소(ja/voc/data)에 있음 – 잠금은 화면에서만.

## 스토어 빌드가 기대는 관리자판 index.html 문장 (각 1번 · 바꾸면 앱출시 세션에 알림, 2026-12-17)
- `LIB = lib; await DB.put('kv', 'lib', lib);` (추가 분야 요금을 me.price 에서 뺌)
- `? '../vocab/' : 'vocab/', location.href)` · `? '../ja/voc/' : 'ja/voc/', location.href)` · `? '../ja/' : 'ja/', location.href)` (앱에서는 '…/index.html' 로 바꿈 – 앱 파일 서버가 폴더 주소를 맨 위 index.html 로 돌려보내기 때문)
- 새로 iframe·새 창으로 여는 앱 안 주소는 폴더 말고 `…/index.html` 까지 쓸 것.
- `const jaUrl = p => new URL('data/' + p, JA_URL).href;` (1번) + 일본어 Day 파일은 `fetch(jaUrl(` 형태로만 읽기 (지금 3곳: json·mp3·그림). 스토어 빌드는 이것을 jaFetch(공개판 ja/data 먼저, 6초·실패 시 앱 안 파일)로 바꿈. 다른 방식으로 읽게 되면 앱출시 세션에 알림 (1.62.0~)

## 이야기(역할)가 여럿 (2026-12-17~, 앱 2.3.12)
오너: "일본어도 역할 바꾸기 넣어줘 영어와 똑같이 · 역할도 하나 더 만들어줘". 앱 설정 '내 역할 선택'에서 이야기를 고른다.
- `''` = 애니덕후 하루 (지금까지 그대로: `src/eps.txt` · `pcm/` · `ja/data/`)
- `trip` = **첫 일본 출장 · 다온** (회사원인 내가 일본 거래처로 첫 출장 – 택시·호텔, 명함 교환, 제품 설명 회의, 공장 견학, 이자카야 환영회 …)
  - 대본 `src/eps_trip.txt` · 소리 `pcm_trip/` · 결과 `ja/data/trip/` (index.json · epNN.json·mp3 · words.json · img/epNN.webp · img/face_<key>.webp)
  - 인물: daon(나, 다온) mori(森川さん, 거래처 담당) takagi(高木課長) hayase(早瀬くん, 기술부) driver front uketsuke tenin
  - 가상: 내 회사 ミノリ電子 · 거래처 白波工業 · 도시 白波市. 실제 회사·도시·사람 이름 없음.
- 모든 도구에 `SER=trip` 을 붙이면 그 이야기로 돈다 (`ADV=1` 과 같이 쓸 수 있음 → `src/eps_trip_adv.txt` · `pcm_trip_adv/` · `ja/data/trip/adv/`):
  `SER=trip python3 build.py` → `SER=trip python3 tts_ja.py N` → `SER=trip python3 qa.py N` → `SER=trip python3 assemble_ja.py ../../ja/data N` → `SER=trip python3 gen_words.py ../../ja/data`
  → 그림 `cd img && python3 trip.py N` (인물 설정 `cast_trip.png`, 얼굴 `python3 trip.py faces`)
- 출장 이야기의 단어장(ja/voc) 연결(add_day.py)은 아직 안 함 – 애니덕후 Day 번호와 겹치기 때문. 단어장에 넣으려면 add_day.py 에 이야기 구분부터.
- 새 이야기를 더하려면: `assemble_ja.py` SERIES · CH, `tts_ja.py` VOICE, 앱 `JA_SER` (관리자판 index.html) 에 한 줄씩. 처음 화면 그림은 `img/ui/role/<pic>.webp`.
- 앱 기기 저장: 이야기마다 따로 (kv·files 키 앞에 `trip|`, 들은 기록 'kdj' ↔ 'kdj@haru'·'kdj@trip'). 서버 진도(jaProg)는 2.3.14·서버 5.13.0부터 이야기마다 (s=trip → 출장, Y열 "h n 날짜; t n 날짜", cfg jm·jt).
- 스토어 빌드: 일본어 파일은 여전히 `fetch(jaUrl(` 3곳으로만 읽음 – 경로 앞에 `jaSD()` (예: 'trip/') 가 붙음. 앱 안에 넣는 ja/data 에 trip/ 도 같이.
