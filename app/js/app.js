// KAIST Library Plus — standalone app page (runs only inside this extension).

import { h, icon, clean, fmt, htmlToParagraphs } from './dom.js';
import * as api from './api.js';
import { favorites, recents, coverCache, prefs, PAGE_SIZES } from './store.js';
import { mountTimetable, isoFromYmd, spaceMaps, floorsLabel, checkPhoto, imageGallery } from './clicker-page.js';

/* ------------------------------------------------------------------ */
/* Routing                                                             */
/* ------------------------------------------------------------------ */

const hrefSearch = (params) => '#/search?' + new URLSearchParams(params).toString();
// A new search, with the remembered results-per-page.
const sized = (params) => api.P.size(params, prefs.pageSize());
const hrefItem = (bib) => '#/item?' + new URLSearchParams({ bib: bib.id, se: bib.se || '', ty: bib.ty || '' }).toString();
const FIELD_LABEL = { OUTPT_AUTHOR: '저자', KWRD_SBJECT_TRM: '주제', OUTPT_PUBLISHER: '출판사' };

function parseHash() {
  const raw = location.hash.replace(/^#\/?/, '');
  const i = raw.indexOf('?');
  return { path: i >= 0 ? raw.slice(0, i) : raw, params: new URLSearchParams(i >= 0 ? raw.slice(i + 1) : '') };
}

/* ------------------------------------------------------------------ */
/* Shared bits                                                         */
/* ------------------------------------------------------------------ */

function badge(kind, text) {
  return h('span', { class: 'badge badge-' + kind }, text);
}

function statusKind(s) {
  if (/대출중|연체|예약중|대출 중/.test(s)) return 'warn';
  if (/대출불가|관내|열람/.test(s)) return 'info';
  if (/대출가능|이용가능|대출 가능/.test(s)) return 'ok';
  return 'mute';
}

function summarize(copies) {
  const n = copies.length;
  if (!n) return { kind: 'mute', text: '정보 없음' };
  const kinds = copies.map((c) => statusKind(c.status));
  const ok = kinds.filter((k) => k === 'ok').length;
  const warn = kinds.filter((k) => k === 'warn').length;
  if (ok) return { kind: 'ok', text: n > 1 ? `대출 가능 ${ok}/${n}` : '대출 가능' };
  if (warn === n) return { kind: 'warn', text: n > 1 ? `${n}권 모두 대출 중` : '대출 중' };
  const first = copies[0].status || '상태 미상';
  return { kind: kinds[0], text: copies.every((c) => c.status === copies[0].status) ? first : first + ' 외' };
}

async function copyText(btn, text) {
  try {
    await navigator.clipboard.writeText(text);
    btn.classList.add('copied');
    setTimeout(() => btn.classList.remove('copied'), 1400);
  } catch (e) {
    window.prompt('청구기호', text);
  }
}

function callnoButton(callno) {
  const btn = h('button', { class: 'callno', type: 'button', title: '청구기호 복사', 'aria-label': `청구기호 ${callno} 복사` },
    h('span', { class: 'mono' }, callno),
    h('span', { class: 'callno-ic' }, icon('copy', 13), icon('check', 13)));
  btn.addEventListener('click', (e) => { e.preventDefault(); copyText(btn, callno); });
  return btn;
}

function coverEl(src, label, cls = '') {
  const ph = () => h('div', { class: ('cover ph ' + cls).trim(), 'aria-hidden': 'true' }, icon('book', 22), label ? h('span', null, label) : null);
  if (!src) return ph();
  const img = h('img', { class: ('cover ' + cls).trim(), src, alt: '', loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer' });
  img.addEventListener('error', () => img.replaceWith(ph()));
  return img;
}

function starButton(entry, { large = false } = {}) {
  const btn = h('button', { class: 'star' + (large ? ' large' : ''), type: 'button' });
  const paint = () => {
    const on = favorites.has(entry.bib.id);
    btn.classList.toggle('on', on);
    btn.setAttribute('aria-pressed', String(on));
    btn.setAttribute('aria-label', on ? '관심 도서에서 빼기' : '관심 도서에 담기');
    btn.title = on ? '관심 도서에서 빼기' : '관심 도서에 담기';
    btn.replaceChildren(icon('star', large ? 18 : 17), ...(large ? [on ? '담음' : '관심 도서'] : []));
  };
  btn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    favorites.toggle(entry);
    paint();
  });
  paint();
  return btn;
}

function titleRuns(runs) {
  return runs.map((r) => (r.hit ? h('mark', null, r.text) : document.createTextNode(r.text)));
}

function renderCopiesList(copies, { title, onReserved } = {}) {
  if (!copies.length) return h('p', { class: 'copies-empty' }, '등록된 소장 정보가 없어요.');
  return h('ul', { class: 'copy-list' }, copies.map((c) => {
    const actions = reserveButtons(c, title, onReserved);
    return h('li', { class: 'copy' + (actions.length ? ' has-action' : '') },
      badge(statusKind(c.status), c.status || '상태 미상'),
      h('span', { class: 'copy-call mono' }, c.callno || ''),
      h('span', { class: 'copy-meta' },
        c.due ? h('span', { class: 'copy-due' }, '반납예정 ' + c.due) : null,
        c.regno ? h('span', { class: 'copy-reg' }, '등록번호 ' + c.regno) : null),
      actions.length ? h('span', { class: 'copy-actions' }, actions) : null);
  }));
}

function renderLocation(loc, bookTitle) {
  const box = h('div', { class: 'copies', hidden: true });
  let statusBtn = null;
  if (loc.bibacs) {
    const label = h('span', { class: 'status-label' }, '대출 상태');
    statusBtn = h('button', { class: 'status-btn', type: 'button', 'aria-expanded': 'false' }, label, icon('down', 14));
    const load = async () => {
      box.replaceChildren(h('p', { class: 'loading' }, h('span', { class: 'spinner' }), '소장 정보를 불러오는 중…'));
      try {
        const copies = await api.holdings(loc.bibacs);
        box.dataset.loaded = '1';
        box.replaceChildren(renderCopiesList(copies, { title: bookTitle, onReserved: load }));
        const s = summarize(copies);
        label.replaceChildren(badge(s.kind, s.text));
      } catch (e) {
        box.replaceChildren(h('p', { class: 'copies-error' }, e.message + ' ',
          h('button', { class: 'linklike', type: 'button', onclick: load }, '다시 시도')));
      }
    };
    statusBtn.addEventListener('click', () => {
      const open = statusBtn.getAttribute('aria-expanded') === 'true';
      statusBtn.setAttribute('aria-expanded', String(!open));
      box.hidden = open;
      if (!open && !box.dataset.loaded) load();
    });
  }
  return h('div', { class: 'loc' },
    h('div', { class: 'loc-row' },
      h('div', { class: 'loc-place' }, icon('pin', 15), h('span', null, loc.place || '소장위치'),
        loc.shelf ? h('span', { class: 'chip' }, '서가 ' + loc.shelf) : null),
      h('div', { class: 'loc-tools' }, loc.callno ? callnoButton(loc.callno) : null, statusBtn)),
    box);
}

function favEntry(item) {
  return { bib: item.bib, title: item.titleText, author: item.author, year: item.year, publisher: item.publisher, cover: item.cover };
}

function renderItem(item, typeLabel) {
  if (item.bib && item.cover) coverCache.set(item.bib.id, item.cover);
  let title;
  if (item.bib) title = h('a', { class: 'title', href: hrefItem(item.bib) }, titleRuns(item.title));
  else if (item.external) title = h('a', { class: 'title', href: item.external, target: '_blank', rel: 'noopener noreferrer' }, titleRuns(item.title), ' ', icon('external', 14));
  else title = h('span', { class: 'title' }, titleRuns(item.title));

  const meta = [item.author, item.publisher, item.year].filter(Boolean);
  const locs = item.locations.map((loc) => renderLocation(loc, item.titleText));
  let moreLocs = null;
  if (locs.length > 3) {
    locs.slice(3).forEach((l) => { l.hidden = true; });
    moreLocs = h('button', { class: 'linklike small', type: 'button' }, `소장처 ${locs.length - 3}곳 더 보기`);
    moreLocs.addEventListener('click', () => { locs.forEach((l) => { l.hidden = false; }); moreLocs.remove(); });
  }
  const buttons = [
    ...item.access.map((a) => accessButton('Online Access', () => api.remoteAccess(a.url), item.bib, { sub: a.host, title: a.range ? '이용 기간 ' + a.range : null })),
    ...item.actions.map((a) => actionButton(a, item.bib)),
  ].filter(Boolean);

  return h('article', { class: 'item' },
    coverEl(item.cover, (typeLabel || '').replace(/^STAR Library\s*/i, '')),
    h('div', { class: 'item-body' },
      h('div', { class: 'item-head' },
        h('h3', { class: 'item-title' }, title),
        item.bib ? starButton(favEntry(item)) : null),
      meta.length ? h('p', { class: 'meta' }, meta.map((m, i) => [i ? h('span', { class: 'dot' }, '·') : null, h('span', null, m)])) : null,
      item.remarks ? h('p', { class: 'remarks' }, item.remarks) : null,
      item.notes.map((n) => h('p', { class: 'remarks' }, n)),
      locs.length ? h('div', { class: 'locs' }, locs, moreLocs) : null,
      buttons.length ? h('div', { class: 'actions' }, buttons) : null));
}

function searchForm({ value = '', big = false, autofocus = false } = {}) {
  const input = h('input', {
    class: 'search-input', type: 'search', name: 'q', value,
    placeholder: '책, 논문, 저자를 검색하세요', 'aria-label': '검색어', autocomplete: 'off', enterkeyhint: 'search',
  });
  const form = h('form', { class: 'search' + (big ? ' big' : ''), role: 'search' },
    h('span', { class: 'search-ic' }, icon('search', big ? 20 : 18)),
    input,
    big ? null : h('kbd', { class: 'kbd', title: '/ 키로 바로 검색' }, '/'),
    h('button', { class: 'search-btn', type: 'submit' }, '검색'));
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const q = clean(input.value);
    if (!q) { input.focus(); return; }
    recents.add(q);
    location.hash = hrefSearch(sized(api.freshSearch(q)));
  });
  if (autofocus) queueMicrotask(() => input.focus());
  return { form, input };
}

function loading(text = '불러오는 중…') {
  return h('div', { class: 'state' }, h('span', { class: 'spinner big' }), h('p', null, text));
}

function errorView(err, retry, libLink) {
  return h('div', { class: 'state error' },
    icon('alert', 28),
    h('p', { class: 'state-title' }, err && err.message ? err.message : '문제가 생겼어요.'),
    h('div', { class: 'state-actions' },
      retry ? h('button', { class: 'btn btn-soft', type: 'button', onclick: retry }, icon('refresh', 14), '다시 시도') : null,
      libLink ? h('a', { class: 'btn btn-ghost', href: libLink, target: '_blank', rel: 'noopener' }, '도서관 사이트에서 열기', icon('external', 12)) : null));
}

/* ------------------------------------------------------------------ */
/* Login                                                               */
/* ------------------------------------------------------------------ */

const loginState = { value: null, checkedAt: 0, pending: null };

async function refreshLogin(force = false) {
  if (!force && loginState.value && Date.now() - loginState.checkedAt < 60_000) return loginState.value;
  if (loginState.pending) return loginState.pending;
  loginState.pending = api.checkLogin()
    .then((v) => { loginState.value = v; loginState.checkedAt = Date.now(); return v; })
    .catch(() => loginState.value || { loggedIn: false })
    .finally(() => { loginState.pending = null; });
  return loginState.pending;
}

function loginCard(compact = false) {
  return h('div', { class: 'login-card' + (compact ? ' compact' : '') },
    h('div', { class: 'login-card-text' },
      h('p', { class: 'login-card-title' }, '도서관에 로그인하면 내 서재를 여기서 볼 수 있어요'),
      h('p', { class: 'faint' }, '새 탭에서 KAIST 통합 로그인을 마치고 이 탭으로 돌아오면 자동으로 반영돼요. 비밀번호는 이 앱을 거치지 않아요.')),
    h('a', { class: 'btn btn-primary', href: api.LOGIN_URL, target: '_blank', rel: 'noopener' }, icon('login', 15), '도서관 로그인'));
}

/* ------------------------------------------------------------------ */
/* Views                                                               */
/* ------------------------------------------------------------------ */

async function viewHome() {
  document.title = 'KAIST Library Plus';
  const { form } = searchForm({ big: true, autofocus: true });
  const recent = recents.all();
  const favs = favorites.all();
  const login = await refreshLogin();

  const recentRow = recent.length
    ? h('div', { class: 'recent' },
      h('span', { class: 'faint small' }, '최근 검색'),
      recent.map((q) => h('a', { class: 'recent-chip', href: hrefSearch(sized(api.freshSearch(q))) }, icon('clock', 13), q)),
      h('button', { class: 'linklike small', type: 'button', onclick: (e) => { recents.clear(); e.target.closest('.recent').remove(); } }, '지우기'))
    : null;

  const favGrid = favs.length
    ? h('div', { class: 'fav-grid' }, favs.map((f) => h('a', { class: 'fav', href: hrefItem(f.bib) },
      coverEl(f.cover || coverCache.get(f.bib.id), '', 'fav-cover'),
      h('span', { class: 'fav-title' }, f.title),
      h('span', { class: 'fav-meta' }, [f.author, f.year].filter(Boolean).join(' · ')))))
    : h('div', { class: 'empty soft' }, h('p', null, '검색 결과나 상세 화면에서 ', icon('star', 14), ' 를 누르면 여기에 모여요.'));

  return h('div', { class: 'home' },
    h('section', { class: 'hero' },
      h('h1', { class: 'hero-title' }, '무엇을 찾고 있어요?'),
      h('p', { class: 'hero-sub' }, 'KAIST 도서관 소장자료를 더 편하게 찾아보세요.'),
      form,
      recentRow),
    h('section', { class: 'home-sec' },
      h('div', { class: 'sec-head' }, h('h2', { class: 'sec-title' }, '장르별로 둘러보기'), h('a', { class: 'more-link', href: '#/browse' }, '전체 보기', icon('arrow', 14))),
      h('div', { class: 'genre-chips' },
        GENRES.slice(0, 12).map((g) => h('a', { class: 'genre-chip', href: hrefBrowse({ genre: g.id }) }, g.label)),
        h('a', { class: 'genre-chip ghost', href: hrefBrowse({ new: '1' }) }, icon('sparkle', 13), '신착'))),
    h('section', { class: 'home-sec' },
      h('div', { class: 'sec-head' }, h('h2', { class: 'sec-title' }, '내 서재'), login.loggedIn ? h('a', { class: 'more-link', href: '#/my' }, '열기', icon('arrow', 14)) : null),
      login.loggedIn ? homeLoans() : loginCard(true)),
    h('section', { class: 'home-sec' },
      h('div', { class: 'sec-head' }, h('h2', { class: 'sec-title' }, '관심 도서', favs.length ? h('span', { class: 'group-count' }, fmt(favs.length)) : null)),
      favGrid));
}

const SORTS = [
  { label: '정확도순', field: '', flag: 'desc' },
  { label: '최신 출판순', field: 'PUBYEAR', flag: 'desc' },
  { label: '오래된 출판순', field: 'PUBYEAR', flag: 'asc' },
  { label: '자료명순', field: 'TITLE_SORT', flag: 'asc' },
  { label: '저자순', field: 'AUTHOR_SORT', flag: 'asc' },
  { label: '출판사순', field: 'PUBLISHER_SORT', flag: 'asc' },
];

// `link` turns library search params into an in-app href (the search page,
// or the 둘러보기 목록 tab, which keeps its own header).
function renderFacets(m, link = hrefSearch) {
  if (!m.sections.length && !m.year) return null;
  const LIMIT = 6;
  const blocks = m.sections.map((s) => {
    const items = s.options.map((o) => {
      const inner = [h('span', { class: 'f-label' }, o.label || o.fq), o.count != null ? h('span', { class: 'f-count' }, fmt(o.count)) : null];
      let href = null;
      if (o.fn === 'fn_refine_del') href = link(api.P.refineDel(m.base, o.fq));
      else if (o.fn === 'fn_refine') href = link(api.P.refine(m.base, o.fq));
      else if (o.fn === 'fn_search_more') href = link(api.P.type(m.base, o.fq));
      if (!href) return null;
      return h('li', null, o.fn === 'fn_refine_del'
        ? h('a', { class: 'f-opt on', href, title: '필터 해제' }, icon('check', 14), inner)
        : h('a', { class: 'f-opt', href }, inner));
    }).filter(Boolean);
    items.slice(LIMIT).forEach((li) => { li.hidden = true; });
    let toggle = null;
    if (items.length > LIMIT) {
      toggle = h('button', { class: 'linklike small f-more', type: 'button' }, `${items.length - LIMIT}개 더 보기`);
      toggle.addEventListener('click', () => { items.forEach((li) => { li.hidden = false; }); toggle.remove(); });
    }
    return h('section', { class: 'f-sec' }, h('h2', { class: 'f-title' }, s.title), h('ul', { class: 'f-list' }, items), toggle);
  });
  if (m.year) {
    const from = h('input', { class: 'input year', type: 'number', inputmode: 'numeric', placeholder: '부터', value: m.year.from, 'aria-label': '출판년 시작' });
    const to = h('input', { class: 'input year', type: 'number', inputmode: 'numeric', placeholder: '까지', value: m.year.to, 'aria-label': '출판년 끝' });
    const form = h('form', { class: 'year-form' }, from, h('span', { class: 'faint' }, '–'), to, h('button', { class: 'btn btn-soft small', type: 'submit' }, '적용'));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const a = from.value.trim();
      const b = to.value.trim();
      if (!a && !b) { if (m.year.fq) location.hash = link(api.P.yearClear(m.base)); return; }
      location.hash = link(api.P.year(m.base, a, b));
    });
    blocks.push(h('section', { class: 'f-sec' }, h('h2', { class: 'f-title' }, '출판년'), form));
  }
  const details = h('details', { class: 'filters' },
    h('summary', { class: 'filters-toggle' }, icon('filter', 16), '필터', m.selected.length ? h('span', { class: 'tab-count' }, String(m.selected.length)) : null),
    h('div', { class: 'filters-body' }, blocks));
  const mq = window.matchMedia('(max-width: 900px)');
  details.open = !mq.matches;
  return h('aside', { class: 'side' }, details);
}

function renderPager(m, link = hrefSearch) {
  const p = m.paging;
  if (!m.more || !p || p.total <= 1) return null;
  const cur = p.current;
  const last = p.total;
  const pages = new Set([1, last]);
  for (let i = cur - 2; i <= cur + 2; i++) if (i >= 1 && i <= last) pages.add(i);
  const sorted = Array.from(pages).sort((a, b) => a - b);
  const out = [];
  sorted.forEach((n, i) => {
    if (i && n - sorted[i - 1] > 1) out.push(h('span', { class: 'pg-gap' }, '…'));
    out.push(n === cur ? h('span', { class: 'pg cur', 'aria-current': 'page' }, fmt(n)) : h('a', { class: 'pg', href: link(api.P.page(m.base, n)) }, fmt(n)));
  });
  const arrow = (n, dir, label) => (n >= 1 && n <= last
    ? h('a', { class: 'pg pg-arrow', href: link(api.P.page(m.base, n)), 'aria-label': label }, icon(dir))
    : h('span', { class: 'pg pg-arrow off' }, icon(dir)));
  return h('nav', { class: 'pager', 'aria-label': '페이지' }, arrow(cur - 1, 'left', '이전 페이지'), out, arrow(cur + 1, 'right', '다음 페이지'));
}

async function viewSearch(params, ctx) {
  const m = await api.search(params);
  ctx.setQuery(m.query);
  document.title = m.query ? `‘${m.query}’ 검색 · Library Plus` : '검색 · Library Plus';
  return searchLayout(m, {
    note: h('p', { class: 'faint small source-note' },
      '다른 대학 도서관(STAR Library) 결과는 ',
      h('a', { class: 'linklike', href: api.libListUrl(params), target: '_blank', rel: 'noopener' }, '도서관 사이트'),
      '에서 볼 수 있어요.'),
  });
}

// Filters on the left, results on the right. `header` (optional) sits above
// both and replaces the "검색 결과" heading.
function searchLayout(m, { link = hrefSearch, header = null, note = null } = {}) {
  const current = m.tabs.find((t) => t.fq === m.currentTypeFq);
  const sub = [];
  if (m.more && m.paging) {
    sub.push(`${current ? current.label + ' ' : ''}${fmt(m.paging.count)}건`);
    if (m.paging.total > 1) sub.push(`${fmt(m.paging.current)} / ${fmt(m.paging.total)} 페이지`);
  } else if (!m.more) sub.push('자료유형별 미리보기');

  let sortEl = null;
  if (m.more && m.sort) {
    const idx = SORTS.findIndex((s) => s.field === m.sort.field && (s.field === '' || s.flag === m.sort.flag));
    const opts = SORTS.map((s, i) => h('option', { value: String(i), selected: i === idx }, s.label));
    if (idx < 0) opts.unshift(h('option', { value: '', selected: true }, '현재 정렬'));
    const select = h('select', { class: 'select', 'aria-label': '정렬' }, opts);
    select.addEventListener('change', () => {
      const s = SORTS[Number(select.value)];
      if (s) location.hash = link(api.P.sort(m.base, s.field, s.flag));
    });
    sortEl = h('label', { class: 'sort' }, h('span', { class: 'sr' }, '정렬'), select);
  }
  let sizeEl = null;
  if (m.more && m.paging) {
    const cur = Number(new URLSearchParams(m.base).get('size')) || 20;
    const sizes = Array.from(new Set([...PAGE_SIZES, cur])).sort((a, b) => a - b);
    const select = h('select', { class: 'select', 'aria-label': '한 페이지에 보일 개수' },
      sizes.map((n) => h('option', { value: String(n), selected: n === cur }, `${n}개씩`)));
    select.addEventListener('change', () => {
      const n = Number(select.value);
      prefs.setPageSize(n); // later searches start with this too
      location.hash = link(api.P.size(m.base, n));
    });
    sizeEl = h('label', { class: 'sort' }, h('span', { class: 'sr' }, '보기 개수'), select);
  }

  const tabs = m.tabs.length ? h('nav', { class: 'tabs', 'aria-label': '자료유형' },
    h('a', { class: 'tab' + (!m.currentTypeFq ? ' active' : ''), href: link(api.P.allTypes(m.base)) }, '전체'),
    m.tabs.map((t) => h('a', { class: 'tab' + (t.fq === m.currentTypeFq ? ' active' : ''), href: link(api.P.type(m.base, t.fq)) },
      t.label, t.count != null ? h('span', { class: 'tab-count' }, fmt(t.count)) : null))) : null;

  const chips = m.selected.length ? h('div', { class: 'chips' },
    m.selected.map((s) => h('a', {
      class: 'fchip', title: '필터 해제',
      href: link(s.kind === 'year' ? api.P.yearClear(m.base) : api.P.refineDel(m.base, s.fq)),
    }, s.section ? h('span', { class: 'fchip-sec' }, s.section) : null, s.label, icon('x', 13))),
    m.selected.length > 1 ? h('a', { class: 'linklike small', href: link(api.P.dropAll(m.base, m.selected.map((s) => s.fq))) }, '모두 해제') : null) : null;

  const withItems = m.groups.filter((g) => g.items.length);
  let body;
  if (!withItems.length) {
    body = h('div', { class: 'empty' },
      h('p', { class: 'empty-title' }, m.query ? '검색 결과가 없어요' : '검색어를 입력해 주세요'),
      m.query ? h('p', { class: 'faint' }, '철자를 확인하거나 더 짧은 검색어로 찾아보세요. 필터가 걸려 있다면 해제해 보세요.') : null);
  } else if (m.more) {
    const label = current ? current.label : withItems[0].title;
    body = h('div', { class: 'panel' }, withItems.flatMap((g) => g.items.map((it) => renderItem(it, label))));
  } else {
    body = m.groups.map((g) => {
      const head = h('div', { class: 'group-head' },
        h('h2', { class: 'group-title' }, g.title, g.count != null ? h('span', { class: 'group-count' }, fmt(g.count)) : null),
        g.typeFq ? h('a', { class: 'more-link', href: link(api.P.type(m.base, g.typeFq)) }, '모두 보기', icon('arrow', 14)) : null);
      if (!g.items.length) return h('section', { class: 'group compact' }, head);
      return h('section', { class: 'group' }, head, h('div', { class: 'panel' }, g.items.map((it) => renderItem(it, g.title))));
    });
  }

  return h('div', { class: 'main' + (header ? ' with-head' : '') },
    header ? h('div', { class: 'main-head' }, header) : null,
    renderFacets(m, link) || (header ? h('aside', { class: 'side' }) : null),
    h('section', { class: 'results' },
      h('div', { class: 'summary' },
        h('div', null,
          header ? null : h('h1', { class: 'heading' }, m.query ? [h('span', { class: 'q' }, `‘${m.query}’`), ' 검색 결과'] : '검색 결과'),
          sub.length ? h('p', { class: header ? 'faint small' : 'sub' }, sub.join(' · ')) : null),
        sizeEl || sortEl ? h('div', { class: 'summary-tools' }, sizeEl, sortEl) : null),
      tabs,
      chips,
      body,
      renderPager(m, link),
      note));
}

function fieldLinks(row) {
  // 발행사항 reads better as the full imprint ("Cambridge : MIT Press, 2017").
  if (!row.links.length || /^발행사항/.test(row.label)) return row.text;
  return row.links.map((l, i) => [
    i ? h('span', { class: 'faint' }, ', ') : null,
    h('a', {
      class: 'linklike',
      href: hrefSearch(sized(api.freshSearch(l.value, { field: l.field, viewQuery: `${FIELD_LABEL[l.field] || ''} : ${l.value}` }))),
      title: `${FIELD_LABEL[l.field] || ''} "${l.text}" 로 검색`,
    }, l.text),
  ]);
}

function collapsible(title, paragraphs) {
  const body = h('div', { class: 'prose clamp' }, paragraphs.map((p) => h('p', null, p)));
  const more = h('button', { class: 'linklike small', type: 'button' }, '더 보기');
  more.addEventListener('click', () => {
    const clamped = body.classList.toggle('clamp');
    more.textContent = clamped ? '더 보기' : '접기';
  });
  return h('section', { class: 'd-sec' }, h('h2', { class: 'sec-title' }, title), body, more);
}

async function viewItem(params) {
  const bib = { id: params.get('bib'), se: params.get('se') || 'b0', ty: params.get('ty') || 'B' };
  if (!bib.id) throw new api.LibraryError('어떤 자료인지 알 수 없어요.', 'param');
  const d = await api.detail(bib);
  document.title = `${d.title || '자료'} · Library Plus`;

  const byLabel = (re) => d.rows.find((r) => re.test(r.label));
  const authorsRow = byLabel(/^저자명/);
  const titleAuthor = byLabel(/^서명/);
  const otherRows = d.rows.filter((r) => r !== authorsRow && r !== titleAuthor);
  const callnoRow = d.extra.find((r) => r.label === '청구기호');

  const entry = {
    bib,
    title: d.title,
    author: authorsRow ? authorsRow.links.map((l) => l.text).join(', ') || authorsRow.text : '',
    year: ((byLabel(/^발행사항/) || {}).text || '').match(/\d{4}/)?.[0] || '',
    cover: d.cover || coverCache.get(bib.id),
  };

  const coverSlot = h('div', { class: 'd-cover' }, coverEl(entry.cover, '', 'big'));
  const responsibility = titleAuthor ? (titleAuthor.text.split(' / ')[1] || '') : '';

  const header = h('section', { class: 'd-head' },
    coverSlot,
    h('div', { class: 'd-info' },
      h('h1', { class: 'd-title' }, d.title || '제목 없음'),
      responsibility ? h('p', { class: 'd-resp' }, responsibility) : null,
      authorsRow ? h('p', { class: 'd-authors' }, fieldLinks(authorsRow)) : null,
      h('dl', { class: 'd-rows' }, otherRows.map((r) => [h('dt', null, r.label), h('dd', null, fieldLinks(r))])),
      h('div', { class: 'd-actions' },
        starButton(entry, { large: true }),
        d.actions.map((a) => actionButton(a, bib)),
        callnoRow ? callnoButton(callnoRow.text) : null,
        h('a', { class: 'btn btn-ghost', href: api.libDetailUrl(bib), target: '_blank', rel: 'noopener', title: '원문보기, 예약 등 원래 기능은 도서관 사이트에서' }, '도서관 사이트에서 보기', icon('external', 12)))));

  const holdingsSec = h('section', { class: 'd-sec' },
    h('div', { class: 'sec-head' },
      h('h2', { class: 'sec-title' }, '소장 정보', d.holdings.length ? h('span', { class: 'group-count' }, `${d.holdings.length}권`) : null),
      d.holdings.length ? badge(summarize(d.holdings).kind, summarize(d.holdings).text) : null),
    d.holdings.length
      ? h('div', { class: 'panel copies-panel' }, d.holdings.map((c) => h('div', { class: 'hold' },
        h('div', { class: 'hold-main' },
          badge(statusKind(c.status), c.status || '상태 미상'),
          h('span', { class: 'hold-place' }, icon('pin', 14), parseLocationText(c.place))),
        h('div', { class: 'hold-side' },
          c.due ? h('span', { class: 'copy-due' }, '반납예정 ' + c.due) : null,
          c.callno ? callnoButton(c.callno) : null,
          c.regno ? h('span', { class: 'copy-reg faint' }, c.regno) : null,
          reserveButtons(c, d.title, () => window.dispatchEvent(new HashChangeEvent('hashchange')))))))
      : h('p', { class: 'faint' }, '소장 정보가 없어요. 전자자료라면 도서관 사이트에서 이용할 수 있어요.'));

  const extraSec = d.extra.length ? h('section', { class: 'd-sec' },
    h('h2', { class: 'sec-title' }, '서지 정보'),
    h('dl', { class: 'd-rows wide' }, d.extra.map((r) => [h('dt', null, r.label), h('dd', null, fieldLinks(r))]))) : null;

  const introSlot = h('div');
  const abstractSec = d.abstract ? collapsible('초록', [d.abstract]) : null;

  const shelfSec = d.browsing.length ? h('section', { class: 'd-sec' },
    h('div', { class: 'sec-head' }, h('h2', { class: 'sec-title' }, icon('shelf', 17), '서가에서 이웃한 책'), h('span', { class: 'faint small' }, '청구기호 순서대로')),
    h('div', { class: 'shelf' }, d.browsing.map((b) => h('a', {
      class: 'shelf-item' + (b.bib.id === bib.id ? ' current' : ''), href: hrefItem(b.bib), 'data-isbn': b.isbn,
    },
    h('span', { class: 'shelf-cover' }, coverEl(b.cover || coverCache.get(b.bib.id), '', 'small')),
    h('span', { class: 'shelf-title' }, b.title),
    h('span', { class: 'shelf-meta' }, b.author),
    h('span', { class: 'shelf-call mono' }, b.callno))))) : null;

  const view = h('div', { class: 'detail' },
    h('a', { class: 'back linklike small', href: '#', onclick: (e) => { e.preventDefault(); history.length > 1 ? history.back() : (location.hash = '#/'); } }, icon('left', 14), '뒤로'),
    header, holdingsSec, introSlot, abstractSec, extraSec, shelfSec);

  // Progressive extras: covers and the book intro arrive after first paint.
  const isbn = d.isbns[0];
  const wantCovers = [!entry.cover && isbn ? isbn : null, ...d.browsing.filter((b) => !b.cover && !coverCache.get(b.bib.id)).map((b) => b.isbn)].filter(Boolean);
  api.covers(wantCovers).then((map) => {
    if (isbn && map[isbn] && !entry.cover) {
      coverCache.set(bib.id, map[isbn]);
      coverSlot.replaceChildren(coverEl(map[isbn], '', 'big'));
    }
    view.querySelectorAll('.shelf-item[data-isbn]').forEach((a) => {
      const src = map[a.dataset.isbn];
      if (src) a.querySelector('.shelf-cover').replaceChildren(coverEl(src, '', 'small'));
    });
  });
  api.bookIntro(bib, isbn).then((info) => {
    if (!info) return;
    const secs = [];
    if (info.intro) secs.push(collapsible('책 소개', htmlToParagraphs(info.intro)));
    if (info.toc) secs.push(collapsible('목차', htmlToParagraphs(info.toc)));
    introSlot.replaceChildren(...secs);
  });

  return view;
}

function parseLocationText(place) {
  return clean(place).replace(/\)(?=[0-9A-Z])/g, ') ');
}

/* ------------------------------------------------------------------ */
/* Dialog & toast                                                      */
/* ------------------------------------------------------------------ */

// Opens a modal <dialog>; build() returns its children (nested arrays and
// nulls are fine). Resolves with the value of the button that closed it.
function openDialog(build) {
  return new Promise((resolve) => {
    const form = h('form', { method: 'dialog', class: 'dlg-in' }, build());
    const dlg = h('dialog', { class: 'dlg' }, form);
    dlg.addEventListener('close', () => { resolve(dlg.returnValue); dlg.remove(); });
    document.querySelector('.klp.app').append(dlg);
    dlg.showModal();
  });
}

async function confirmDialog({ title, body, confirmText = '확인', danger = false }) {
  const v = await openDialog(() => [
    h('p', { class: 'dlg-title' }, title),
    body ? h('p', { class: 'dlg-body' }, body) : null,
    h('div', { class: 'dlg-actions' },
      h('button', { class: 'btn btn-ghost', value: 'cancel' }, '취소'),
      h('button', { class: 'btn ' + (danger ? 'btn-danger' : 'btn-primary'), value: 'ok', autofocus: true }, confirmText)),
  ]);
  return v === 'ok';
}

function infoDialog(title, body) {
  return openDialog(() => [
    h('p', { class: 'dlg-title' }, title),
    body ? h('p', { class: 'dlg-body' }, body) : null,
    h('div', { class: 'dlg-actions' }, h('button', { class: 'btn btn-primary', value: 'ok', autofocus: true }, '확인')),
  ]);
}

// Pickup-library picker built from the library's own reserve form.
async function pickupDialog(form, bookTitle) {
  let select = null;
  const v = await openDialog(() => {
    const submit = h('button', { class: 'btn btn-primary', value: 'ok' }, '신청');
    select = h('select', { class: 'select dlg-select', 'aria-label': '도서를 받을 장소', required: true },
      h('option', { value: '' }, '받을 장소를 선택하세요'),
      form.options.map((o) => h('option', { value: o.value, selected: o.selected || form.options.length === 1 }, o.label)));
    const sync = () => { submit.disabled = !select.value; };
    select.addEventListener('change', sync);
    sync();
    return [
      h('p', { class: 'dlg-title' }, form.title),
      bookTitle ? h('p', { class: 'dlg-book' }, icon('book', 15), bookTitle) : null,
      form.sections.map((s) => h('div', { class: 'dlg-sec' },
        s.title ? h('p', { class: 'dlg-sub' }, s.title) : null,
        s.notes.map((n) => h('p', { class: 'dlg-body' }, n)))),
      select,
      h('div', { class: 'dlg-actions' }, h('button', { class: 'btn btn-ghost', value: 'cancel' }, '취소'), submit),
    ];
  });
  return v === 'ok' && select && select.value ? select.value : null;
}

// Full 예약 / 대출신청 flow, mirroring the library's fn_bookSetting().
// Returns true when a request was sent.
async function reserveFlow(req, bookTitle) {
  let form;
  try {
    form = await api.reserveForm(req);
  } catch (e) {
    toast(e.kind === 'login' ? '로그인이 필요해요. 도서관에 로그인한 뒤 다시 시도해 주세요.' : e.message, 'error');
    return false;
  }
  if (!form.options.length) {
    await infoDialog(form.title, '지금은 받을 수 있는 장소가 없어요. 도서관 사이트에서 확인해 주세요.');
    return false;
  }
  const pickup = await pickupDialog(form, bookTitle);
  if (!pickup) return false;
  try {
    if (req.flag === 'reserve') {
      const check = await api.reserveCheck(req);
      if (!check.ok) {
        await infoDialog('예약할 수 없어요', check.message || '도서관 규정상 지금은 예약할 수 없어요.');
        return false;
      }
      const ok = await confirmDialog({ title: '예약을 신청할까요?', body: check.message || `‘${bookTitle}’`, confirmText: '예약 신청' });
      if (!ok) return false;
    }
    const res = await api.reserveSubmit(req, pickup);
    api.clearHoldingsCache();
    await infoDialog(req.flag === 'reserve' ? '예약 신청 결과' : '대출신청 결과', res.message);
    return true;
  } catch (e) {
    toast(e.message, 'error');
    return false;
  }
}

/* ------------------------------------------------------------------ */
/* Opening full text / e-resources / external systems                  */
/* ------------------------------------------------------------------ */

// Popup blockers only allow window.open inside the click itself, so a blank
// named window is opened first and pointed at the real target once known.
function preopen() {
  const name = 'klp_' + Math.random().toString(36).slice(2);
  const w = window.open('about:blank', name);
  if (w) { try { w.opener = null; } catch (e) { /* ignore */ } }
  return { name, w };
}

function launch(result, pre) {
  if (result.kind === 'open') {
    if (pre.w) pre.w.location.href = result.url;
    else window.open(result.url, '_blank', 'noopener');
    return;
  }
  if (result.kind === 'post') {
    const form = h('form', { method: 'POST', action: result.action, target: pre.w ? pre.name : '_blank', hidden: true },
      result.fields.map(([k, v]) => h('input', { type: 'hidden', name: k, value: v == null ? '' : String(v) })));
    document.body.append(form);
    form.submit();
    form.remove();
  }
}

async function runAccess(fn, bib) {
  const pre = preopen();
  try {
    const r = await fn();
    if (r.kind === 'open' || r.kind === 'post') return launch(r, pre);
    if (r.kind === 'library' && bib) {
      if (pre.w) pre.w.location.href = api.libDetailUrl(bib);
      return undefined;
    }
    if (pre.w) pre.w.close();
    if (r.kind === 'message') await infoDialog('안내', r.text);
  } catch (e) {
    if (pre.w) pre.w.close();
    toast(e.kind === 'login' ? '로그인이 필요해요. 도서관에 로그인한 뒤 다시 시도해 주세요.' : e.message, 'error');
  }
  return undefined;
}

function accessButton(label, fn, bib, { sub, title, ic = 'external', ghost = false } = {}) {
  const btn = h('button', { class: 'btn ' + (ghost ? 'btn-ghost' : 'btn-soft'), type: 'button', title }, icon(ic, 14), label, sub ? h('span', { class: 'btn-sub' }, sub) : null);
  btn.addEventListener('click', async (e) => {
    e.preventDefault();
    btn.disabled = true;
    await runAccess(fn, bib);
    btn.disabled = false;
  });
  return btn;
}

function actionButton(a, bib) {
  if (a.kind === 'abstract') return bib ? h('a', { class: 'btn btn-ghost', href: hrefItem(bib) }, a.label) : null;
  if (a.kind === 'fulltext') return accessButton(a.label, () => api.fullText(a.bibctrlno, a.se), bib, { ic: 'file', title: '원문 뷰어를 새 탭으로 열어요 (인쇄 불가)' });
  if (a.kind === 'eurl') return accessButton(a.label, () => api.eResource(a), bib, { title: '교내망이면 바로, 교외면 도서관 교외접속을 거쳐 열려요' });
  if (a.kind === 'remote') return accessButton(a.label, () => api.remoteAccess(a.url), bib, { title: '교내망이면 바로, 교외면 도서관 교외접속을 거쳐 열려요' });
  return bib ? h('a', { class: 'btn btn-ghost', href: api.libDetailUrl(bib), target: '_blank', rel: 'noopener', title: a.hint || '도서관 사이트에서 열려요' }, a.label, icon('external', 12)) : null;
}

function reserveButtons(copy, bookTitle, onDone) {
  return copy.actions
    .map((a) => ({ a, req: api.parseReserveAction(a.href) }))
    .filter((x) => x.req)
    .map(({ a, req }) => {
      const btn = h('button', { class: 'btn btn-soft reserve', type: 'button' }, a.label || (req.flag === 'reserve' ? '예약' : '대출신청'));
      btn.addEventListener('click', async (e) => {
        e.preventDefault();
        btn.disabled = true;
        const sent = await reserveFlow(req, bookTitle);
        btn.disabled = false;
        if (sent && onDone) onDone();
      });
      return btn;
    });
}

function toast(message, kind = 'ok') {
  const t = h('div', { class: 'toast toast-' + kind, role: kind === 'error' ? 'alert' : 'status' }, icon(kind === 'error' ? 'alert' : 'check', 16), message);
  document.querySelector('.klp.app').append(t);
  requestAnimationFrame(() => t.classList.add('show'));
  setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 300); }, kind === 'error' ? 5000 : 3000);
}

/* ------------------------------------------------------------------ */
/* My Library                                                          */
/* ------------------------------------------------------------------ */

const ymd = (s) => {
  const m = /(\d{4})\D?(\d{2})\D?(\d{2})/.exec(s || '');
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : null;
};
function dday(due, timestamp) {
  const d = ymd(due);
  const today = ymd(timestamp) ?? ymd(new Date().toISOString());
  if (d == null || today == null) return null;
  return Math.round((d - today) / 86400000);
}
function ddayBadge(n) {
  if (n == null) return null;
  if (n < 0) return badge('danger', `${-n}일 연체`);
  if (n === 0) return badge('warn', '오늘 반납');
  return badge(n <= 3 ? 'warn' : 'mute', `D-${n}`);
}
const shortDate = (s) => (s || '').replace(/^\d{4}\./, '').replace(/\.$/, '');

function renewBlockReason(item, timestamp) {
  if (!item.renew) return '연장할 수 없는 자료예요';
  if (timestamp && item.renew[7] === timestamp.slice(0, 8)) return '대출 당일에는 연장할 수 없어요';
  if (item.renewMax != null && item.renewed >= item.renewMax) return '연장 횟수를 모두 썼어요';
  return null;
}

function loanCard(item, data, reload) {
  const n = dday(item.dueDate, data.timestamp);
  const blocked = renewBlockReason(item, data.timestamp);
  let renewBtn = null;
  if (item.renew || item.renewMax != null) {
    renewBtn = h('button', {
      class: 'btn btn-soft renew', type: 'button', disabled: !!blocked, title: blocked || '반납예정일을 연장해요',
    }, '연장', item.renewMax != null ? h('span', { class: 'btn-sub' }, `${item.renewed}/${item.renewMax}`) : null);
    renewBtn.addEventListener('click', async () => {
      const ok = await confirmDialog({
        title: '대출을 연장할까요?',
        body: `‘${item.title}’ · 지금 반납예정일 ${item.dueDate}${item.renewMax != null ? ` · 연장 ${item.renewed}/${item.renewMax}회 사용` : ''}`,
        confirmText: '연장하기',
      });
      if (!ok) return;
      renewBtn.disabled = true;
      renewBtn.replaceChildren(h('span', { class: 'spinner' }), '연장 중…');
      try {
        await api.renewLoan(item.renew, data.timestamp);
        toast('연장했어요. 바뀐 반납예정일을 불러올게요.');
        reload();
      } catch (e) {
        toast(e.message, 'error');
        reload();
      }
    });
  }
  return h('article', { class: 'loan' },
    coverEl(item.bib ? coverCache.get(item.bib.id) : null, '', 'loan-cover'),
    h('div', { class: 'loan-body' },
      item.bib ? h('a', { class: 'loan-title', href: hrefItem(item.bib) }, item.title) : h('span', { class: 'loan-title' }, item.title),
      h('p', { class: 'loan-meta' }, [item.place, item.loanDate ? `${shortDate(item.loanDate)} 대출` : null].filter(Boolean).join(' · '))),
    h('div', { class: 'loan-side' },
      h('div', { class: 'loan-due' }, ddayBadge(n), h('span', { class: 'faint small' }, `${shortDate(item.dueDate)}까지`)),
      renewBtn));
}

function reserveCard(item, reload) {
  let cancelBtn = null;
  if (item.cancel) {
    cancelBtn = h('button', { class: 'btn btn-ghost', type: 'button' }, '예약 취소');
    cancelBtn.addEventListener('click', async () => {
      const ok = await confirmDialog({ title: '예약을 취소할까요?', body: `‘${item.title}’`, confirmText: '예약 취소', danger: true });
      if (!ok) return;
      cancelBtn.disabled = true;
      try {
        await api.cancelReservation(item.cancel);
        toast('예약을 취소했어요.');
      } catch (e) {
        toast(e.message, 'error');
      }
      reload();
    });
  }
  return h('article', { class: 'loan' },
    coverEl(item.bib ? coverCache.get(item.bib.id) : null, '', 'loan-cover'),
    h('div', { class: 'loan-body' },
      item.bib ? h('a', { class: 'loan-title', href: hrefItem(item.bib) }, item.title) : h('span', { class: 'loan-title' }, item.title),
      h('p', { class: 'loan-meta' }, [item.place, item.requested ? `${shortDate(item.requested)} 신청` : null, item.pickup ? `수령 ${item.pickup}` : null].filter(Boolean).join(' · '))),
    h('div', { class: 'loan-side' },
      h('div', { class: 'loan-due' }, badge(/도착|대출가능/.test(item.status) ? 'ok' : 'info', item.status || '예약'), item.rank ? h('span', { class: 'faint small' }, `순위 ${item.rank}`) : null),
      cancelBtn));
}

function historyRow(item) {
  return h('li', { class: 'hist' },
    item.bib ? h('a', { class: 'hist-title', href: hrefItem(item.bib) }, item.title) : h('span', { class: 'hist-title' }, item.title),
    h('span', { class: 'hist-dates faint' }, `${shortDate(item.loanDate)} → ${item.returnedOn ? shortDate(item.returnedOn) : shortDate(item.dueDate) + ' 예정'}`),
    badge(/반납/.test(item.status) ? 'mute' : statusKind(item.status) === 'mute' ? 'info' : statusKind(item.status), item.status || '-'));
}

function asyncSection(title, load, render, { emptyText, extraHead } = {}) {
  const body = h('div', { class: 'sec-body' });
  const countEl = h('span', { class: 'group-count' });
  const reload = async () => {
    body.replaceChildren(h('p', { class: 'loading' }, h('span', { class: 'spinner' }), '불러오는 중…'));
    try {
      const data = await load();
      countEl.textContent = data.items.length ? `${data.items.length}` : '';
      body.replaceChildren(data.items.length ? render(data, reload) : h('div', { class: 'empty soft' }, h('p', null, emptyText || '없어요.')));
      return data;
    } catch (e) {
      body.replaceChildren(e.kind === 'login' ? loginCard(true) : errorView(e, reload));
      return null;
    }
  };
  const el = h('section', { class: 'd-sec' }, h('div', { class: 'sec-head' }, h('h2', { class: 'sec-title' }, title, countEl), extraHead || null), body);
  return { el, reload };
}

function homeLoans() {
  const box = h('div', { class: 'sec-body' }, h('p', { class: 'loading' }, h('span', { class: 'spinner' }), '대출 현황을 불러오는 중…'));
  const load = async () => {
    try {
      const data = await api.myLoans('now');
      data.items.sort((a, b) => (ymd(a.dueDate) || 0) - (ymd(b.dueDate) || 0));
      box.replaceChildren(data.items.length
        ? h('div', { class: 'panel loans' },
          data.items.slice(0, 3).map((it) => loanCard(it, data, load)),
          data.items.length > 3 ? h('a', { class: 'loan-more', href: '#/my' }, `${data.items.length - 3}권 더 보기`, icon('arrow', 14)) : null)
        : h('div', { class: 'empty soft' }, h('p', null, '지금 빌린 책이 없어요.')));
    } catch (e) {
      box.replaceChildren(e.kind === 'login' ? loginCard(true)
        : h('a', { class: 'my-teaser', href: '#/my' }, icon('book', 18), h('span', null, '대출 현황은 내 서재에서 볼 수 있어요.')));
    }
  };
  load();
  return box;
}

async function viewMy() {
  document.title = '내 서재 · Library Plus';
  const login = await refreshLogin(true);
  const head = h('div', { class: 'sec-head' },
    h('h1', { class: 'heading' }, '내 서재'),
    h('div', { class: 'head-tools' },
      h('a', { class: 'btn btn-ghost', href: api.LIB + '/myLibrary/myLoan.do', target: '_blank', rel: 'noopener' }, '도서관 My Library', icon('external', 12))));
  if (!login.loggedIn) return h('div', { class: 'narrow' }, head, loginCard());

  const stats = h('div', { class: 'stats' });
  const paintStats = (loans, holds) => {
    const due = loans ? loans.items.map((it) => dday(it.dueDate, loans.timestamp)).filter((n) => n != null).sort((a, b) => a - b) : [];
    const overdue = due.filter((n) => n < 0).length;
    stats.replaceChildren(
      h('div', { class: 'stat' }, h('span', { class: 'stat-label' }, '대출 중'), h('span', { class: 'stat-value' }, loans ? `${loans.items.length}권` : '–')),
      h('div', { class: 'stat' + (overdue ? ' danger' : due.length && due[0] <= 3 ? ' warn' : '') },
        h('span', { class: 'stat-label' }, overdue ? '연체' : '가장 빠른 반납'),
        h('span', { class: 'stat-value' }, overdue ? `${overdue}권` : due.length ? (due[0] === 0 ? '오늘' : `D-${due[0]}`) : '–')),
      h('div', { class: 'stat' }, h('span', { class: 'stat-label' }, '예약'), h('span', { class: 'stat-value' }, holds ? `${holds.items.length}건` : '–')));
  };
  paintStats(null, null);

  let loansData = null;
  let holdsData = null;
  const loans = asyncSection('대출 중', async () => {
    loansData = await api.myLoans('now');
    loansData.items.sort((a, b) => (ymd(a.dueDate) || 0) - (ymd(b.dueDate) || 0));
    paintStats(loansData, holdsData);
    return loansData;
  }, (data, reload) => h('div', { class: 'panel loans' }, data.items.map((it) => loanCard(it, data, reload))), { emptyText: '지금 빌린 책이 없어요.' });

  const holds = asyncSection('예약', async () => {
    holdsData = await api.myReservations('now');
    paintStats(loansData, holdsData);
    return holdsData;
  }, (data, reload) => h('div', { class: 'panel loans' }, data.items.map((it) => reserveCard(it, reload))), { emptyText: '예약한 책이 없어요. 대출 중인 책은 도서관 사이트의 상세 화면에서 예약할 수 있어요.' });

  // History loads only when opened.
  let page = 1;
  const histBody = h('div', { class: 'sec-body' });
  const loadHistory = async () => {
    histBody.replaceChildren(h('p', { class: 'loading' }, h('span', { class: 'spinner' }), '불러오는 중…'));
    try {
      const data = await api.myLoans('all', page);
      const pager = data.pages > 1 ? h('div', { class: 'pager' },
        h('button', { class: 'pg pg-arrow', type: 'button', disabled: page <= 1, onclick: () => { page -= 1; loadHistory(); } }, icon('left')),
        h('span', { class: 'pg cur' }, `${page} / ${data.pages}`),
        h('button', { class: 'pg pg-arrow', type: 'button', disabled: page >= data.pages, onclick: () => { page += 1; loadHistory(); } }, icon('right'))) : null;
      histBody.replaceChildren(data.items.length ? h('ul', { class: 'panel hist-list' }, data.items.map(historyRow)) : h('p', { class: 'faint' }, '대출 이력이 없어요.'), pager);
    } catch (e) {
      histBody.replaceChildren(errorView(e, loadHistory));
    }
  };
  const history = h('details', { class: 'd-sec history' },
    h('summary', { class: 'sec-title history-toggle' }, '대출 이력', icon('down', 16)),
    histBody);
  history.addEventListener('toggle', () => { if (history.open && !histBody.childElementCount) loadHistory(); });

  loans.reload();
  holds.reload();
  return h('div', { class: 'narrow my' }, head, stats, loans.el, holds.el, history,
    h('p', { class: 'faint small' }, '다른 대학 도서관(STAR Library) 대출·예약은 도서관 My Library에서 확인할 수 있어요.'));
}

/* ------------------------------------------------------------------ */
/* 둘러보기                                                             */
/* ------------------------------------------------------------------ */

// Genres are subject-heading searches (Korean + LCSH terms, OR-ed).
const GENRES = [
  { id: 'novel', label: '소설', sub: '한국·외국 소설', terms: ['소설', 'Fiction'] },
  { id: 'sf', label: 'SF', sub: '과학소설', terms: ['Science fiction', '과학소설'] },
  { id: 'fantasy', label: '판타지', sub: '판타지 소설', terms: ['Fantasy fiction', '판타지'] },
  { id: 'mystery', label: '추리·스릴러', sub: '미스터리', terms: ['추리소설', 'Detective and mystery stories', '스릴러'] },
  { id: 'essay', label: '에세이', sub: '수필·산문', terms: ['수필', '에세이'] },
  { id: 'poetry', label: '시', sub: '시집', terms: ['시집', 'Poetry', '한국 현대시'] },
  { id: 'comics', label: '만화', sub: '그래픽노블', terms: ['만화', 'Graphic novels', 'Comic books, strips, etc'] },
  { id: 'self', label: '자기계발', sub: '습관·성장', terms: ['자기계발', 'Self-actualization (Psychology)'] },
  { id: 'psych', label: '심리', sub: '심리학', terms: ['심리학', 'Psychology'] },
  { id: 'philosophy', label: '철학', sub: '인문·사상', terms: ['철학', 'Philosophy'] },
  { id: 'history', label: '역사', sub: '세계사·한국사', terms: ['역사', 'History'] },
  { id: 'economy', label: '경제·경영', sub: '비즈니스', terms: ['경제', '경영', 'Economics'] },
  { id: 'popsci', label: '교양 과학', sub: '대중 과학', terms: ['Popular works', '교양과학', '과학 교양'] },
  { id: 'ai', label: '인공지능', sub: 'AI·머신러닝', terms: ['Artificial intelligence', '인공지능'] },
  { id: 'art', label: '예술', sub: '미술·디자인', terms: ['미술', 'Art', '예술'] },
  { id: 'travel', label: '여행', sub: '여행기·가이드', terms: ['여행', 'Travel'] },
  { id: 'cooking', label: '요리', sub: '레시피', terms: ['요리', 'Cooking'] },
];

// Themed shelves (소장위치 codes from the library's own facet).
const SHELVES = [
  { code: '4120', label: '트래블존', place: '학술문화관 1층' },
  { code: '4330', label: '노벨상도서', place: '학술문화관 3층' },
  { code: '4439', label: '스페셜도서 · AI', place: '학술문화관 4층' },
  { code: '4440', label: '스페셜도서 · 자연', place: '학술문화관 4층' },
  { code: '4441', label: '스페셜도서 · 문화', place: '학술문화관 4층' },
  { code: '4431', label: '스페셜도서 · Art', place: '학술문화관 4층' },
  { code: '4430', label: '스페셜도서 · EFL', place: '학술문화관 4층' },
  { code: '4140', label: 'K-서재 · 교수저역서', place: '학술문화관 1층' },
  { code: '4167', label: 'K-서재 · 노벨물리학상', place: '학술문화관 1층' },
  { code: '4320', label: '지정도서', place: '학술문화관 3층' },
  { code: '2118', label: '신간도서', place: '문지도서관 1층' },
  { code: '2117', label: '언어·문학도서', place: '문지도서관 1층' },
  { code: '0010', label: '교양 서가', place: '서울 경영대학도서관' },
];

const POPULAR = [
  { se: 'culture', label: '교양 인기도서' },
  { se: 'literature', label: '문학 인기도서' },
  { se: 'major', label: '전공 인기도서' },
];

const BROWSE_SORTS = {
  new: { label: '최신 출판순', order: 'PUBYEAR', flag: 'desc' },
  old: { label: '오래된 출판순', order: 'PUBYEAR', flag: 'asc' },
  title: { label: '자료명순', order: 'TITLE_SORT', flag: 'asc' },
  rel: { label: '정확도순', order: '', flag: 'desc' },
};

const hrefBrowse = (params) => '#/browse' + (params ? '?' + new URLSearchParams(params).toString() : '');

function bookCard({ bib, title, author, year, cover, isbn, rank }) {
  if (bib && cover) coverCache.set(bib.id, cover);
  const src = cover || (bib ? coverCache.get(bib.id) : null);
  return h('a', { class: 'book-card', href: bib ? hrefItem(bib) : '#', 'data-isbn': !src && isbn ? isbn : null, 'data-bib': bib ? bib.id : null },
    h('span', { class: 'book-cover' }, coverEl(src, '', 'grid'), rank ? h('span', { class: 'rank' }, String(rank)) : null),
    h('span', { class: 'book-title' }, title),
    h('span', { class: 'book-meta' }, [author, year].filter(Boolean).join(' · ')));
}

// Fill in covers the list didn't have, using the library's own ISBN cover lookup.
function fillCovers(root) {
  const cards = Array.from(root.querySelectorAll('.book-card[data-isbn]'));
  if (!cards.length) return;
  api.covers(cards.map((c) => c.dataset.isbn)).then((map) => {
    for (const c of cards) {
      const src = map[c.dataset.isbn];
      if (!src) continue;
      if (c.dataset.bib) coverCache.set(c.dataset.bib, src);
      c.querySelector('.book-cover').firstChild.replaceWith(coverEl(src, '', 'grid'));
      c.removeAttribute('data-isbn');
    }
  });
}

function viewBrowseHome() {
  document.title = '둘러보기 · Library Plus';
  return h('div', { class: 'wide browse' },
    h('div', null,
      h('h1', { class: 'heading' }, '둘러보기'),
      h('p', { class: 'sub' }, '검색어 없이 장르, 서가, 새로 들어온 책으로 찾아보세요.')),
    h('section', { class: 'd-sec' },
      h('h2', { class: 'sec-title' }, '장르'),
      h('div', { class: 'genre-grid' }, GENRES.map((g, i) => h('a', { class: 'genre-tile tone-' + (i % 6), href: hrefBrowse({ genre: g.id }) },
        h('span', { class: 'genre-label' }, g.label), h('span', { class: 'genre-sub' }, g.sub))))),
    h('section', { class: 'd-sec' },
      h('h2', { class: 'sec-title' }, '새로 들어온 책 · 인기 대출'),
      h('div', { class: 'feature-grid' },
        h('a', { class: 'feature-card', href: hrefBrowse({ new: '1' }) }, icon('sparkle', 20), h('span', { class: 'feature-title' }, '최근 1개월 신착'), h('span', { class: 'feature-sub' }, '이번 달 들어온 책')),
        h('a', { class: 'feature-card', href: hrefBrowse({ new: '3' }) }, icon('sparkle', 20), h('span', { class: 'feature-title' }, '최근 3개월 신착'), h('span', { class: 'feature-sub' }, '조금 더 넓게')),
        POPULAR.map((p) => h('a', { class: 'feature-card', href: hrefBrowse({ popular: p.se }) }, icon('trophy', 20), h('span', { class: 'feature-title' }, p.label), h('span', { class: 'feature-sub' }, '도서관 대출 순위'))))),
    h('section', { class: 'd-sec' },
      h('h2', { class: 'sec-title' }, '서가별'),
      h('div', { class: 'shelf-grid' }, SHELVES.map((s) => h('a', { class: 'shelf-tile', href: hrefBrowse({ shelf: s.code }) },
        icon('shelf', 18), h('span', null, h('span', { class: 'shelf-tile-label' }, s.label), h('span', { class: 'shelf-tile-place' }, s.place)))))));
}

async function viewBrowseList(params) {
  const genre = GENRES.find((g) => g.id === params.get('genre'));
  const shelf = SHELVES.find((s) => s.code === params.get('shelf')) || (params.get('shelf') ? { code: params.get('shelf'), label: '서가', place: '' } : null);
  const months = params.get('new');
  const pop = POPULAR.find((p) => p.se === params.get('popular'));
  const sortKey = BROWSE_SORTS[params.get('sort')] ? params.get('sort') : 'new';
  const sort = BROWSE_SORTS[sortKey];
  const paper = params.get('paper') !== '0';
  const listView = params.get('view') !== 'cover'; // 목록 unless 표지 was picked

  const back = h('a', { class: 'back linklike small', href: hrefBrowse() }, icon('left', 14), '둘러보기');

  if (pop) {
    document.title = `${pop.label} · Library Plus`;
    const items = await api.popular(pop.se);
    const grid = h('div', { class: 'book-grid' }, items.map((it) => bookCard({ ...it, year: it.publisher })));
    fillCovers(grid);
    return h('div', { class: 'wide browse' }, back,
      h('div', null, h('h1', { class: 'heading' }, pop.label), h('p', { class: 'sub' }, '도서관 메인에 나오는 대출 순위예요.')),
      items.length ? grid : h('div', { class: 'empty soft' }, h('p', null, '지금은 순위 정보가 없어요.')));
  }

  let title;
  let subtitle;
  let libParams;
  let canPaper = false;
  if (genre) {
    title = genre.label;
    subtitle = `주제어: ${genre.terms.join(', ')}`;
    libParams = api.subjectParams(genre.terms, { paper, order: sort.order, flag: sort.flag });
    canPaper = true;
  } else if (shelf) {
    title = shelf.label;
    subtitle = shelf.place;
    libParams = api.shelfParams(shelf.code, { order: sort.order || 'PUBYEAR', flag: sort.flag });
  } else if (months) {
    title = `최근 ${months}개월 신착`;
    subtitle = '도서관에 새로 들어온 책';
    libParams = api.newArrivalParams({ months, paper });
    if (sort.order) libParams = api.P.sort(libParams, sort.order, sort.flag);
    canPaper = true;
  } else {
    return viewBrowseHome();
  }
  document.title = `${title} · Library Plus`;

  // 목록 (default) = the full search-result page (filters on
  // the left, 소장위치·대출 상태, pages) for the same books, kept under this
  // header; its filter/sort/page links carry the library query in `lib`.
  const browseKeys = Object.fromEntries([...new URLSearchParams(params)].filter(([k]) => k !== 'view' && k !== 'lib'));
  const viewTabs = h('nav', { class: 'seg', 'aria-label': '보기 방식' },
    h('a', { class: 'seg-btn', href: hrefBrowse(browseKeys), 'aria-current': listView ? 'page' : null }, icon('filter', 14), '목록'),
    h('a', { class: 'seg-btn', href: hrefBrowse({ ...browseKeys, view: 'cover' }), 'aria-current': listView ? null : 'page' }, icon('book', 14), '표지'));
  if (listView) {
    const lib = params.get('lib');
    const lm = await api.search(lib ? [...new URLSearchParams(lib)] : sized(libParams));
    const link = (p) => hrefBrowse({ ...browseKeys, lib: new URLSearchParams(p).toString() });
    return searchLayout(lm, {
      link,
      header: [back, h('div', null, h('h1', { class: 'heading' }, title), h('p', { class: 'sub' }, subtitle)), viewTabs],
    });
  }

  const m = await api.search(libParams);
  const items = m.groups.flatMap((g) => g.items).filter((it) => it.bib);
  const total = m.paging ? m.paging.count : items.length;

  const setParam = (k, v) => {
    const p = new URLSearchParams(params);
    if (v == null) p.delete(k); else p.set(k, v);
    location.hash = hrefBrowse(Object.fromEntries(p));
  };
  const sortSelect = h('select', { class: 'select', 'aria-label': '정렬' },
    Object.entries(BROWSE_SORTS).filter(([k]) => !(shelf || months) || k !== 'rel')
      .map(([k, s]) => h('option', { value: k, selected: k === sortKey }, s.label)));
  sortSelect.addEventListener('change', () => setParam('sort', sortSelect.value));
  const paperToggle = canPaper ? h('label', { class: 'switch' },
    h('input', { type: 'checkbox', checked: paper, onchange: (e) => setParam('paper', e.target.checked ? null : '0') }),
    h('span', { class: 'switch-ui', 'aria-hidden': 'true' }), '종이책만') : null;

  const card = (it) => bookCard({ bib: it.bib, title: it.titleText, author: it.author, year: it.year, cover: it.cover, isbn: it.isbn });
  const grid = h('div', { class: 'book-grid' }, items.map(card));
  fillCovers(grid);

  let page = m.paging ? m.paging.current : 1;
  const lastPage = m.paging ? m.paging.total : 1;
  let moreBtn = null;
  if (page < lastPage) {
    moreBtn = h('button', { class: 'btn btn-ghost more-btn', type: 'button' }, '더 보기');
    moreBtn.addEventListener('click', async () => {
      moreBtn.disabled = true;
      moreBtn.replaceChildren(h('span', { class: 'spinner' }), '불러오는 중…');
      try {
        const next = await api.search(api.P.page(m.base, page + 1));
        page += 1;
        const add = next.groups.flatMap((g) => g.items).filter((it) => it.bib).map(card);
        const frag = h('div', null, add);
        fillCovers(frag);
        grid.append(...frag.childNodes);
        if (page >= lastPage) moreBtn.remove();
        else { moreBtn.disabled = false; moreBtn.replaceChildren('더 보기'); }
      } catch (e) {
        moreBtn.disabled = false;
        moreBtn.replaceChildren('다시 시도');
        toast(e.message, 'error');
      }
    });
  }

  return h('div', { class: 'wide browse' }, back,
    h('div', { class: 'summary' },
      h('div', null, h('h1', { class: 'heading' }, title), h('p', { class: 'sub' }, `${fmt(total)}권 · ${subtitle}`)),
      h('div', { class: 'browse-tools' }, paperToggle, sortSelect)),
    viewTabs,
    items.length ? grid : h('div', { class: 'empty soft' }, h('p', null, canPaper && paper ? '종이책이 없어요. "종이책만"을 끄면 전자책도 보여요.' : '책이 없어요.')),
    moreBtn);
}

function viewBrowse(params) {
  return ['genre', 'shelf', 'new', 'popular'].some((k) => params.has(k)) ? viewBrowseList(params) : viewBrowseHome();
}

/* ------------------------------------------------------------------ */
/* 협업공간                                                             */
/* ------------------------------------------------------------------ */

// Clicker is always opened through the library page (launch.js), the same way
// the library's own 협업공간 button does it. For the in-app timetable the app
// opens that tab in the background and asks it (clicker-page.js, bridge mode)
// to run Clicker's own requests from Clicker's own page — the app never talks
// to Clicker directly.
const spaceLaunchUrl = (roomNo, bridgeMode) =>
  `${api.LIB}/main.do#klp-space=${encodeURIComponent(roomNo)}${bridgeMode ? '&bridge=1' : ''}`;

let bridge = null; // { tabId, listener, pending }

function closeBridge() {
  if (!bridge) return;
  const { tabId, listener } = bridge;
  bridge = null;
  chrome.runtime.onMessage.removeListener(listener);
  if (tabId != null) chrome.tabs.remove(tabId).catch(() => {});
}

function openBridge(roomNo, onEvent) {
  closeBridge();
  const b = { tabId: null, listener: null, pending: [] };
  b.listener = (msg, sender) => {
    if (!msg || msg.type !== 'klp:bridge' || !sender.tab) return;
    if (b.tabId == null) { b.pending.push([msg, sender.tab.id]); return; }
    if (sender.tab.id === b.tabId) onEvent(msg);
  };
  chrome.runtime.onMessage.addListener(b.listener);
  bridge = b;
  chrome.tabs.create({ url: spaceLaunchUrl(roomNo, true), active: false }).then((tab) => {
    if (bridge !== b) { chrome.tabs.remove(tab.id).catch(() => {}); return; }
    b.tabId = tab.id;
    for (const [m, id] of b.pending) if (id === tab.id) onEvent(m);
    b.pending = [];
  });
  return b;
}

function bridgeSend(msg) {
  return new Promise((resolve, reject) => {
    if (!bridge || bridge.tabId == null) { reject(Object.assign(new Error('예약 시스템 연결이 끊겼어요.'), { kind: 'session' })); return; }
    chrome.tabs.sendMessage(bridge.tabId, msg, (resp) => {
      if (chrome.runtime.lastError || !resp) { reject(Object.assign(new Error('예약 시스템 연결이 끊겼어요.'), { kind: 'session' })); return; }
      if (resp.ok) resolve(resp.data);
      else reject(Object.assign(new Error(resp.error || '예약 시스템이 요청을 처리하지 못했어요.'), { kind: resp.kind }));
    });
  });
}

const bridgeApi = {
  matrix: (...args) => bridgeSend({ type: 'klp:api', method: 'matrix', args }),
  prepare: (...args) => bridgeSend({ type: 'klp:api', method: 'prepare', args }),
  searchUsers: (...args) => bridgeSend({ type: 'klp:api', method: 'searchUsers', args }),
  checkAttendee: (...args) => bridgeSend({ type: 'klp:api', method: 'checkAttendee', args }),
  book: (...args) => bridgeSend({ type: 'klp:api', method: 'book', args }),
  myBookings: () => bridgeSend({ type: 'klp:api', method: 'myBookings', args: [] }),
  cancel: (...args) => bridgeSend({ type: 'klp:api', method: 'cancel', args }),
};

const dayLabel = (iso) => {
  const [y, m, d] = iso.split('-').map(Number);
  return `${m}월 ${d}일 (${'일월화수목금토'[new Date(y, m - 1, d).getDay()]})`;
};
const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const BOOKING_TONE = { info: 'info', success: 'ok', warning: 'warn', primary: 'info', danger: 'mute', default: 'mute' };

window.addEventListener('pagehide', closeBridge);

// The 협업공간 page: one tab to pick a space and book, one for 내 예약.
function spacesTop(active) {
  return [
    h('div', { class: 'sec-head' },
      h('div', null,
        h('h1', { class: 'heading' }, '협업공간 예약'),
        h('p', { class: 'sub' }, '시간표를 보고 빈 칸을 누르면 바로 예약해요. 예약 시스템(Clicker) 화면을 볼 필요 없이, 예약은 거기에 그대로 들어가요.'))),
    h('nav', { class: 'seg', 'aria-label': '협업공간' },
      h('a', { class: 'seg-btn', href: '#/spaces', 'aria-current': active === 'list' ? 'page' : null }, icon('calendar', 14), '공간 · 예약하기'),
      h('a', { class: 'seg-btn', href: '#/spaces?tab=mine', 'aria-current': active === 'mine' ? 'page' : null }, icon('user', 14), '내 예약')),
  ];
}

// One space's timetable (`#/spaces?room=N`), or with mineOnly the 내 예약 tab
// (`#/spaces?tab=mine`). Both talk to Clicker through the same hidden tab;
// 내 예약 needs no agreeing, so it reads the list from the 유의사항 page.
async function viewTimetable(params, { mineOnly = false } = {}) {
  const [login, list] = await Promise.all([refreshLogin(true), api.spaces().catch(() => [])]);
  // Any space's ticket opens the same Clicker account; 내 예약 uses the first.
  const roomNo = mineOnly ? (list[0] && list[0].roomNo) || '1' : params.get('room');
  const space = list.find((s) => s.roomNo === roomNo) || { name: '협업공간', building: '', maxMin: '', hours: '' };
  document.title = mineOnly ? '내 예약 · Library Plus' : `${space.name} 시간표 · Library Plus`;
  // Representative image beside the title: the floor map, or a room photo
  // once the timetable shows one exists. Click → large view.
  const maps = mineOnly ? [] : spaceMaps(space.building, space.name);
  let gallery = maps.slice();
  const thumbImg = maps.length ? h('img', { src: maps[0].src, alt: maps[0].caption }) : null;
  const thumbCap = maps.length ? h('span', { class: 'media-cap' }, icon('pin', 12), `${floorsLabel(maps)} 안내도`) : null;
  const thumb = maps.length ? h('button', {
    class: 'tt-media', type: 'button', title: '크게 보기', 'aria-label': `${space.name} 안내도·사진 크게 보기`,
    onclick: () => imageGallery(document.querySelector('.klp.app'), `${space.building} ${space.name}`, gallery),
  }, thumbImg, thumbCap) : null;
  let photoPicked = false;
  const onRooms = async (rooms, prefix) => {
    if (photoPicked || !thumb) return;
    photoPicked = true;
    for (const r of rooms) {
      if (r.photo && await checkPhoto(r.photo)) {
        const short = prefix ? r.name.slice(prefix.length) : r.name;
        thumbImg.src = r.photo;
        thumbImg.alt = `${short} 사진`;
        thumbCap.replaceChildren(icon('image', 12), `${short} 사진 · 안내도`);
        gallery = [{ src: r.photo, caption: `${short} 사진` }, ...maps];
        return;
      }
    }
  };
  const head = mineOnly ? spacesTop('mine') : h('div', { class: 'tt-head' },
    h('a', { class: 'back linklike small', href: '#/spaces' }, icon('left', 14), '협업공간'),
    h('div', { class: 'tt-head-row' },
      h('div', null,
        h('p', { class: 'space-building' }, space.building),
        h('h1', { class: 'heading' }, space.name),
        h('p', { class: 'sub' }, [space.maxMin ? `1회 최대 ${space.maxMin}분` : null, space.hours || null].filter(Boolean).join(' · '))),
      thumb));
  if (!login.loggedIn) return h('div', { class: mineOnly ? 'narrow' : 'wide' }, head, loginCard());

  const body = h('div', { class: 'tt-body' }); // terms → timetable
  const minePanel = h('div', { class: 'tt-body' }); // 내 예약 list
  // Connection progress and errors show where the user is looking.
  const statusEl = mineOnly ? minePanel : body;
  // Where the hidden Clicker tab has got to. Every step reports in; a step
  // that stays silent for 25 s is named in the error so it is clear where it
  // stopped, and the tab is kept so it can be looked at.
  const STEPS = {
    start: ['예약 시스템에 연결하는 중…', '연결용 탭 열기'],
    library: ['도서관에서 예약 시스템 입장권을 받는 중…', '도서관에서 입장권 받기'],
    ticket: ['예약 시스템으로 들어가는 중…', '예약 시스템으로 이동'],
    clicker: ['예약 시스템 화면을 읽는 중…', '예약 시스템 화면 읽기'],
    agree: ['시간표를 여는 중…', '시간표 열기'],
  };
  const HINT = '탭 줄에 연결용 탭이 하나 생겨요. 건드리지 않아도 되고, 이 화면을 나가면 저절로 닫혀요.';
  let mine = null; // this view's bridge (a later visit to the same route replaces it)
  let step = 'start';
  let shown = 'wait'; // 'wait' | 'terms' | 'ready' | 'mine' | 'error'
  let notice = '';
  let timer = null;
  let connected = false; // the Clicker tab is on a page that answers requests
  let tt = null; // the mounted timetable
  let mineToken = 0;
  const current = () => mine != null && bridge === mine;
  const wait = (key) => {
    step = key;
    shown = 'wait';
    clearTimeout(timer);
    statusEl.replaceChildren(h('div', { class: 'state' },
      h('span', { class: 'spinner big' }),
      h('p', null, STEPS[key][0]),
      notice ? h('p', { class: 'small' }, '예약 시스템 안내: ', notice) : null,
      h('p', { class: 'faint small' }, HINT)));
    timer = setTimeout(() => {
      if (!current()) return;
      fail(notice ? `예약 시스템 안내: ${notice}` : '예약 시스템이 응답하지 않아요.',
        { keepTab: true, detail: `멈춘 단계: ${STEPS[step][1]}` });
    }, 25000);
  };
  const fallback = () => h('a', { class: 'btn btn-ghost', href: spaceLaunchUrl(roomNo), target: '_blank', rel: 'noopener' }, 'Clicker 화면으로 열기', icon('external', 12));
  function fail(message, { keepTab = false, detail = '' } = {}) {
    clearTimeout(timer);
    shown = 'error';
    connected = false;
    const tabId = keepTab && current() ? bridge.tabId : null;
    if (tabId == null && bridge === mine) closeBridge();
    statusEl.replaceChildren(h('div', { class: 'state error' },
      icon('alert', 28),
      h('p', { class: 'state-title' }, message),
      detail ? h('p', { class: 'faint small' }, detail) : null,
      tabId != null ? h('p', { class: 'faint small' }, '연결용 탭을 열어 보면 어디서 멈췄는지 보여요. 그 화면을 캡처해서 알려주시면 고칠게요.') : null,
      h('div', { class: 'state-actions' },
        h('button', { class: 'btn btn-soft', type: 'button', onclick: start }, icon('refresh', 14), '다시 연결'),
        tabId != null ? h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => chrome.tabs.update(tabId, { active: true }).catch(() => {}) }, '연결용 탭 보기') : null,
        fallback())));
  }
  function showTerms(lines) {
    clearTimeout(timer);
    shown = 'terms';
    const agree = h('button', { class: 'btn btn-primary', type: 'button' }, '동의하고 시간표 보기');
    agree.addEventListener('click', async () => {
      agree.disabled = true;
      try {
        await bridgeSend({ type: 'klp:agree' });
        connected = false; // the tab is moving to the timetable page
        wait('agree');
      } catch (e) {
        fail(e.message);
      }
    });
    body.replaceChildren(h('section', { class: 'terms' },
      h('h2', { class: 'sec-title' }, '이용 약관 및 동의'),
      h('p', { class: 'faint small' }, '예약 시스템의 유의사항이에요. 대학 내 공동시설을 함께 쓰기 위한 약속이에요.'),
      h('ul', { class: 'terms-list' }, (lines.length ? lines : ['예약 시스템의 유의사항을 지켜 주세요.']).map((l) => h('li', null, l.replace(/^-\s*/, '')))),
      h('div', { class: 'terms-actions' },
        h('a', { class: 'btn btn-ghost', href: '#/spaces' }, '취소'),
        agree)));
  }
  function showTimetable(ymd) {
    clearTimeout(timer);
    shown = 'ready';
    tt = mountTimetable(body, {
      api: bridgeApi,
      firstIso: isoFromYmd(ymd) || todayIso(),
      dialogRoot: document.querySelector('.klp.app'),
      onRooms,
      onSessionLost: () => fail('예약 시스템 연결이 끊겼어요. 다시 연결하면 이어서 예약할 수 있어요.'),
    });
  }
  function onBridgeEvent(msg) {
    if (!current()) return;
    if (msg.event === 'progress' && STEPS[msg.step]) {
      if (shown === 'wait' && step !== 'agree') wait(msg.step);
    } else if (msg.event === 'notice') {
      notice = String(msg.message || '').trim();
      if (shown === 'wait') wait(step); // keep waiting, but show what Clicker said
      else if (shown !== 'error') toast(`예약 시스템 안내: ${notice}`, 'error');
    } else if (msg.event === 'blocked') {
      fail('학교 웹 방화벽이 예약 시스템 접속을 막았어요.', {
        detail: `KAIST Web Service Security 페이지로 이동됐어요${msg.message ? ` (“${msg.message}”)` : ''}. 잠시 뒤 다시 연결하거나 Clicker 화면으로 열어 보세요.`,
      });
    } else if (msg.event === 'terms' || msg.event === 'ready') {
      connected = true;
      if (mineOnly) {
        clearTimeout(timer);
        shown = 'mine';
        paintMine();
      } else if (msg.event === 'terms') showTerms(msg.lines || []);
      else showTimetable(msg.date);
    } else if (msg.event === 'error') {
      fail(notice ? `예약 시스템 안내: ${notice}` : (msg.message || '예약 시스템을 열지 못했어요.'));
    }
  }
  // 내 예약: Clicker's 예약내역 list (all spaces), read through the same tab.
  // It works on the 유의사항 page too, so no agreeing is needed to see it.
  async function paintMine() {
    if (!mineOnly || !connected) return;
    const my = ++mineToken;
    minePanel.replaceChildren(loading('내 예약을 불러오는 중…'));
    try {
      const list = await bridgeApi.myBookings();
      if (my === mineToken) renderMine(list);
    } catch (e) {
      if (my !== mineToken) return;
      if (e.kind === 'session') { fail('예약 시스템 연결이 끊겼어요. 다시 연결하면 이어서 볼 수 있어요.'); return; }
      minePanel.replaceChildren(errorView(e, paintMine));
    }
  }
  function renderMine(list) {
    const active = list.filter((b) => b.cancellable);
    const refresh = h('button', { class: 'btn btn-ghost', type: 'button', onclick: paintMine }, icon('refresh', 14), '새로고침');
    const headEl = h('div', { class: 'sec-head' },
      h('div', null,
        h('h2', { class: 'sec-title' }, '예정된 예약', active.length ? h('span', { class: 'group-count' }, String(active.length)) : null),
        h('p', { class: 'faint small' }, '모든 협업공간의 오늘 이후 예약이에요. 예약 시작 40분 안에 입실하지 않으면 자동 취소돼요.')),
      refresh);
    if (!list.length) {
      minePanel.replaceChildren(headEl, h('div', { class: 'empty soft' }, h('p', null, '오늘 이후 예약이 없어요. 시간표에서 빈 칸을 눌러 예약해 보세요.')));
      return;
    }
    const today = todayIso();
    const days = [];
    for (const b of list) {
      const last = days[days.length - 1];
      if (last && last.date === b.date) last.items.push(b);
      else days.push({ date: b.date, items: [b] });
    }
    minePanel.replaceChildren(headEl, ...days.map((d) => h('section', { class: 'bk-day' },
      h('h3', { class: 'bk-date' }, d.date === today ? `오늘 · ${dayLabel(d.date)}` : dayLabel(d.date)),
      h('div', { class: 'panel' }, d.items.map(bookingRow)))));
  }
  function bookingRow(b) {
    let cancelBtn = null;
    if (b.cancellable) {
      cancelBtn = h('button', { class: 'btn btn-ghost', type: 'button' }, '예약 취소');
      cancelBtn.addEventListener('click', async () => {
        const ok = await confirmDialog({
          title: '예약을 취소할까요?',
          body: `${b.room} · ${dayLabel(b.date)} ${b.start}–${b.end}. 취소하면 되돌릴 수 없어요.`,
          confirmText: '예약 취소',
          danger: true,
        });
        if (!ok) return;
        cancelBtn.disabled = true;
        cancelBtn.replaceChildren(h('span', { class: 'spinner' }), '취소 중…');
        try {
          const after = await bridgeApi.cancel(b.id);
          toast('예약을 취소했어요.');
          renderMine(after);
          if (tt && shown === 'ready') tt.render();
        } catch (e) {
          if (e.kind === 'session') { fail('예약 시스템 연결이 끊겼어요. 다시 연결한 뒤 확인해 주세요.'); return; }
          toast(e.message, 'error');
          paintMine();
        }
      });
    }
    return h('article', { class: 'bk' + (b.cancellable ? '' : ' bk-past') },
      h('div', { class: 'bk-body' },
        h('p', { class: 'bk-time' }, `${b.start}–${b.end}`),
        h('p', { class: 'bk-room' }, b.room)),
      h('div', { class: 'bk-side' }, badge(BOOKING_TONE[b.tone] || 'mute', b.status || '-'), cancelBtn));
  }

  // The Clicker-side scripts only run if Chrome lets this extension onto
  // libit.kaist.ac.kr (site access can be narrowed in Chrome's settings).
  const CLICKER_ORIGINS = ['https://libit.kaist.ac.kr/Clicker/*'];
  // Asked for together so the firewall notice page (only read, see blocked.js)
  // is covered by the same Chrome prompt.
  const REQUEST_ORIGINS = [...CLICKER_ORIGINS, 'https://wfrd.kaist.ac.kr/*'];
  function askAccess() {
    clearTimeout(timer);
    shown = 'error';
    const allow = h('button', { class: 'btn btn-primary', type: 'button' }, '예약 시스템 접근 허용');
    const note = h('p', { class: 'faint small', hidden: '' }, '허용되지 않았어요. chrome://extensions → KAIST Library Plus 세부정보 → 사이트 액세스를 ‘모든 사이트에서’로 바꿔 주세요. 이 확장 프로그램이 요청한 KAIST 사이트(library, libit, wfrd)에만 적용돼요.');
    allow.addEventListener('click', async () => {
      const granted = await chrome.permissions.request({ origins: REQUEST_ORIGINS }).catch(() => false);
      if (granted) start();
      else note.hidden = false;
    });
    statusEl.replaceChildren(h('div', { class: 'state error' },
      icon('alert', 28),
      h('p', { class: 'state-title' }, 'Chrome이 이 확장 프로그램의 예약 시스템 접근을 막고 있어요.'),
      h('p', { class: 'faint small' }, '확장 프로그램의 사이트 액세스에서 libit.kaist.ac.kr이 빠져 있으면 연결용 탭이 앱에 답할 수 없어요. 아래 버튼을 누르고 Chrome 창에서 허용을 눌러 주세요.'),
      h('div', { class: 'state-actions' }, allow, fallback()),
      note));
  }
  async function start() {
    notice = '';
    connected = false;
    closeBridge();
    mine = null;
    statusEl.replaceChildren(loading(STEPS.start[0]));
    const access = await chrome.permissions.contains({ origins: CLICKER_ORIGINS }).catch(() => true);
    if (!access) { askAccess(); return; }
    mine = openBridge(roomNo, onBridgeEvent);
    wait('start');
  }
  start();

  if (mineOnly) return h('div', { class: 'narrow' }, ...head, minePanel);
  return h('div', { class: 'wide' }, head, body,
    h('div', { class: 'tt-foot' },
      h('a', { class: 'btn btn-ghost', href: '#/spaces?tab=mine' }, icon('user', 14), '내 예약 보기 · 취소'),
      fallback()));
}

// Floor map on top of a space card; click → all floors of that space, large.
function spaceMedia(s) {
  const maps = spaceMaps(s.building, s.name);
  if (!maps.length) return null;
  return h('button', {
    class: 'space-media', type: 'button', title: '크게 보기', 'aria-label': `${s.building} ${s.name} 안내도 크게 보기`,
    onclick: () => imageGallery(document.querySelector('.klp.app'), `${s.building} ${s.name}`, maps),
  }, h('img', { src: maps[0].src, alt: '', loading: 'lazy' }), h('span', { class: 'media-cap' }, icon('pin', 12), `${floorsLabel(maps)} 안내도`));
}

async function viewSpaces(params) {
  if (params && params.get('room')) return viewTimetable(params);
  if (params && params.get('tab') === 'mine') return viewTimetable(params, { mineOnly: true });
  document.title = '협업공간 · Library Plus';
  const [login, list] = await Promise.all([refreshLogin(true), api.spaces().catch(() => [])]);
  const head = spacesTop('list');
  if (!login.loggedIn) return h('div', { class: 'narrow' }, ...head, loginCard());
  if (!list.length) return h('div', { class: 'narrow' }, ...head, errorView(new Error('공간 목록을 불러오지 못했어요.'), () => window.dispatchEvent(new HashChangeEvent('hashchange')), api.LIB + '/main.do'));

  return h('div', { class: 'narrow' }, ...head,
    h('div', { class: 'space-grid' }, list.map((s) => h('article', { class: 'space' },
      spaceMedia(s),
      h('div', { class: 'space-head' },
        h('p', { class: 'space-building' }, s.building),
        h('h2', { class: 'space-name' }, s.name)),
      h('dl', { class: 'space-facts' },
        h('dt', null, '규모'), h('dd', null, s.rooms),
        h('dt', null, '1회 최대'), h('dd', null, s.maxMin ? `${s.maxMin}분` : '-'),
        h('dt', null, '예약 횟수'), h('dd', null, s.limit ? `${s.limit} (1일/30일)` : '-'),
        h('dt', null, '예약 가능'), h('dd', null, s.ahead ? `최대 ${s.ahead}일 전부터` : '-'),
        h('dt', null, '운영'), h('dd', null, s.hours || '-')),
      h('div', { class: 'space-actions' },
        h('a', { class: 'btn btn-primary', href: '#/spaces?room=' + encodeURIComponent(s.roomNo) }, icon('calendar', 14), '시간표 보고 예약'))))),
    h('p', { class: 'faint small' }, '예약·취소 규칙은 도서관 예약 시스템의 안내를 따라요. 예약 시작 40분 안에 입실하지 않으면 자동 취소돼요.'));
}

/* ------------------------------------------------------------------ */
/* Shell & boot                                                        */
/* ------------------------------------------------------------------ */

// 의견·문의 보내기 in the footer: a Google Form. The app version and the screen
// the user was on are filled in (nothing personal goes into the link).
const FEEDBACK_URL = 'https://docs.google.com/forms/d/e/1FAIpQLSdt6TfCd1k2mQYhQpkRKzVAz-XzjCy2r6grkBIQTQ-oemQLRA/viewform';
const FEEDBACK_ENTRY = { version: 'entry.544704706', screen: 'entry.433244723' };
const FEEDBACK_SCREEN = { search: '검색', item: '책 상세', my: '내 서재 (대출·연장·예약)', browse: '둘러보기', spaces: '협업공간 예약' };
function feedbackHref() {
  const q = new URLSearchParams({ usp: 'pp_url', [FEEDBACK_ENTRY.version]: chrome.runtime.getManifest().version });
  const screen = FEEDBACK_SCREEN[parseHash().path];
  if (screen) q.set(FEEDBACK_ENTRY.screen, screen);
  return `${FEEDBACK_URL}?${q}`;
}

const routes = { '': viewHome, search: viewSearch, item: viewItem, my: viewMy, browse: viewBrowse, spaces: viewSpaces };

function boot() {
  const top = searchForm();
  const loginSlot = h('div', { class: 'login-slot' });
  const navHome = h('a', { class: 'nav-link', href: '#/' }, icon('home', 15), h('span', null, '홈'));
  const navMy = h('a', { class: 'nav-link', href: '#/my' }, icon('user', 15), h('span', null, '내 서재'));
  const navBrowse = h('a', { class: 'nav-link', href: '#/browse' }, icon('compass', 15), h('span', null, '둘러보기'));
  const navSpaces = h('a', { class: 'nav-link', href: '#/spaces' }, icon('calendar', 15), h('span', null, '공간'));
  const main = h('main', { class: 'view' });
  const app = h('div', { class: 'klp app' },
    h('header', { class: 'top' },
      h('div', { class: 'top-in' },
        h('a', { class: 'brand', href: '#/' },
          h('span', { class: 'brand-mark' }, 'K'),
          h('span', { class: 'brand-text' }, 'KAIST Library', h('span', { class: 'brand-plus' }, 'Plus'))),
        top.form,
        h('nav', { class: 'nav' }, navHome, navBrowse, navMy, navSpaces, loginSlot))),
    main,
    h('footer', { class: 'foot' },
      h('p', null, 'KAIST Library Plus는 학생이 만든 비공식 도구예요. 이 브라우저 안에서만 동작하고, 내용은 ',
        h('a', { class: 'linklike', href: api.LIB, target: '_blank', rel: 'noopener' }, 'KAIST 도서관'), '에서 그대로 가져와요.'),
      h('p', { class: 'faint small' }, `버전 ${chrome.runtime.getManifest().version}`,
        FEEDBACK_URL ? [' · ', h('a', {
          class: 'linklike', href: FEEDBACK_URL, target: '_blank', rel: 'noopener',
          onclick: (e) => { e.currentTarget.href = feedbackHref(); },
        }, '의견·문의 보내기')] : null)));
  document.body.append(app);

  const paintLogin = (v) => {
    if (!v) { loginSlot.replaceChildren(h('span', { class: 'nav-link faint' }, h('span', { class: 'spinner' }))); return; }
    loginSlot.replaceChildren(v.loggedIn
      ? h('a', { class: 'nav-link ghost', href: api.LOGOUT_URL, target: '_blank', rel: 'noopener', title: '도서관에서 로그아웃' }, h('i', { class: 'dot-ok' }), '로그인됨')
      : h('a', { class: 'nav-link ghost', href: api.LOGIN_URL, target: '_blank', rel: 'noopener' }, icon('login', 15), '로그인'));
  };
  paintLogin(null);
  api.onLoginChange((v) => { loginState.value = v; loginState.checkedAt = Date.now(); paintLogin(v); });

  let token = 0;
  const render = async () => {
    const my = ++token;
    const { path, params } = parseHash();
    const view = routes[path];
    navHome.classList.toggle('active', path === '');
    navMy.classList.toggle('active', path === 'my');
    navBrowse.classList.toggle('active', path === 'browse');
    navSpaces.classList.toggle('active', path === 'spaces');
    if (path !== 'search') top.input.value = '';
    if (!(path === 'spaces' && (params.get('room') || params.get('tab') === 'mine'))) closeBridge();
    if (!view) { location.hash = '#/'; return; }
    main.replaceChildren(loading());
    const ctx = { setQuery: (q) => { if (my === token) top.input.value = q || ''; } };
    try {
      const el = await view(params, ctx);
      if (my !== token) return;
      main.replaceChildren(el);
    } catch (err) {
      if (my !== token) return;
      console.error('[Library Plus]', err);
      const libLink = path === 'search' ? api.libListUrl(params) : path === 'item' && params.get('bib')
        ? api.libDetailUrl({ id: params.get('bib'), se: params.get('se'), ty: params.get('ty') }) : null;
      main.replaceChildren(errorView(err, render, libLink));
    }
    window.scrollTo(0, 0);
  };
  window.addEventListener('hashchange', render);

  // Coming back from the login tab: re-check and refresh views that depend on it.
  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState !== 'visible') return;
    const before = loginState.value && loginState.value.loggedIn;
    const v = await refreshLogin(true);
    paintLogin(v);
    const { path } = parseHash();
    if (before !== v.loggedIn && (path === '' || path === 'my')) render();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return;
    const t = e.target;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    e.preventDefault();
    const input = document.querySelector('.view .search.big .search-input') || top.input;
    input.focus();
    input.select();
  });

  refreshLogin().then(paintLogin);
  render();
}

boot();
