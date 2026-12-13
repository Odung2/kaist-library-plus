# KAIST Library Plus (비공식) 개인정보처리방침

최종 수정: 2026-12-04

KAIST Library Plus(이하 "확장 프로그램")는 학생이 만든 비공식 크롬 확장 프로그램이에요. KAIST 및 KAIST 도서관과 관계가 없어요.

## 한 줄 요약

확장 프로그램은 **서버가 없고**, 개발자를 포함한 누구에게도 사용자 정보를 보내지 않아요. 모든 동작은 사용자의 브라우저 안에서만 일어나요.

## 읽는 정보

사용자가 이미 로그인해 둔 다음 사이트에서, 화면에 보여주는 데 필요한 정보만 읽어요.

- `library.kaist.ac.kr`(KAIST 도서관): 검색 결과, 자료 상세, 내 대출·예약·대출 이력, 카이북클럽 도서 검색 결과(리뷰 쓸 책을 고를 때)
- `libit.kaist.ac.kr`(협업공간 예약 시스템 Clicker): 협업공간 시간표, 내 예약 내역, 참석자 검색 결과
- `wfrd.kaist.ac.kr`(학교 웹 방화벽 안내 페이지): "접속이 차단됐다"는 안내 문구만

비밀번호나 로그인 정보는 읽지도, 저장하지도 않아요. 로그인은 사용자가 KAIST 통합 로그인 화면에서 직접 해요.

## 보내는 정보

사용자가 버튼을 눌렀을 때, 원래 사이트의 버튼이 보내는 것과 같은 요청을 **그 사이트(KAIST)에만** 보내요. 예: 검색어, 대출 연장, 예약·예약 취소, 협업공간 예약·취소, 참석자 검색어(학번 또는 이름), 카이북클럽 도서 검색어(리뷰 쓸 책의 ISBN 또는 제목). 카이북클럽 리뷰는 확장 프로그램이 등록하지 않아요. 사용자가 직접 써서 등록해요.

표지 이미지와 층별 안내도는 도서관 페이지에 적힌 주소에서 불러와요. 표지 이미지는 외부 이미지 서버(예: 알라딘, 다음)에 있을 수 있고, 이는 도서관 사이트에서 볼 때와 같아요.

## 저장하는 정보

다음 항목만 사용자의 브라우저 로컬 저장소에 저장해요. 다른 곳으로 보내지 않고, 확장 프로그램을 지우면 함께 지워져요.

- 관심 도서 목록, 최근 검색어, 표지 주소 캐시, 한 페이지에 보일 개수
- 카이북클럽 로그인을 거치는 동안에만, 리뷰 쓸 책의 도서 번호·ISBN·제목을 그 탭의 세션 저장소에 잠깐 둬요(최대 15분, 작성 창을 열면 바로 지워요).

## 의견·문의

앱 아래쪽 "의견·문의 보내기"는 Google 설문지를 열어요. 설문지에는 앱 버전과 보던 화면 이름만 미리 채워지고, 사용자가 직접 적어서 보낸 내용만 설문지 작성자에게 전달돼요. 이메일 주소는 수집하지 않아요.

## 제3자 제공·판매

사용자 정보를 판매하거나, 제3자에게 제공하거나, 이 확장 프로그램의 기능과 관계없는 목적으로 쓰지 않아요. 분석·광고 코드도 없어요.

## 변경

이 방침이 바뀌면 이 문서를 고치고 위의 "최종 수정" 날짜를 바꿔요.

---

**English summary.** KAIST Library Plus is an unofficial extension with no server. It reads only what it shows from KAIST library sites the user is already signed in to, sends requests only to those KAIST sites when the user acts, stores favorites/recent searches/settings in the browser's local storage, and never sends user data to the developer or any third party. No analytics or ads.
