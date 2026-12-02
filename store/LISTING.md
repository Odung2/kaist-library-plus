# Chrome 웹 스토어 등록 자료

Chrome 웹 스토어 개발자 대시보드(https://chrome.google.com/webstore/devconsole)에 그대로 붙여 넣을 수 있게 정리했어요.

## 1. 패키지

- 업로드 파일: `./pack.sh`로 만든 `dist/kaist-library-plus-<버전>.zip`
- ZIP 안에는 확장 프로그램 실행 파일만 들어가요(`store/`, `dist/`, `.git`, `pack.sh`, README·PRIVACY는 제외).

## 2. 스토어 등록정보 (Store listing)

**이름**: KAIST Library Plus (비공식)  ← manifest에서 자동으로 가져와요

**요약** (manifest description, 132자 이내):
KAIST 도서관 검색·내 서재·협업공간 예약을 한 화면에서. 학생이 만든 비공식 확장 프로그램이고 내 브라우저 안에서만 동작해요.

**설명** (Description):

```
KAIST 도서관 사이트를 더 편하게 쓰도록 만든 비공식 확장 프로그램이에요.
학생이 만들었고, KAIST 및 KAIST 도서관과는 관계가 없어요.

툴바 아이콘을 누르면 Library Plus 앱이 열려요.

■ 검색
- 표지, 소장 위치·서가·청구기호, 대출 상태를 한눈에
- 자료유형·언어·소장기관·출판년 필터, 정렬, 한 페이지에 20~200개

■ 둘러보기
- 장르 17개, 서가별, 새로 들어온 책, 인기 대출
- 목록 보기와 표지 보기

■ 내 서재 (로그인 필요)
- 대출 중인 책을 반납일 순으로, D-day와 연체 표시
- 연장, 도서 예약·예약 취소, 대출 이력

■ 협업공간 예약 (로그인 필요)
- 날짜별 시간표에서 빈 칸을 눌러 바로 예약
- 참석자는 학번(일부만 써도 돼요)이나 이름으로 검색해서 추가
- 내 예약을 시간표에 따로 표시하고, 내 예약 목록에서 바로 취소
- 방 이름을 누르면 층별 안내도로 위치 확인

■ 개인정보
- 서버가 없어요. 데이터는 개발자를 포함해 누구에게도 보내지 않아요.
- 비밀번호를 다루지 않고, 이미 로그인한 도서관 세션을 그대로 써요.
- 관심 도서·최근 검색어는 이 브라우저에만 저장돼요.

의견·문의는 앱 맨 아래 "의견·문의 보내기"로 보내 주세요.
```

**카테고리**: 생산성(Productivity) → 교육(Education)
**언어**: 한국어

**그래픽 자료** (`store/`):
| 항목 | 파일 | 크기 |
|---|---|---|
| 스토어 아이콘 | `icons/icon128.png` | 128×128 |
| 스크린샷 1 | `store/screenshots/1-search.png` | 1280×800 |
| 스크린샷 2 | `store/screenshots/2-browse.png` | 1280×800 |
| 스크린샷 3 | `store/screenshots/3-my-library.png` (가짜 계정 데이터) | 1280×800 |
| 스크린샷 4 | `store/screenshots/4-timetable.png` (가짜 예약 데이터) | 1280×800 |
| 스크린샷 5 | `store/screenshots/5-my-bookings.png` (가짜 예약 데이터) | 1280×800 |
| 작은 프로모션 타일 | `store/promo-small-440x280.png` | 440×280 |
| 마키 프로모션 타일 (선택) | `store/promo-marquee-1400x560.png` | 1400×560 |

`store/screenshots/extra-detail.png`(책 상세)는 예비용이에요. 스크린샷은 최대 5장이에요.

## 3. 개인정보 보호 관행 (Privacy practices)

**단일 목적 (Single purpose)**:
KAIST 도서관(library.kaist.ac.kr)과 협업공간 예약 시스템을 더 쉽게 쓰도록, 검색·내 서재·협업공간 예약을 하나의 화면으로 보여주고 같은 기능을 그대로 실행해요.

**권한별 사용 이유**:

- `host_permissions: https://library.kaist.ac.kr/*`
  사용자가 이미 로그인한 KAIST 도서관에서 검색 결과, 자료 상세, 내 대출·예약 정보를 읽어 앱 화면에 보여주고, 사용자가 누른 연장·예약·예약 취소를 도서관 화면이 보내는 것과 같은 요청으로 보내기 위해 필요해요. 도서관 검색 결과 페이지의 화면 개선(콘텐츠 스크립트)에도 쓰여요.
- 콘텐츠 스크립트 `https://libit.kaist.ac.kr/Clicker/*`
  KAIST 도서관의 협업공간 예약 시스템(Clicker)이에요. 사용자가 앱에서 협업공간 시간표를 열면, Clicker 페이지 안에서 Clicker가 원래 보내는 요청(시간표 조회, 예약, 내 예약 조회·취소, 참석자 검색)만 실행하고 결과를 앱에 전달해요. Clicker 화면 위에 시간표를 보여주는 데도 쓰여요.
- 콘텐츠 스크립트 `https://wfrd.kaist.ac.kr/*`
  학교 웹 방화벽의 차단 안내 페이지예요. 협업공간 연결이 차단되면 그 안내 문구만 읽어서 사용자에게 알려줘요. 차단을 우회하지 않아요.

**원격 코드 사용**: 아니요. 모든 코드는 패키지 안에 있어요.

**데이터 사용** (권장 체크):
- [x] 개인 식별 정보 — 협업공간 참석자 검색 시 사용자가 입력한 학번·이름, 화면에 보여주는 내 대출·예약 정보
- [x] 웹사이트 콘텐츠 — 도서관·Clicker 페이지에서 읽는 검색 결과·시간표
- 나머지 항목(건강, 금융, 인증 정보, 개인 커뮤니케이션, 위치, 웹 기록, 사용자 활동)은 해당 없음
- 이 정보는 기기 밖으로 개발자에게 보내지 않고, KAIST 사이트에만 사용자가 요청한 기능을 위해 보내요.

인증 3가지 모두 체크:
- [x] 승인된 사용 사례 외에 제3자에게 사용자 데이터를 판매하거나 전송하지 않음
- [x] 항목의 단일 목적과 관련 없는 목적으로 사용자 데이터를 사용하거나 전송하지 않음
- [x] 신용도 판단 또는 대출 목적으로 사용자 데이터를 사용하거나 전송하지 않음

**개인정보처리방침 URL**: https://gist.github.com/Odung2/77a9e2311127450a87efa8cf279ff8a6
(`PRIVACY.md`를 비밀 Gist로 올린 주소예요. `PRIVACY.md`를 고치면 Gist도 같이 고쳐 주세요: `gh gist edit 77a9e2311127450a87efa8cf279ff8a6 -a PRIVACY.md`)

## 4. 배포 (Distribution)

- **공개 범위**: 처음에는 "비공개(신뢰할 수 있는 테스터)" 또는 "일부 공개(링크가 있는 사람만)"를 권장해요.
- 어떤 공개 범위든 설치한 사람은 확장 프로그램 코드를 열어볼 수 있어요. 학교에 참석자 검색 문제를 알리는 건 다른 사람에게 배포하기 전에 하는 게 좋아요.
- 지역: 대한민국(또는 전체)

## 5. 심사 담당자에게 남길 메모 (Test instructions)

```
This extension is an unofficial helper for the KAIST (Korea Advanced Institute of Science and Technology) library website. It has no server; it runs only in the browser.

Without signing in you can test: click the toolbar icon → search (e.g. "deep learning"), open a result, and browse (둘러보기). These use the library's public catalog.

"My Library" (내 서재) and collaboration-room booking (공간) need a KAIST account, which only KAIST members have, so they cannot be tested without one. They show the same information as the library's own pages and send the same requests as the library's own buttons.

libit.kaist.ac.kr is the library's room-booking system (Clicker). wfrd.kaist.ac.kr is KAIST's web-firewall notice page; the extension only reads its text to tell the user a connection was blocked.
```

## 6. 개발자 계정

- 등록비 5달러(1회), Google 계정으로 가입
- 판매자(trader) 여부: 비영리 개인 프로젝트면 "판매자 아님"
- 대시보드에 입력하는 연락처 이메일은 스토어에 표시될 수 있어요. 공개돼도 괜찮은 주소를 쓰세요.
