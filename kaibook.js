/*
 * KAIST Library Plus — 카이북클럽 리뷰 바로 쓰기 (library.kaist.ac.kr/kaibook/*).
 *
 * "리뷰 쓰기" on a borrowed book in the app opens
 *   /kaibook/review/reviewRegister.do#klp-review=<bibctrlno>&isbn=<isbn>&title=<title>
 * and this script opens 카이북클럽's own review form with that book already
 * chosen, as if the user had pressed 북리뷰 등록하기 → 도서검색 → 선택. The
 * book's data comes from 카이북클럽's own book search (도서관 소장자료).
 * Nothing is saved here: the rating, the text and 등록 stay with the user.
 *
 * It runs in the page's world because the form is opened by the page's own
 * function. When 카이북클럽 sends the tab to sign in first, the request waits
 * in this tab's sessionStorage and goes on once the tab is back, signed in.
 */
(() => {
  'use strict';
  if (window.__klpKaibook) return;
  window.__klpKaibook = true;

  const KEY = 'klp:review';
  const MAX_AGE = 15 * 60 * 1000;
  const REGISTER = '/kaibook/review/reviewRegister.do';
  const SEARCH = '/kaibook/bookClub/ajax/bookSearchList.do';

  const session = {
    get() { try { return JSON.parse(sessionStorage.getItem(KEY) || 'null'); } catch (e) { return null; } },
    set(v) { try { sessionStorage.setItem(KEY, JSON.stringify(v)); } catch (e) { /* private mode */ } },
    clear() { try { sessionStorage.removeItem(KEY); } catch (e) { /* ignore */ } },
  };

  function fromHash() {
    if (!/^#klp-review=/.test(location.hash)) return null;
    const q = new URLSearchParams(location.hash.slice(1));
    history.replaceState(null, '', location.pathname + location.search);
    const r = { bib: q.get('klp-review') || '', isbn: (q.get('isbn') || '').replace(/[^\dX]/gi, ''), title: (q.get('title') || '').trim(), at: Date.now() };
    return /^\d+$/.test(r.bib) && r.title ? r : null;
  }

  let req = fromHash();
  if (req) session.set(req);
  else {
    req = session.get();
    if (req && !(Date.now() - req.at < MAX_AGE)) { session.clear(); req = null; }
  }
  // A new request in this same tab changes only the #fragment (no reload).
  window.addEventListener('hashchange', () => {
    const r = fromHash();
    if (!r) return;
    req = r;
    session.set(r);
    start();
  });

  /* ---- a small note at the bottom of the page ---- */
  let noteEl = null;
  let noteTimer = 0;
  function note(text, { sticky = false } = {}) {
    if (!document.body) return;
    if (!noteEl) {
      noteEl = document.createElement('div');
      noteEl.setAttribute('role', 'status');
      noteEl.setAttribute('style', [
        'position:fixed', 'left:50%', 'bottom:24px', 'transform:translateX(-50%)', 'z-index:2147483646',
        'max-width:min(92vw,520px)', 'padding:12px 16px', 'border-radius:10px', 'background:#15181d', 'color:#fff',
        'font:500 14px/1.5 -apple-system,BlinkMacSystemFont,"Apple SD Gothic Neo","Malgun Gothic",sans-serif',
        'box-shadow:0 6px 24px rgba(0,0,0,.25)', 'cursor:pointer',
      ].join(';'));
      noteEl.title = '닫기';
      noteEl.addEventListener('click', () => { noteEl.remove(); noteEl = null; });
    }
    noteEl.textContent = 'KAIST Library Plus · ' + text;
    document.body.append(noteEl);
    clearTimeout(noteTimer);
    if (!sticky) noteTimer = setTimeout(() => { if (noteEl) { noteEl.remove(); noteEl = null; } }, 7000);
  }

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  async function waitFor(fn, ms) {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(120)) {
      const v = fn();
      if (v) return v;
    }
    return null;
  }

  // The catalog title without its parallel title (" = …"); " : " splits the
  // subtitle, which 카이북클럽's search wants as plain words.
  const searchTitle = (t) => t.replace(/\s*=.*$/, '').replace(/\[[^\]]*\]/g, ' ').replace(/[:;/,.()]/g, ' ').replace(/\s+/g, ' ').trim();

  async function searchBooks(text, page) {
    const meta = (n) => (document.querySelector(`meta[name="${n}"]`) || {}).content || '';
    const headers = { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8', 'X-Requested-With': 'XMLHttpRequest' };
    if (meta('_csrf_header')) headers[meta('_csrf_header')] = meta('_csrf');
    const res = await fetch(SEARCH, {
      method: 'POST', credentials: 'same-origin', headers,
      body: new URLSearchParams({ searchStr: text, searchTy: '1', page: String(page), bclNo: '' }),
    });
    if (!res.ok) return [];
    const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
    return [...doc.querySelectorAll('.imgList')].map((li) => {
      const v = (n) => ((li.querySelector(`:scope > input[name="${n}"]`) || {}).value || '').trim();
      return { bibctrlno: v('bibctrlno'), title: v('title'), author: v('author'), publisher: v('publisher'), pubyear: v('pubyear'), isbn: v('isbn') };
    });
  }

  // The same copy the app's book points at (bibctrlno); by ISBN first, which
  // 카이북클럽 matches exactly, then by title.
  async function findBook() {
    const tries = [];
    if (req.isbn) tries.push([req.isbn, 1]);
    const t = searchTitle(req.title);
    if (t) tries.push([t, 3]);
    let sameIsbn = null;
    for (const [text, pages] of tries) {
      for (let page = 1; page <= pages; page += 1) {
        let list;
        try { list = await searchBooks(text, page); } catch (e) { list = []; }
        const hit = list.find((b) => b.bibctrlno === req.bib);
        if (hit) return hit;
        if (!sameIsbn && req.isbn) sameIsbn = list.find((b) => b.isbn === req.isbn) || null;
        if (list.length < 10) break;
      }
    }
    return sameIsbn;
  }

  // What the page's own 선택 button (bookSearchModal) does with a search result.
  function choose(form, b) {
    const set = (n, v) => { const el = form.querySelector(`input[name="${n}"]`); if (el) el.value = v; };
    const label = (id, v) => { const el = form.querySelector('#' + id); if (el) el.textContent = v; };
    const pubyear = b.pubyear.length > 4 ? b.pubyear.slice(0, 4) : b.pubyear;
    set('hopeNo', '');
    set('bibctrlno', b.bibctrlno);
    set('title', b.title);
    set('author', b.author);
    set('publisher', b.publisher);
    set('pubyear', pubyear);
    set('isbn', b.isbn);
    label('titleLable', b.title);
    label('authorLable', b.author);
    label('publisherLable', b.publisher);
    label('pubyearLable', pubyear);
    label('isbnLable', b.isbn);
    const preset = form.querySelector('#bookInfoPreset');
    if (preset) preset.classList.add('dis_n');
    form.querySelectorAll('.bookInfoLable').forEach((el) => el.classList.remove('dis_n'));
    if (typeof window.fn_callback === 'function') { try { window.fn_callback('write', '1'); } catch (e) { /* only a hint text */ } }
  }

  // Not found: the page's own book search, with the title typed in.
  async function openSearch(text) {
    if (typeof window.fn_searchBook !== 'function') return false;
    window.fn_searchBook();
    const box = await waitFor(() => document.querySelector('#popupWrap #searchStrTmp'), 8000);
    if (!box) return false;
    box.value = text;
    if (typeof window.fn_bookSearchClick === 'function') window.fn_bookSearchClick();
    return true;
  }

  async function run() {
    const short = req.title.length > 40 ? req.title.slice(0, 40) + '…' : req.title;
    note(`‘${short}’ 리뷰 창을 여는 중…`, { sticky: true });
    const bookP = findBook();
    if (typeof window.fn_bbscttWriteModal !== 'function') {
      note('리뷰 창을 열지 못했어요. 카이북클럽의 ‘북리뷰 등록하기’로 직접 써 주세요.', { sticky: true });
      return;
    }
    const before = document.getElementById('writeForm');
    window.fn_bbscttWriteModal('', '', 'review', 'write');
    const form = await waitFor(() => {
      const f = document.getElementById('writeForm');
      return f && f !== before && f.querySelector('input[name="bibctrlno"]') ? f : null;
    }, 10000);
    if (!form) {
      note('리뷰 창이 열리지 않았어요. 카이북클럽의 ‘북리뷰 등록하기’로 직접 써 주세요.', { sticky: true });
      return;
    }
    const book = await bookP;
    if (book) {
      choose(form, book);
      note(`책을 골라 뒀어요: ‘${short}’. 별점과 내용을 쓰고 등록하면 돼요.`);
      return;
    }
    const opened = await openSearch(searchTitle(req.title));
    note(opened
      ? '카이북클럽 도서 검색에서 이 책을 바로 찾지 못했어요. 검색 결과에서 골라 주세요.'
      : '이 책을 찾지 못했어요. ‘도서검색’으로 골라 주세요.', { sticky: true });
  }

  function start() {
    const signedIn = !!document.querySelector('a[href^="javascript:ssoLogout"]');
    if (!signedIn) {
      // The sign-in bounce page, or a 카이북클럽 page before signing in.
      if (!/\/kaibook\/sso\//.test(location.pathname)) note('카이북클럽에 로그인하면 리뷰 창을 바로 열어요.', { sticky: true });
      return;
    }
    if (location.pathname !== REGISTER) { location.replace(REGISTER); return; }
    session.clear();
    run().catch(() => note('리뷰 창을 여는 중에 문제가 생겼어요. ‘북리뷰 등록하기’로 직접 써 주세요.', { sticky: true }));
  }

  // After the page's own scripts ($(function…)) have run.
  if (req) {
    if (document.readyState === 'complete') setTimeout(start, 0);
    else window.addEventListener('load', () => setTimeout(start, 0), { once: true });
  }
})();
