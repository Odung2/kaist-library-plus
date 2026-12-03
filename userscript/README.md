# KAIST Library Plus — 유저스크립트판 (폰용)

크롬 확장과 같은 앱을 **아이폰 Safari**와 **안드로이드 Firefox**에서 쓰는 버전. 무료, 심사 없음.
검색·둘러보기·내 서재·협업공간 예약(시간표, 참석자 검색, 내 예약·취소)이 확장과 똑같이 동작.

## 설치

설치 주소 (이 주소만 사용):
https://gist.githubusercontent.com/Odung2/c6057f2f36aaf7b2d8a7915686df1a85/raw/kaist-library-plus.user.js

배포는 비밀 Gist(https://gist.github.com/Odung2/c6057f2f36aaf7b2d8a7915686df1a85)에 올림. 새 버전은 아래처럼 빌드해서 같은 Gist의 두 파일을 바꾸면 매니저가 자동 업데이트함:

```bash
KLP_UPDATE_BASE=https://gist.githubusercontent.com/Odung2/c6057f2f36aaf7b2d8a7915686df1a85/raw node userscript/build.mjs
gh gist edit c6057f2f36aaf7b2d8a7915686df1a85 -f kaist-library-plus.user.js dist/kaist-library-plus.user.js
gh gist edit c6057f2f36aaf7b2d8a7915686df1a85 -f kaist-library-plus.meta.js dist/kaist-library-plus.meta.js
```

버전은 `manifest.json`의 `version`을 따라감. 올리기 전에 버전을 올려야 매니저가 새 버전으로 알아봄.

### 아이폰 (Safari)

1. App Store에서 **Userscripts** 설치 (무료 오픈소스, 개발자 Justin Wasack, iOS 15.1 이상)
2. 설정 → 앱 → Safari → 확장 프로그램 → **Userscripts** 켜기
   - 웹사이트 권한은 `library.kaist.ac.kr`, `libit.kaist.ac.kr`, `wfrd.kaist.ac.kr` 세 곳만 허용해도 됨
3. Safari로 설치 주소 열기 → 주소창 왼쪽 확장 아이콘 → **Userscripts** → 설치(Install)
4. `https://library.kaist.ac.kr/main.do?klp=1` 열기 → 앱 화면이 뜨면 끝
   - 처음 열 때 Userscripts가 이 사이트에 접근해도 되는지 물으면 허용
5. (선택) 공유 → **홈 화면에 추가**로 앱처럼 쓰기
   - "웹 앱으로 열기" 옵션이 보이면 **끄기**. 켜져 있으면 Safari 확장이 돌지 않아 원래 도서관 화면이 뜸

### 안드로이드 (Firefox)

1. Play 스토어에서 **Firefox** 설치
2. Firefox 메뉴 → 확장 기능 → **Violentmonkey** 추가 (Tampermonkey도 됨)
3. Firefox로 설치 주소 열기 → 설치
4. `https://library.kaist.ac.kr/main.do?klp=1` 열기

안드로이드는 크롬 확장을 그대로 설치할 수 있는 Lemur 브라우저를 써도 됨.

### PC

크롬 확장을 쓰면 됨. Tampermonkey·Violentmonkey가 있으면 이 스크립트도 그대로 동작.

## 쓰는 법

- 앱 주소: `https://library.kaist.ac.kr/main.do?klp=1`
- 도서관 사이트의 다른 페이지에서는 오른쪽 아래 **Library Plus** 버튼으로 앱을 열 수 있음
- 로그인: 앱의 "로그인" → 새 탭에서 KAIST 통합 로그인 → 앱 탭으로 돌아오면 반영. 비밀번호는 앱을 거치지 않음
- 협업공간 시간표가 안 뜨면 시간표 아래 "Clicker 화면으로 열기"로 원래 예약 시스템에서 예약 가능

## 업데이트

새 버전이 올라오면 유저스크립트 매니저가 확인해서 업데이트함 (Userscripts는 확장 팝업의 업데이트 화면).
안 되면 설치 주소를 다시 열어 덮어쓰기.

## 동작 방식과 보안

- **도서관 페이지를 껍데기로 사용**: `main.do?klp=1`을 열면 도서관 페이지의 자체 스크립트는 실행되지 않게 막고(CSP), 그 자리에 앱을 그림.
  주소가 도서관 사이트 그대로라 앱의 요청은 도서관 화면이 보내는 것과 같은 요청.
- **협업공간**: 화면 뒤 숨은 프레임에서 도서관의 "협업공간 예약" 버튼과 같은 방식으로 Clicker에 들어가고,
  거기서 Clicker의 원래 요청(시간표, 예약, 참석자 검색, 내 예약·취소)을 대신 실행함.
  프레임은 알림창과 앱 화면 이동이 막힌 sandbox이고, 메시지는 도서관 페이지 ↔ Clicker 프레임 사이에서만 주고받음(출처 확인).
- **서버 없음**: 개발자를 포함해 누구에게도 데이터를 보내지 않음. 관심 도서·최근 검색어는 유저스크립트 매니저 저장소에만 둠.
- **권한 최소화**: `library.kaist.ac.kr`, `libit.kaist.ac.kr/Clicker`, `wfrd.kaist.ac.kr`에서만 실행.
  다른 사이트로 요청하는 권한(`GM.xmlHttpRequest` 등)은 없음. `wfrd`(학교 방화벽 안내 페이지)는 차단 문구만 읽음.
- 크롬 웹스토어와 달리 업데이트 심사가 없음. 설치는 공식 주소에서만 하고, 다른 곳에서 받은 수정본은 쓰지 말 것.

## 빌드 (개발자용)

```bash
node userscript/build.mjs
```

→ `dist/kaist-library-plus.user.js`, `dist/kaist-library-plus.meta.js`. 의존성 없음.
자동 업데이트 주소를 넣으려면 올릴 곳의 주소(파일명 앞부분)를 지정:

```bash
KLP_UPDATE_BASE=https://example.com/path node userscript/build.mjs
```

직접 찍은 방 사진(`app/img/rooms`, 약 2.4MB)은 스크립트에 넣지 않음. 사진 없이도 동작하고(Clicker에 사진이 있는 방은 그 사진을 씀),
사진을 같이 쓰려면 `app/` 폴더 사본을 올린 곳의 `app/js/` 주소를 `KLP_ASSET_BASE`로 지정.

| 파일 | 역할 |
|---|---|
| `userscript/main.js` | 진입점. 페이지에 따라 앱 띄우기 / Clicker 런처 / Clicker 프레임 연결 / 방화벽 안내 전달 |
| `userscript/platform.js` | `app/js/platform.js` 자리에 들어가는 유저스크립트용 구현 (숨은 프레임 연결, 버전) |
| `userscript/build.mjs` | 앱 모듈(`app/js/*`), `ui.css`, `app/app.css`, `launch.js`를 한 파일로 묶기 |

앱 코드는 확장과 같은 파일을 씀. 확장 전용 기능은 `app/js/platform.js`(확장)와 `userscript/platform.js`(유저스크립트)로 나뉨.
