// Library client for the app page.
//
// The app runs at chrome-extension://…/app/index.html. Because the extension has
// host permission for library.kaist.ac.kr, fetch() here goes straight to the
// library with the browser's own cookies — so if you are logged in to the
// library in any tab, the app sees the same session. Nothing is stored or sent
// anywhere else.

import { clean, num } from './dom.js';

export const LIB = 'https://library.kaist.ac.kr';
export const LOGIN_URL = LIB + '/sso/passniLoginSSOPage.do?app=&type=in';
export const LOGOUT_URL = LIB + '/sso/passniLoginSSOPage.do?app=&type=out';
const LIST_PATH = '/search/ctlgSearch/posesn/list.do';
const VIEW_PATH = '/search/ctlgSearch/posesn/view.do';

export const TYPE_FQ = /^\^?FACTD_GROUP_TY:/;
const YEAR_FQ = /^PUBYEAR:\[/;
const YEAR_VIEW = /\s*(\[AND\])?\s*출판년:\([^)]*\)/g;

const $ = (sel, root) => root.querySelector(sel);
const $$ = (sel, root) => Array.from(root.querySelectorAll(sel));
const attr = (el, name) => (el ? el.getAttribute(name) || '' : '');

export class LibraryError extends Error {
  constructor(message, kind) {
    super(message);
    this.kind = kind;
  }
}

/* ------------------------------------------------------------------ */
/* Transport                                                           */
/* ------------------------------------------------------------------ */

let csrf = null;
let lastLogin = null;
const loginListeners = new Set();

export const onLoginChange = (fn) => { loginListeners.add(fn); return () => loginListeners.delete(fn); };
export const getLogin = () => lastLogin;

function remember(doc) {
  const token = ($('meta[name="_csrf"]', doc) || {}).content;
  const header = ($('meta[name="_csrf_header"]', doc) || {}).content;
  if (token) csrf = { token, header: header || 'X-CSRF-TOKEN' };
  const login = parseLogin(doc);
  if (login && (!lastLogin || lastLogin.loggedIn !== login.loggedIn || lastLogin.userId !== login.userId)) {
    lastLogin = login;
    loginListeners.forEach((fn) => fn(login));
  } else if (login) {
    lastLogin = login;
  }
}

// Parse library HTML as inert data. Inline on* handlers are dropped first: they
// could never run here (the extension CSP blocks them), but Chrome would log a
// CSP violation for each one while parsing.
export function parseHtml(html) {
  const safe = String(html || '').replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, '');
  return new DOMParser().parseFromString(safe, 'text/html');
}

function libUrl(path, params) {
  const url = new URL(path, LIB);
  if (params) url.search = new URLSearchParams(params).toString();
  return url;
}

export async function getDoc(path, params) {
  let res;
  try {
    res = await fetch(libUrl(path, params), { credentials: 'include' });
  } catch (e) {
    throw new LibraryError('도서관 서버에 연결하지 못했어요.', 'network');
  }
  if (!res.ok) throw new LibraryError(`도서관 서버가 오류를 돌려줬어요 (${res.status}).`, 'http');
  const doc = parseHtml(await res.text());
  if (!doc.getElementById('container') && /오류가 발생했습니다/.test(doc.body ? doc.body.textContent : '')) {
    throw new LibraryError('도서관이 이 요청을 처리하지 못했어요.', 'error-page');
  }
  remember(doc);
  return doc;
}

async function ensureCsrf() {
  if (!csrf) await getDoc('/main.do');
  return csrf;
}

export async function post(path, data, { as = 'text', retry = true } = {}) {
  const c = await ensureCsrf();
  const headers = {
    'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
    'X-Requested-With': 'XMLHttpRequest',
  };
  if (c) headers[c.header] = c.token;
  let res;
  try {
    res = await fetch(libUrl(path), { method: 'POST', credentials: 'include', headers, body: new URLSearchParams(data) });
  } catch (e) {
    throw new LibraryError('도서관 서버에 연결하지 못했어요.', 'network');
  }
  if ((res.status === 403 || res.status === 401) && retry) {
    csrf = null; // token went stale (e.g. you logged in/out in another tab)
    return post(path, data, { as, retry: false });
  }
  if (!res.ok) throw new LibraryError(`도서관 서버가 오류를 돌려줬어요 (${res.status}).`, 'http');
  return as === 'json' ? res.json() : res.text();
}

async function getJson(path, params) {
  const res = await fetch(libUrl(path, params), { credentials: 'include', headers: { 'X-Requested-With': 'XMLHttpRequest' } });
  if (!res.ok) throw new LibraryError(`도서관 서버가 오류를 돌려줬어요 (${res.status}).`, 'http');
  return res.json();
}

/* ------------------------------------------------------------------ */
/* Small parsing helpers                                               */
/* ------------------------------------------------------------------ */

export function parseJsCall(href) {
  const m = /^\s*javascript:\s*([\w$]+)\s*\(([\s\S]*)\)\s*;?\s*$/.exec(href || '');
  if (!m) return null;
  const args = [];
  const re = /'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"|(-?\d+(?:\.\d+)?)/g;
  let a;
  while ((a = re.exec(m[2]))) args.push(a[1] != null ? a[1] : a[2] != null ? a[2] : a[3]);
  return { fn: m[1], args };
}

const absolute = (src) => { try { return new URL(src, LIB).href; } catch (e) { return null; } };
const PLACEHOLDER_IMG = /bookcover\d*\.(jpe?g|png|gif)|\/cover_[a-z]+\.(jpe?g|png)|noimg|no_image|noimage/i;
export const coverOrNull = (src) => (src && !PLACEHOLDER_IMG.test(src) ? absolute(src) : null);

export const libDetailUrl = (bib) => libUrl(VIEW_PATH, { bibctrlno: bib.id, se: bib.se, ty: bib.ty }).href;
export const libListUrl = (params) => libUrl(LIST_PATH, params).href;

// 카이북클럽 (the library's book club, signed in separately): kaibook.js opens
// its review form with this book chosen. Only the fragment carries the book,
// so it never leaves the browser.
export function kaibookReviewUrl(bib, title, isbn) {
  const q = new URLSearchParams({ 'klp-review': bib.id, title: title || '' });
  if (isbn) q.set('isbn', isbn);
  return LIB + '/kaibook/review/reviewRegister.do#' + q;
}

export function parseLogin(doc) {
  const form = $('form[name="loginChkForm"]', doc);
  if (!form) return null;
  const id = (($('input[name="user_id"]', form) || {}).value || '').trim();
  return { loggedIn: !!id, userId: id || null };
}

export function parseLocation(text) {
  const brackets = [];
  const re = /\[([^\]]+)\]/g;
  let m;
  while ((m = re.exec(text))) brackets.push(m[1].trim());
  let shelf = null;
  let callno = null;
  for (const b of brackets) {
    const s = /^서가번호\s*:\s*(.+)$/.exec(b);
    if (s) shelf = s[1].trim();
    else callno = b;
  }
  const place = clean(text.replace(/\[[^\]]*\]/g, '')).replace(/\)(?=[0-9A-Z])/g, ') ');
  return { place, shelf, callno };
}

// One copy (등록번호 / 소장위치 / 도서상태 / 반납예정일) — same markup on the
// detail page and in the holdings popup.
export function parseCopyBox(box) {
  const out = { regno: '', place: '', callno: '', status: '', due: '', actions: [] };
  for (const t of $$('.title', box)) {
    const label = clean(t.textContent);
    const inner = t.nextElementSibling;
    if (!inner) continue;
    const ps = $$(':scope > p', inner).filter((p) => !p.classList.contains('btn_box')).map((p) => clean(p.textContent));
    if (label.startsWith('등록번호')) out.regno = ps[0] || '';
    else if (label.startsWith('소장위치')) { out.place = ps[0] || ''; out.callno = ps[1] || ''; }
    else if (label.startsWith('도서상태')) out.status = ps[0] || '';
    else if (label.startsWith('반납예정일')) out.due = ps[0] || '';
    for (const a of $$('.btn_box a', inner)) out.actions.push({ label: clean(a.textContent), href: a.getAttribute('href') || '' });
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Search                                                              */
/* ------------------------------------------------------------------ */

const setParam = (p, k, v) => {
  const i = p.findIndex(([a]) => a === k);
  if (i >= 0) p[i] = [k, v];
  else p.push([k, v]);
  return p;
};
const getParam = (p, k) => { const e = p.find(([a]) => a === k); return e ? e[1] : null; };
const hasTypeFq = (p) => p.some(([k, v]) => k === 'fq' && TYPE_FQ.test(v));
const copy = (p) => p.map(([k, v]) => [k, v]);

// Same fields the library's own search box submits.
export function freshSearch(q, { field = 'text', viewQuery = '' } = {}) {
  return [
    ['ragSearch', 'n'], ['page', '1'], ['more', ''], ['mode', 'keyword'], ['srchViewSe', 'mode1'],
    ['saveHistory', 'true'], ['viewQuery', viewQuery], ['advancedForm', 'true'],
    ['fq', 'SEARCH_PROVD_YN:y'], ['fq', 'NOT FACTD_GROUP_TY:e0'], ['fq', 'NOT FACTD_GROUP_TY:e1'],
    ['menuNm', 'ctlgSearchList'], ['qf', field], ['q', q], ['size', '20'],
  ];
}

// Param transforms that mirror fn_pageMove / fn_refine / fn_search_more etc.
export const P = {
  page: (base, n) => setParam(copy(base), 'page', String(n)),
  // Results per page (the library's own list offers 20/30/50/100/200).
  size: (base, n) => setParam(setParam(copy(base), 'size', String(n)), 'page', '1'),
  refine(base, fq) {
    const p = copy(base);
    p.push(['fq', fq]);
    setParam(p, 'more', hasTypeFq(p) ? 'on' : '');
    return setParam(p, 'page', '1');
  },
  refineDel(base, fq) {
    const p = copy(base).filter(([, v]) => v !== fq);
    setParam(p, 'more', hasTypeFq(p) ? 'on' : '');
    return setParam(p, 'page', '1');
  },
  type(base, fq) {
    const p = copy(base).filter(([k, v]) => !(k === 'fq' && TYPE_FQ.test(v)));
    p.push(['fq', fq]);
    setParam(p, 'more', 'on');
    return setParam(p, 'page', '1');
  },
  allTypes(base) {
    const p = copy(base).filter(([k, v]) => !(k === 'fq' && TYPE_FQ.test(v)));
    setParam(p, 'more', '');
    return setParam(p, 'page', '1');
  },
  year(base, from, to) {
    const a = from || '*';
    const b = to || '*';
    const p = copy(base).filter(([k, v]) => !(k === 'fq' && YEAR_FQ.test(v)));
    p.push(['fq', `PUBYEAR:[${a} TO ${b}]`]);
    setParam(p, 'viewQuery', `${(getParam(p, 'viewQuery') || '').replace(YEAR_VIEW, '')}[AND] 출판년:(${a}-${b})`);
    setParam(p, 'more', hasTypeFq(p) ? 'on' : '');
    return setParam(p, 'page', '1');
  },
  yearClear(base) {
    const p = copy(base).filter(([k, v]) => !(k === 'fq' && YEAR_FQ.test(v)));
    setParam(p, 'viewQuery', (getParam(p, 'viewQuery') || '').replace(YEAR_VIEW, '').trim());
    setParam(p, 'more', hasTypeFq(p) ? 'on' : '');
    return setParam(p, 'page', '1');
  },
  sort(base, field, flag) {
    const p = copy(base);
    setParam(p, 'order', field);
    setParam(p, 'orderValue', flag);
    return setParam(p, 'page', '1');
  },
  dropAll(base, fqs) {
    const drop = new Set(fqs);
    const p = copy(base).filter(([, v]) => !drop.has(v));
    setParam(p, 'more', hasTypeFq(p) ? 'on' : '');
    return setParam(p, 'page', '1');
  },
};

function fieldText(info, cls) {
  const li = $('li.' + cls, info);
  if (!li) return '';
  const c = li.cloneNode(true);
  $$('b', c).forEach((b) => b.remove());
  return clean(c.textContent);
}

// Buttons like 초록 / 원문보기 / 원문인쇄 / URL → a typed action the app can run.
function parseAction(a) {
  const raw = clean(a.textContent);
  if (!raw) return null;
  const c = parseJsCall(a.getAttribute('href'));
  if (c && c.fn === 'fn_viewMoveAbstr') return { label: raw, kind: 'abstract' };
  if (c && c.fn === 'fn_viewOrginl') {
    return c.args[2] === 'print'
      ? { label: raw, kind: 'library', hint: '원문인쇄는 복제방지 프로그램이 필요해서 도서관 사이트에서 열려요' }
      : { label: raw, kind: 'fulltext', bibctrlno: c.args[0], se: c.args[1] };
  }
  if (c && c.fn === 'fn_viewURL') {
    return { label: raw === 'URL' ? '온라인으로 보기' : raw, kind: 'eurl', bibctrlno: c.args[0], controlno: c.args[1], marc2: c.args[2], factdDataTy: c.args[3] };
  }
  if (c && c.fn === 'lf_Remote' && c.args[0]) return { label: raw === 'URL' ? '온라인으로 보기' : raw, kind: 'remote', url: c.args[0] };
  return { label: raw === 'URL' ? '온라인으로 보기' : raw, kind: 'library' };
}

function parseItem(el) {
  const info = $('.book_info', el);
  if (!info) return null;
  const titleA = $('.book_title a', info);
  const href = titleA ? titleA.getAttribute('href') || '' : '';
  const call = parseJsCall(href);
  let bib = null;
  let external = null;
  if (call && call.fn === 'fn_viewMove') bib = { id: call.args[0], se: call.args[1], ty: call.args[2] };
  else if (/^https?:/i.test(href)) external = href;

  // Title with search-term highlights preserved as {text, hit} runs.
  const title = titleA
    ? Array.from(titleA.childNodes).map((n) => ({ text: n.textContent, hit: n.nodeType === 1 && n.classList.contains('result_txt') }))
    : [];

  const imgEl = $('.img_wrap_sbook img', el);
  const cover = coverOrNull(imgEl ? imgEl.getAttribute('src') : '');
  const isbn = (($('.img_wrap_sbook', el) || {}).id || '').replace(/[^\dX]/gi, '') || null;

  const locations = $$('p.place a.viewbibacs', info).map((a) => {
    const c = parseJsCall(a.getAttribute('href'));
    const span = $('span', a);
    const loc = parseLocation(clean(span ? span.textContent : a.textContent).replace(/^소장위치\s*/, ''));
    loc.bibacs = c && c.fn === 'fn_viewBibacs' ? { bibctrlno: c.args[0], brnlibCd: c.args[1], lcfpsCd: c.args[2] } : null;
    return loc;
  });

  const access = $$('li.access', info).map((li) => {
    const a = $('a[href]', li);
    if (!a) return null;
    const c = parseJsCall(a.getAttribute('href'));
    const target = c && c.args[0] ? c.args[0] : a.getAttribute('href');
    let host = '';
    try { host = new URL(target).hostname.replace(/^www\./, ''); } catch (e) { return null; }
    return { url: target, host, range: clean(($('em', li) || {}).textContent) };
  }).filter(Boolean);

  const actions = $$('.btn_area a', info).map((a) => parseAction(a)).filter(Boolean);

  const notes = $$(':scope > p:not(.book_title):not(.place)', info).map((p) => clean(p.textContent)).filter(Boolean);

  return {
    bib,
    external,
    title,
    titleText: clean(titleA ? titleA.textContent : ''),
    author: fieldText(info, 'author'),
    publisher: fieldText(info, 'publisher'),
    year: fieldText(info, 'day'),
    remarks: fieldText(info, 'remarks'),
    cover,
    isbn,
    locations,
    access,
    actions,
    notes,
  };
}

function optionLabel(li) {
  const c = li.cloneNode(true);
  const cnt = num(($('.r_num_color', c) || {}).textContent);
  $$('.r_num_color', c).forEach((n) => n.remove());
  return { label: clean(c.textContent).replace(/\(\s*\)\s*$/, '').trim(), count: cnt };
}

export function parseSearch(doc) {
  const form = doc.getElementById('beginSearchForm');
  const base = [];
  if (form) for (const el of form.elements) if (el.name && el.name !== '_csrf') base.push([el.name, el.value]);
  const sf = doc.getElementById('sortField');
  const fl = doc.getElementById('sortFlag');
  if (sf) setParam(base, 'order', sf.value);
  if (fl) setParam(base, 'orderValue', fl.value);

  const qs = base.filter(([k]) => k === 'q').map(([, v]) => clean(v)).filter(Boolean);
  const query = Array.from(new Set(qs)).join(' ');
  const more = getParam(base, 'more') === 'on';
  const currentTypeFq = (base.find(([k, v]) => k === 'fq' && TYPE_FQ.test(v)) || [])[1] || null;
  const yearFq = (base.find(([k, v]) => k === 'fq' && YEAR_FQ.test(v)) || [])[1] || null;

  const groups = $$('.result_list .rd-list', doc).map((g) => {
    const tt = clean(($('.result_class_title', g) || {}).textContent);
    const m = /^(.*?)\s*\(([\d,]+)\)\s*$/.exec(tt);
    const c = parseJsCall(attr($('.btn_morebook', g), 'href'));
    return {
      title: m ? m[1] : tt,
      count: m ? num(m[2]) : null,
      typeFq: c && c.fn === 'fn_search_more' ? c.args[0] : null,
      items: $$('.blist_cont', g).map(parseItem).filter(Boolean),
    };
  }).filter((g) => g.title);

  const sections = $$('.result_limit .limit_list', doc).map((sec) => {
    const title = clean(($('.limit_class_title b', sec) || {}).textContent);
    const options = $$('ul.txt_list > li', sec).map((li) => {
      const a = $('a[href*="fn_refine_del"]', li) || $('a[href^="javascript:"]', li);
      const call = a ? parseJsCall(a.getAttribute('href')) : null;
      if (!call || !call.args.length) return null;
      return { ...optionLabel(li), fn: call.fn, fq: call.args[0] };
    }).filter(Boolean);
    return { title, options };
  }).filter((s) => s.title && s.options.length);

  let tabs = [];
  const typeFacet = sections.find((s) => s.options.some((o) => o.fn === 'fn_search_more'));
  if (typeFacet) tabs = typeFacet.options.filter((o) => o.fn === 'fn_search_more').map((o) => ({ label: o.label, count: o.count, fq: o.fq }));
  if (tabs.length < 2) {
    const fromGroups = groups.filter((g) => g.typeFq).map((g) => ({ label: g.title, count: g.count, fq: g.typeFq }));
    if (fromGroups.length > tabs.length) tabs = fromGroups;
  }

  const known = new Map();
  for (const s of sections) for (const o of s.options) if (o.label) known.set(o.fq, { label: o.label, section: s.title });
  const selected = [];
  const seen = new Set();
  for (const a of $$('a[href*="fn_refine_del"]', doc)) {
    const call = parseJsCall(a.getAttribute('href'));
    if (!call || !call.args.length) continue;
    const fq = call.args[0];
    if (seen.has(fq) || TYPE_FQ.test(fq)) continue;
    seen.add(fq);
    const k = known.get(fq);
    const li = a.closest('li');
    selected.push({
      fq,
      label: (k && k.label) || (li ? clean(li.textContent).replace(/\(?[\d,]+\)?$/, '').trim() : '') || fq.replace(/^\^?FACTD_[A-Z_]+:/, ''),
      section: (k && k.section) || '',
    });
  }
  let year = null;
  if (doc.getElementById('facetYearFrom') || $('[href*="fn_yearSearch"]', doc)) {
    const m = yearFq ? /^PUBYEAR:\[(\S+) TO (\S+)\]$/.exec(yearFq) : null;
    year = { fq: yearFq, from: m && m[1] !== '*' ? m[1] : '', to: m && m[2] !== '*' ? m[2] : '' };
    if (yearFq) selected.push({ fq: yearFq, label: `${year.from || '처음'}–${year.to || '현재'}`, section: '출판년', kind: 'year' });
  }

  let paging = null;
  const pg = $('.searched_num_paging', doc);
  if (pg) {
    const m = /(\d+)\s*\/\s*(\d+)/.exec(clean(($('span', pg) || {}).textContent));
    if (m) paging = { current: Number(m[1]), total: Number(m[2]), count: num(($('b', pg) || {}).textContent) };
  }

  if (currentTypeFq && !tabs.some((t) => t.fq === currentTypeFq)) {
    const g = groups[0];
    tabs = tabs.concat([{ label: g ? g.title : '선택한 자료유형', count: g ? g.count : null, fq: currentTypeFq }]);
  }

  return {
    base,
    query,
    more,
    currentTypeFq,
    groups,
    sections: sections.filter((s) => s.title !== '자료유형'),
    tabs,
    selected,
    year,
    paging,
    sort: sf && fl ? { field: sf.value, flag: fl.value } : null,
  };
}

export async function search(params) {
  return parseSearch(await getDoc(LIST_PATH, params));
}

/* ------------------------------------------------------------------ */
/* Holdings, detail, extras                                            */
/* ------------------------------------------------------------------ */

const holdingsCache = new Map();
export async function holdings(b) {
  const key = b.bibctrlno + '|' + b.brnlibCd + '|' + b.lcfpsCd;
  if (holdingsCache.has(key)) return holdingsCache.get(key);
  const doc = parseHtml(await post('/search/ajax/cmmnBibacsModal.do', b));
  const copies = $$('.vdtBox', doc).map(parseCopyBox);
  holdingsCache.set(key, copies);
  return copies;
}

function parseInfoTable(table) {
  if (!table) return [];
  return $$('tr', table).map((tr) => {
    const th = $('th', tr);
    const td = $('td', tr);
    if (!th || !td) return null;
    const links = $$('a[href*="fn_tailJsrch"]', td).map((a) => {
      const c = parseJsCall(a.getAttribute('href'));
      return c ? { field: c.args[0], value: clean(c.args[1]).replace(/[,.;:/\s]+$/, ''), text: clean(a.textContent).replace(/[,\s]+$/, '') } : null;
    }).filter(Boolean);
    return { label: clean(th.textContent), text: clean(td.textContent), links };
  }).filter(Boolean);
}

export async function detail(bib) {
  const doc = await getDoc(VIEW_PATH, { bibctrlno: bib.id, se: bib.se, ty: bib.ty });
  const info = $('.book_view .book_info', doc);
  if (!info) throw new LibraryError('자료 정보를 찾지 못했어요.', 'parse');
  const mainTable = $('table.view_book_info', info);
  const title = clean(($('thead th', mainTable || info) || {}).textContent);
  const rows = parseInfoTable(mainTable).filter((r) => r.label);
  const extra = parseInfoTable($('.moreInfo table.view_book_info', doc));
  const isbnRaw = (($('#isbn', doc) || {}).value || '') + ' ' + ((extra.find((r) => r.label === 'ISBN') || {}).text || '');
  const isbns = Array.from(new Set(isbnRaw.match(/\b(?:97[89])?\d{9}[\dX]\b/g) || []));
  const coverEl = $('.img_wrap img', info);
  const browsing = $$('#browsing .browsing li a', doc).map((a) => {
    let u;
    try { u = new URL(a.getAttribute('href'), LIB); } catch (e) { return null; }
    return {
      bib: { id: u.searchParams.get('bibctrlno'), se: u.searchParams.get('se'), ty: u.searchParams.get('ty') },
      title: clean(($('.title', a) || {}).textContent),
      author: clean(($('.author', a) || {}).textContent),
      callno: clean(($('.place', a) || {}).textContent),
      isbn: ((($('.img_wrap', a) || {}).id) || '').replace(/^broswing_/, ''),
      cover: coverOrNull(attr($('img', a), 'src')),
    };
  }).filter((b) => b && b.bib.id);
  const seenActions = new Set();
  const actions = $$('.book_view a[href^="javascript:"]', doc)
    .filter((a) => /fn_viewOrginl|fn_viewURL|lf_Remote/.test(a.getAttribute('href')))
    .map(parseAction)
    .filter((a) => a && !seenActions.has(a.label) && seenActions.add(a.label));
  return {
    bib,
    title,
    rows,
    extra,
    isbns,
    actions,
    cover: coverOrNull(coverEl ? coverEl.getAttribute('src') : ''),
    holdings: $$('.dt_box .vdtBox', doc).map(parseCopyBox),
    browsing,
    abstract: clean(($('#abstrData_div', doc) || {}).textContent) || null,
  };
}

export async function covers(isbns) {
  const list = (isbns || []).filter(Boolean);
  if (!list.length) return {};
  try {
    const res = await post('/search/ajax/getImage.do', { isbn: list.join(',') + ',' }, { as: 'json' });
    const out = {};
    for (const r of res || []) if (r && r.isbn && r.img) out[r.isbn] = absolute(r.img);
    return out;
  } catch (e) {
    return {};
  }
}

export async function bookIntro(bib, isbn) {
  if (!isbn) return null;
  try {
    const data = await getJson('/search/ajax/getAladinInfo.do', { isbn, bibctrlno: bib.id, se: bib.se, ty: bib.ty });
    return { intro: data.fullDescription || null, toc: data.toc || null };
  } catch (e) {
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* My Library (needs login)                                            */
/* ------------------------------------------------------------------ */

async function postJson(path, data) {
  const text = await post(path, data);
  try { return JSON.parse(text); } catch (e) { throw new LibraryError('도서관 응답을 읽지 못했어요.', 'parse'); }
}

function parseTable(doc) {
  const table = $('table.table_t02', doc);
  if (!table) return null;
  const headers = $$('thead th', table).map((th) => clean(th.textContent));
  const rows = $$('tbody tr', table).map((tr) => $$('td', tr)).filter((tds) => tds.length === headers.length);
  const col = (re) => headers.findIndex((hd) => re.test(hd));
  return { headers, rows, col };
}

function bibFromCell(td) {
  const a = $('a[href^="javascript:"]', td);
  const c = a ? parseJsCall(a.getAttribute('href')) : null;
  if (c && /^fn_view(Move|Gubun)/.test(c.fn) && c.args[0]) return { id: c.args[0], se: c.args[1] || 'b0', ty: c.args[2] || 'B' };
  return null;
}

function maxPage(doc, fnName) {
  let max = 1;
  for (const a of $$(`a[href*="${fnName}("]`, doc)) {
    const c = parseJsCall(a.getAttribute('href'));
    const n = c ? Number(c.args[0]) : NaN;
    if (n > max) max = n;
  }
  return max;
}

function needLogin(doc) {
  // Logged-out answers are a login page / error page instead of the table.
  return !$('table.table_t02', doc);
}

// kind: 'now' (현재 대출) or 'all' (전체 대출 이력)
export async function myLoans(kind = 'now', page = 1) {
  const path = kind === 'now' ? '/myLibrary/ajax/myLoanNow.do' : '/myLibrary/ajax/myLoanAll.do';
  const doc = parseHtml(await post(path, { pageIndex1: page }));
  if (needLogin(doc)) throw new LibraryError('로그인이 필요해요.', 'login');
  const t = parseTable(doc);
  const iTitle = t.col(/자료명/);
  const iPlace = t.col(/소장위치/);
  const iType = t.col(/대출유형/);
  const iLoan = t.col(/^대출일/);
  const iDue = t.col(/반납예정일/);
  const iStatus = t.col(/처리상태/);
  const iRenew = t.col(/대출연장/);
  const iMethod = t.col(/대출방법/);
  const cell = (tds, i) => (i >= 0 ? clean(tds[i].textContent) : '');
  const items = t.rows.map((tds) => {
    const renewCell = iRenew >= 0 ? tds[iRenew] : null;
    const renewA = renewCell ? $('a[href*="delayLoan"]', renewCell) : null;
    const renewCall = renewA ? parseJsCall(renewA.getAttribute('href')) : null;
    const renewText = renewCell ? clean(renewCell.textContent.replace(clean(renewA ? renewA.textContent : ''), '')) : '';
    const m = /(\d+)\s*\/\s*(\d+)/.exec(renewText);
    return {
      bib: iTitle >= 0 ? bibFromCell(tds[iTitle]) : null,
      title: cell(tds, iTitle),
      place: cell(tds, iPlace),
      loanType: cell(tds, iType),
      loanDate: cell(tds, iLoan),
      dueDate: cell(tds, iDue),
      status: cell(tds, iStatus),
      method: cell(tds, iMethod),
      renewed: m ? Number(m[1]) : null,
      renewMax: m ? Number(m[2]) : null,
      returnedOn: !m && /\d{4}\.\d{2}\.\d{2}/.test(renewText) ? renewText.match(/\d{4}\.\d{2}\.\d{2}/)[0] : null,
      renew: renewCall && renewCall.fn === 'delayLoan' ? renewCall.args : null,
    };
  });
  return {
    items,
    timestamp: (($('#lgdTimestamp', doc) || {}).value || '').trim(),
    page,
    pages: maxPage(doc, 'linkPage1'),
  };
}

// Mirrors delayLoan() on the library page.
export async function renewLoan(args, timestamp) {
  const [acsno, reprsntAcsno, loanTy, rturnPrearngeDt, lonDt, lonDt2, , lonDe] = args;
  if (timestamp && lonDe === timestamp.slice(0, 8)) {
    throw new LibraryError('대출 당일에는 연장할 수 없어요.', 'rule');
  }
  const res = await postJson('/myLibrary/ajax/updateLoanDelay.do', {
    acsno, reprsntAcsno, loanTy, lonTy: loanTy, rturnPrearngeDt, lonDt, lonDt2, currentDateTime: timestamp,
  });
  if (res && String(res.sttusCd) === '0') throw new LibraryError(res.canclResn || '연장하지 못했어요.', 'rejected');
  if (res && String(res.sttusCd) === '9') throw new LibraryError('도서관 시스템 오류로 연장하지 못했어요.', 'rejected');
  return res;
}

export async function myReservations(kind = 'now', page = 1) {
  const path = kind === 'now' ? '/myLibrary/ajax/myLoanReserveNow.do' : '/myLibrary/ajax/myLoanReserveAll.do';
  const doc = parseHtml(await post(path, { pageIndex2: page }));
  if (needLogin(doc)) throw new LibraryError('로그인이 필요해요.', 'login');
  const t = parseTable(doc);
  const iTitle = t.col(/자료명/);
  const cell = (tds, re) => { const i = t.col(re); return i >= 0 ? clean(tds[i].textContent) : ''; };
  const items = t.rows.map((tds) => {
    const a = $('a[href*="cancelLoanReserve"]', tds[tds.length - 1]) || tds.map((td) => $('a[href*="cancelLoanReserve"]', td)).find(Boolean);
    const c = a ? parseJsCall(a.getAttribute('href')) : null;
    return {
      bib: iTitle >= 0 ? bibFromCell(tds[iTitle]) : null,
      title: cell(tds, /자료명/),
      place: cell(tds, /소장위치/),
      requested: cell(tds, /신청일/),
      rank: cell(tds, /예약순위/),
      status: cell(tds, /처리상태/),
      pickup: cell(tds, /대출위치/),
      cancel: c && c.fn === 'cancelLoanReserve' ? c.args : null,
    };
  });
  return { items, page, pages: maxPage(doc, 'linkPage2') };
}

// Mirrors cancelLoanReserve() / fn_ajaxStart() on the library page.
export async function cancelReservation(args) {
  const [sttusCdNm, acsno, sttusCd, deliveryNo, resveDt, lonPrearngeDe, rank] = args;
  const reserved = ['예약중', 'Reserved', 'Reservation', '도착', 'Arrival', '예약중(통보)'].includes(sttusCdNm);
  if (reserved && !['r', '1', '2'].includes(sttusCd)) {
    throw new LibraryError('처리상태가 예약 중일 때만 예약을 취소할 수 있어요.', 'rule');
  }
  if (!reserved && sttusCdNm !== '대출신청') throw new LibraryError('지금 상태에서는 취소할 수 없어요.', 'rule');
  const res = await postJson('/myLibrary/ajax/updateReserveCancel.do', { acsno, sttusCd, deliveryNo, resveDt, lonPrearngeDe, rank });
  if (!res || String(res.rturnTy) !== '1') throw new LibraryError((res && res.canclResn) || '취소하지 못했어요.', 'rejected');
  return res;
}

/* ------------------------------------------------------------------ */
/* Reserve / campus loan request (needs login)                         */
/* ------------------------------------------------------------------ */

// A copy's "예약" (fn_reserveModal) or "대출신청" (fn_loanModal) button → request object.
export function parseReserveAction(href) {
  const c = parseJsCall(href);
  if (!c) return null;
  if (c.fn === 'fn_reserveModal') {
    const [bibctrlno, acsno, volumeno, volumenoSort, brnlibCd, campusSe, lang, reserveCnt, bookSttus, gubun, lcfpsCd] = c.args;
    return { flag: 'reserve', bibctrlno, acsno, volumeno: volumeno || '', volumenoSort: volumenoSort || '', brnlibCd, campusSe, lang: lang || 'kor', reserveCnt, bookSttus, gubun: gubun || 'list', lcfpsCd };
  }
  if (c.fn === 'fn_loanModal') {
    const [bibctrlno, acsno, brnlibCd, gubun, lcfpsCd] = c.args;
    return { flag: 'loan', bibctrlno, acsno, brnlibCd, gubun: gubun || 'list', lcfpsCd };
  }
  return null;
}

// Same request as modalPopup('/search/reserveModal.do'): returns the pickup choices.
export async function reserveForm(req) {
  if (req.lcfpsCd === '5310') throw new LibraryError('이 소장처의 자료는 예약·신청할 수 없어요.', 'rule');
  const data = req.flag === 'reserve'
    ? { bibctrlno: req.bibctrlno, acsno: req.acsno, volumeno: req.volumeno, volumenoSort: req.volumenoSort, brnlibCd: req.brnlibCd, campusSe: req.campusSe, lang: req.lang, reserveCnt: req.reserveCnt, bookSttus: req.bookSttus, flag: 'reserve', gubun: req.gubun }
    : { bibctrlno: req.bibctrlno, acsno: req.acsno, brnlibCd: req.brnlibCd, flag: 'loan', gubun: req.gubun };
  const doc = parseHtml(await post('/search/reserveModal.do', data));
  const select = doc.getElementById('brnlibCdList');
  if (!select) {
    const msg = clean(doc.body ? doc.body.textContent : '').slice(0, 200);
    throw new LibraryError(msg || '예약 화면을 불러오지 못했어요.', /로그인/.test(msg) ? 'login' : 'rejected');
  }
  return {
    title: clean(($('.pop_title', doc) || {}).textContent) || (req.flag === 'reserve' ? '예약 신청' : '대출 신청'),
    sections: $$('.ex_box', doc).map((box) => ({
      title: clean(($('.pop_sub_title', box) || {}).textContent),
      notes: $$('li', box).map((li) => clean(li.textContent)).filter(Boolean),
    })),
    options: Array.from(select.options).filter((o) => o.value).map((o) => ({ value: o.value, label: clean(o.textContent), selected: o.selected })),
  };
}

// Step 1 of fn_bookSetting (reserve only): the library's rule check. {ok, message}
export async function reserveCheck(req) {
  const res = await postJson('/search/ajax/selectLoanRegltnChck.do', { acsno: req.acsno });
  return { ok: !(res && res.returnSe === 'n'), message: (res && res.resn) || '' };
}

// Step 2: actually reserve (insertReserv.do) or request a campus loan (insertRequestLoan.do).
export async function reserveSubmit(req, lonBrnlibCd) {
  if (!lonBrnlibCd) throw new LibraryError('도서를 받을 장소를 선택하세요.', 'rule');
  if (req.flag === 'reserve') {
    const res = await postJson('/search/ajax/insertReserv.do', {
      bibctrlno: req.bibctrlno, acsno: req.acsno, volumeno: req.volumeno, volumenoSort: req.volumenoSort, lonBrnlibCd,
    });
    return { message: (res && res.resn) || '예약 신청을 보냈어요.', code: res ? res.returnSe : null };
  }
  const res = await postJson('/search/ajax/insertRequestLoan.do', { bibctrlno: req.bibctrlno, acsno: req.acsno, lonBrnlibCd });
  return { message: res && res.resn ? `대출신청을 확인합니다. ${res.resn}` : '대출신청이 되었습니다.', code: null };
}

export function clearHoldingsCache() { holdingsCache.clear(); }

/* ------------------------------------------------------------------ */
/* 원문보기 / 교외접속 / 전자자료 URL                                   */
/* ------------------------------------------------------------------ */

const PROXY_PREFIX = 'https://libra.kaist.ac.kr/_Lib_Proxy_Url/';
const PROXY_LOGIN = 'https://libra.kaist.ac.kr/lp1117_login~req.do?';

// Mirrors lf_Remote(): on campus → open directly; off campus → go through the
// library proxy (libra) with the same login form the library page submits.
// Returns { kind: 'open', url } or { kind: 'post', action, fields }.
export async function remoteAccess(urlStr) {
  const where = clean(await post('/cmmn/ajax/getSclpstCd.do', {}));
  if (where.includes('yes')) {
    const url = /^https?:\/\//i.test(urlStr) ? urlStr : 'http://' + urlStr;
    return { kind: 'open', url };
  }
  if (where.includes('no')) {
    const doc = await getDoc('/main.do');
    const lf = $('form[name="loginChkForm"]', doc);
    const val = (name) => ((lf && $(`[name="${name}"]`, lf)) || {}).value || '';
    const userId = val('user_id');
    if (!userId) throw new LibraryError('교외접속은 도서관에 로그인한 뒤 쓸 수 있어요.', 'login');
    if (val('sdiFlag') !== '1') throw new LibraryError('휴학 또는 졸업인 경우 교외접속 시스템을 사용할 수 없습니다.', 'rule');
    const damon = $('form[name="damonForm"]', doc);
    const fields = damon ? Array.from(damon.elements).filter((e) => e.name).map((e) => [e.name, e.value]) : [];
    const liid = `${userId};01;0${val('campusSe')}`;
    const i = fields.findIndex(([k]) => k === 'liid');
    if (i >= 0) fields[i] = ['liid', liid]; else fields.unshift(['liid', liid]);
    const target = /^http:\/\//i.test(urlStr) ? urlStr.slice(7) : urlStr;
    return { kind: 'post', action: PROXY_LOGIN + PROXY_PREFIX + target, fields };
  }
  if (where === 'false') throw new LibraryError('원격서버 장애로 지금은 교외접속을 쓸 수 없어요. 도서관에 문의해 주세요(042-350-4493).', 'remote');
  throw new LibraryError(where || '교외접속 상태를 확인하지 못했어요.', 'remote');
}

function messageText(raw) {
  let s = raw;
  try { s = decodeURIComponent(raw); } catch (e) { /* keep as is */ }
  const doc = parseHtml('<div>' + s.replace(/\+/g, ' ').replace(/<br\s*\/?>/gi, '\n') + '</div>');
  return clean(doc.body.textContent);
}

// Mirrors fn_viewOrginl(…, 'view'): asks the library for the full-text viewer URL.
// Returns { kind: 'open', url } or { kind: 'message', text } (e.g. license notice).
export async function fullText(bibctrlno, se) {
  const res = (await post('/search/ajax/wSrchOrginl.do', { _K_A_I_S_T: 'true', bibctrlno, se })).trim();
  if (/^https?:\/\//i.test(res)) return { kind: 'open', url: res + '?param=view' };
  return { kind: 'message', text: messageText(res) || '원문을 열 수 없어요.' };
}

// Mirrors fn_viewURL(): e-books / e-journals. Vendor e-book platforms that need
// the library's own sign-on forms are opened through the library detail page.
export async function eResource(a) {
  const controlno = a.factdDataTy === 's0' && a.controlno !== '0' ? '0' : a.controlno;
  const url = (await post('/search/ajax/wSrchURL.do', { _K_A_I_S_T: 'true', bibctrlno: a.bibctrlno, controlno, marc2: a.marc2 })).trim();
  if (!/^https?:\/\//i.test(url)) return { kind: 'message', text: messageText(url) || '이용할 수 있는 주소가 없어요.' };
  if (/kyebook\.kaist\.ac\.kr|ebook\.kaist\.ac\.kr|yes24\.kaist\.ac\.kr/.test(url)) return { kind: 'library' };
  return remoteAccess(url);
}

/* ------------------------------------------------------------------ */
/* 둘러보기 (genre / shelf / new / popular)                             */
/* ------------------------------------------------------------------ */

const BROWSE_BASE = [['fq', 'SEARCH_PROVD_YN:y'], ['more', 'on'], ['fq', '^FACTD_GROUP_TY:b0'], ['mode', 'keyword'], ['size', '20'], ['page', '1']];
const PAPER_ONLY = ['fq', 'NOT FACTD_BRNLIB_CD:99'];

// Subject-heading search, OR-ing several terms the way the advanced search form does.
export function subjectParams(terms, { paper = true, order = 'PUBYEAR', flag = 'desc' } = {}) {
  const p = [];
  terms.forEach((t, i) => { if (i) p.push(['op', 'or']); p.push(['q', t], ['qf', 'KWRD_SBJECT_TRM']); });
  p.push(...BROWSE_BASE, ['order', order], ['orderValue', flag]);
  if (paper) p.push(PAPER_ONLY);
  return p;
}

export function shelfParams(code, { order = 'PUBYEAR', flag = 'desc' } = {}) {
  return [['q', '*'], ['qf', 'text'], ...BROWSE_BASE, ['fq', '^FACTD_LCFPS_CD:' + code], ['order', order], ['orderValue', flag]];
}

export function newArrivalParams({ months = '1', paper = true } = {}) {
  const p = [['q', '*'], ['qf', 'text'], ...BROWSE_BASE, ['fq', '^FACTD_NEW_BOOK:' + months], ['order', 'PUBYEAR'], ['orderValue', 'desc']];
  if (paper) p.push(PAPER_ONLY);
  return p;
}

// 교양 / 문학 / 전공 인기도서 (same list as the library main page).
export async function popular(se) {
  const res = await fetch(libUrl('/ajax/mainLoanManyReport.do', { se }), { credentials: 'include' });
  if (!res.ok) throw new LibraryError(`도서관 서버가 오류를 돌려줬어요 (${res.status}).`, 'http');
  const doc = parseHtml(await res.text());
  return $$('li', doc).map((li) => {
    const a = $('a.book', li);
    const c = a ? parseJsCall(a.getAttribute('href')) : null;
    if (!c || !c.args[0]) return null;
    return {
      bib: { id: c.args[0], se: 'b0', ty: 'B' },
      isbn: (a.id || '').replace(/[^\dX]/gi, '') || null,
      title: clean(($('strong', a) || {}).textContent),
      author: clean(($('b', a) || {}).textContent),
      publisher: clean(($('.bookcontent', a) || {}).textContent),
      rank: num(($('.rank strong', li) || {}).textContent),
      cover: coverOrNull(attr($('img', a), 'src')),
    };
  }).filter(Boolean);
}

/* ------------------------------------------------------------------ */
/* 협업공간 (LibTech Clicker at libit.kaist.ac.kr)                      */
/* ------------------------------------------------------------------ */


// The space table on the library main page (name, rooms, limits, hours).
export async function spaces() {
  const doc = await getDoc('/main.do');
  const a = $('a[href*="fn_fcltyReserve"]', doc);
  const table = a ? a.closest('table') : null;
  if (!table) return [];
  let building = '';
  return $$('tr', table).map((tr) => {
    const link = $('a[href*="fn_fcltyReserve"]', tr);
    if (!link) return null;
    const c = parseJsCall(link.getAttribute('href'));
    const cells = $$('td, th', tr).map((td) => clean(td.innerText || td.textContent));
    const hasBuilding = cells.length >= 8;
    if (hasBuilding) building = cells[0];
    const [name, , rooms, maxMin, limit, ahead, hours] = hasBuilding ? cells.slice(1) : cells;
    return { roomNo: c ? c.args[0] : null, building, name, rooms, maxMin, limit, ahead, hours: (hours || '').replace(/(\d{2}:\d{2})(?=[가-힣])/g, '$1 · ') };
  }).filter((s) => s && s.roomNo);
}

export async function checkLogin() {
  const doc = await getDoc('/main.do');
  return parseLogin(doc) || { loggedIn: false, userId: null };
}
