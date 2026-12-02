/*
 * KAIST Library Plus — 비공식 확장 프로그램
 *
 * 소장자료 검색 결과 화면(list.do)을 다시 그립니다.
 * - 데이터는 이미 받아온 원래 페이지의 DOM에서 읽습니다.
 * - 추가 요청은 사용자가 "대출 상태"를 누를 때 원래 페이지와 똑같은
 *   소장정보 요청(cmmnBibacsModal.do) 하나뿐입니다.
 * - 검색, 정렬, 원문보기처럼 도서관 스크립트가 필요한 동작은
 *   bridge.js를 통해 원래 버튼을 대신 눌러 줍니다.
 * - 원래 화면은 지우지 않고 숨기기만 하므로 언제든 되돌릴 수 있습니다.
 */
(() => {
  'use strict';

  const ORIGIN = location.origin;
  const DISABLED_KEY = 'klp:disabled';
  const TYPE_FQ = /^\^?FACTD_GROUP_TY:/;
  const IS_EXT = typeof chrome !== 'undefined' && !!(chrome.runtime && chrome.runtime.id);
  const HIDE_SELECTORS = ['body > header', '#menu_area', '#container', 'body > footer', '#top_mymenu_info'];

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const clean = (s) => (s || '').replace(/\s+/g, ' ').trim();
  const num = (s) => {
    const d = String(s == null ? '' : s).replace(/[^\d]/g, '');
    return d ? Number(d) : null;
  };
  const fmt = (n) => (n == null ? '' : Number(n).toLocaleString('ko-KR'));

  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) {
      try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { /* ignore */ }
    },
    sget(k) { try { return JSON.parse(sessionStorage.getItem(k)); } catch (e) { return null; } },
    sset(k, v) { try { sessionStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* ignore */ } },
  };

  /* ------------------------------------------------------------------ */
  /* DOM helpers                                                         */
  /* ------------------------------------------------------------------ */

  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    if (props) {
      for (const [k, v] of Object.entries(props)) {
        if (v == null || v === false) continue;
        if (k === 'class') el.className = v;
        else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
        else if (k === 'value') el.value = v;
        else el.setAttribute(k, v === true ? '' : String(v));
      }
    }
    for (const c of kids.flat(Infinity)) {
      if (c == null || c === false) continue;
      el.append(c instanceof Node ? c : document.createTextNode(String(c)));
    }
    return el;
  }

  const SVGNS = 'http://www.w3.org/2000/svg';
  const ICONS = {
    search: [['circle', { cx: 11, cy: 11, r: 7 }], ['path', { d: 'm20 20-3.5-3.5' }]],
    pin: [['path', { d: 'M20 10c0 5-5.5 10.2-7.4 11.8a1 1 0 0 1-1.2 0C9.5 20.2 4 15 4 10a8 8 0 0 1 16 0' }], ['circle', { cx: 12, cy: 10, r: 3 }]],
    copy: [['rect', { x: 9, y: 9, width: 12, height: 12, rx: 2 }], ['path', { d: 'M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1' }]],
    check: [['path', { d: 'M20 6 9 17l-5-5' }]],
    down: [['path', { d: 'm6 9 6 6 6-6' }]],
    left: [['path', { d: 'm15 18-6-6 6-6' }]],
    right: [['path', { d: 'm9 18 6-6-6-6' }]],
    arrow: [['path', { d: 'M5 12h14' }], ['path', { d: 'm13 6 6 6-6 6' }]],
    external: [['path', { d: 'M15 3h6v6' }], ['path', { d: 'M10 14 21 3' }], ['path', { d: 'M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6' }]],
    filter: [['path', { d: 'M3 6h18' }], ['path', { d: 'M7 12h10' }], ['path', { d: 'M10 18h4' }]],
    x: [['path', { d: 'M18 6 6 18' }], ['path', { d: 'm6 6 12 12' }]],
    book: [['path', { d: 'M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20' }]],
    user: [['circle', { cx: 12, cy: 8, r: 4 }], ['path', { d: 'M4 21a8 8 0 0 1 16 0' }]],
  };

  // The extension icon (an open book on blue), drawn as SVG so it stays sharp.
  const LOGO_RECTS = [[0, 0, 100, 100, 22, '#0d4ea6'], [20, 27, 27.5, 48, 4, '#ffffff'], [52.5, 27, 27.5, 48, 4, '#ffffff']];
  function logoSvg() {
    const svg = document.createElementNS(SVGNS, 'svg');
    svg.setAttribute('viewBox', '0 0 100 100');
    svg.setAttribute('aria-hidden', 'true');
    for (const [x, y, w, hh, rx, fill] of LOGO_RECTS) {
      const r = document.createElementNS(SVGNS, 'rect');
      for (const [k, v] of Object.entries({ x, y, width: w, height: hh, rx, fill })) r.setAttribute(k, v);
      svg.append(r);
    }
    return svg;
  }
  function logoMark(extraClass) {
    return h('span', { class: 'brand-mark' + (extraClass ? ' ' + extraClass : '') }, logoSvg());
  }

  function icon(name, size = 16) {
    const svg = document.createElementNS(SVGNS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', size);
    svg.setAttribute('height', size);
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('class', 'ic');
    for (const [tag, attrs] of ICONS[name] || []) {
      const node = document.createElementNS(SVGNS, tag);
      for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
      svg.append(node);
    }
    return svg;
  }

  /* ------------------------------------------------------------------ */
  /* Talking to the original page                                        */
  /* ------------------------------------------------------------------ */

  // "javascript:fn_viewMove('685558','b0','B');" -> { fn: 'fn_viewMove', args: [...] }
  function parseJsCall(href) {
    const m = /^\s*javascript:\s*([\w$]+)\s*\(([\s\S]*)\)\s*;?\s*$/.exec(href || '');
    if (!m) return null;
    const args = [];
    const re = /'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"|(-?\d+(?:\.\d+)?)/g;
    let a;
    while ((a = re.exec(m[2]))) args.push(a[1] != null ? a[1] : a[2] != null ? a[2] : a[3]);
    return { fn: m[1], args };
  }

  let proxySeq = 0;
  function proxyClick(el) {
    if (!el) return false;
    let id = el.getAttribute('data-klp-proxy');
    if (!id) {
      id = 'p' + (++proxySeq);
      el.setAttribute('data-klp-proxy', id);
    }
    document.dispatchEvent(new CustomEvent('klp:proxy-click', { detail: id }));
    return true;
  }

  // The page's own GET form that drives paging/filters (fn_pageMove etc.).
  function baseParams() {
    const form = document.getElementById('beginSearchForm');
    const out = [];
    if (!form) return out;
    for (const el of form.elements) {
      if (!el.name || el.name === '_csrf') continue;
      out.push([el.name, el.value]);
    }
    return out;
  }
  const getParam = (p, k) => { const e = p.find(([a]) => a === k); return e ? e[1] : null; };
  function setParam(p, k, v) {
    const i = p.findIndex(([a]) => a === k);
    if (i >= 0) p[i] = [k, v];
    else p.push([k, v]);
    return p;
  }
  function listUrl(mutate) {
    let p = baseParams();
    p = mutate(p) || p;
    // fn_pageMove always sends the current sort along.
    const sf = $('#sortField');
    const fl = $('#sortFlag');
    if (sf) setParam(p, 'order', sf.value);
    if (fl) setParam(p, 'orderValue', fl.value);
    return location.pathname + '?' + new URLSearchParams(p).toString();
  }
  const urlPage = (n) => listUrl((p) => setParam(p, 'page', String(n)));
  // The library drops back to the grouped overview (more='') after every
  // filter change. When a single 자료유형 is open we stay in that list instead.
  const hasTypeFq = (p) => p.some(([k, v]) => k === 'fq' && TYPE_FQ.test(v));
  const urlRefine = (fq) => listUrl((p) => {
    p.push(['fq', fq]);
    setParam(p, 'more', hasTypeFq(p) ? 'on' : '');
    setParam(p, 'page', '1');
  });
  const urlRefineDel = (fq) => listUrl((p) => {
    p = p.filter(([, v]) => v !== fq); // same as fn_refine_del
    setParam(p, 'more', hasTypeFq(p) ? 'on' : '');
    setParam(p, 'page', '1');
    return p;
  });
  // Mirrors what fn_yearSearch ends up submitting: an fq of PUBYEAR:[from TO to]
  // plus the human-readable 출판년 part of viewQuery. (The page's own year inputs
  // use an input mask that can't be driven from an extension, so we build the URL.)
  const YEAR_FQ = /^PUBYEAR:\[/;
  const YEAR_VIEW = /\s*(\[AND\])?\s*출판년:\([^)]*\)/g;
  const urlYear = (from, to) => listUrl((p) => {
    const a = from || '*';
    const b = to || '*';
    p = p.filter(([k, v]) => !(k === 'fq' && YEAR_FQ.test(v)));
    p.push(['fq', `PUBYEAR:[${a} TO ${b}]`]);
    const vq = (getParam(p, 'viewQuery') || '').replace(YEAR_VIEW, '');
    setParam(p, 'viewQuery', `${vq}[AND] 출판년:(${a}-${b})`);
    setParam(p, 'saveHistory', 'true');
    setParam(p, 'more', hasTypeFq(p) ? 'on' : '');
    setParam(p, 'page', '1');
    return p;
  });
  const urlYearClear = () => listUrl((p) => {
    p = p.filter(([k, v]) => !(k === 'fq' && YEAR_FQ.test(v)));
    setParam(p, 'viewQuery', (getParam(p, 'viewQuery') || '').replace(YEAR_VIEW, '').trim());
    setParam(p, 'more', hasTypeFq(p) ? 'on' : '');
    setParam(p, 'page', '1');
    return p;
  });
  const urlType = (fq) => listUrl((p) => {
    p = p.filter(([k, v]) => !(k === 'fq' && TYPE_FQ.test(v)));
    p.push(['fq', fq]);
    setParam(p, 'more', 'on');
    setParam(p, 'page', '1');
    return p;
  });
  const urlAllTypes = () => listUrl((p) => {
    p = p.filter(([k, v]) => !(k === 'fq' && TYPE_FQ.test(v)));
    setParam(p, 'more', '');
    setParam(p, 'page', '1');
    return p;
  });
  const detailUrl = (b, abstr) =>
    '/search/ctlgSearch/posesn/view.do?' +
    new URLSearchParams({ bibctrlno: b.id, se: b.se, ty: b.ty, ...(abstr ? { abstrView: 'y' } : {}) }).toString();

  /* ------------------------------------------------------------------ */
  /* Parsing                                                             */
  /* ------------------------------------------------------------------ */

  // "학술문화관(도서관)3층 과학기술도서 [서가번호:301] [Q325.5 .G66 2017]"
  function parseLocation(text) {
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

  function fieldText(info, cls) {
    const li = $('li.' + cls, info);
    if (!li) return '';
    const c = li.cloneNode(true);
    $$('b', c).forEach((b) => b.remove());
    return clean(c.textContent);
  }

  const PLACEHOLDER_IMG = /bookcover\d*\.(jpe?g|png|gif)|\/cover_[a-z]+\.(jpe?g|png)|noimg|no_image|noimage/i;

  function parseItem(el) {
    const info = $('.book_info', el);
    if (!info) return null;
    const titleA = $('.book_title a', info);
    const href = titleA ? titleA.getAttribute('href') || '' : '';
    const call = parseJsCall(href);
    let link = null;
    if (call && call.fn === 'fn_viewMove') {
      link = { kind: 'url', href: detailUrl({ id: call.args[0], se: call.args[1], ty: call.args[2] }) };
    } else if (/^https?:/i.test(href)) {
      link = { kind: 'external', href };
    } else if (titleA) {
      link = { kind: 'proxy', el: titleA };
    }

    const imgEl = $('.img_wrap_sbook img', el);
    const img = imgEl ? imgEl.getAttribute('src') || '' : '';
    const cover = img && !PLACEHOLDER_IMG.test(img) ? img : null;

    const locations = $$('p.place a.viewbibacs', info).map((a) => {
      const c = parseJsCall(a.getAttribute('href'));
      const span = $('span', a);
      const loc = parseLocation(clean(span ? span.textContent : a.textContent).replace(/^소장위치\s*/, ''));
      loc.bibacs = c && c.fn === 'fn_viewBibacs'
        ? { bibctrlno: c.args[0], brnlibCd: c.args[1], lcfpsCd: c.args[2] }
        : null;
      return loc;
    });

    const access = $$('li.access', info).map((li) => {
      const a = $('a[href]', li);
      if (!a) return null;
      const c = parseJsCall(a.getAttribute('href'));
      const target = c && c.args[0] ? c.args[0] : a.getAttribute('href');
      let host = '';
      try { host = new URL(target).hostname.replace(/^www\./, ''); } catch (e) { host = ''; }
      return { el: a, host, range: clean(($('em', li) || {}).textContent) };
    }).filter(Boolean);

    const actions = $$('.btn_area a', info).map((a) => {
      const raw = clean(a.textContent);
      const label = raw === 'URL' ? '온라인으로 보기' : raw;
      if (!label) return null;
      const c = parseJsCall(a.getAttribute('href'));
      if (c && c.fn === 'fn_viewMoveAbstr') {
        return { label, kind: 'url', href: detailUrl({ id: c.args[0], se: c.args[1], ty: c.args[2] }, true) };
      }
      return { label, kind: 'proxy', el: a };
    }).filter(Boolean);

    const notes = $$(':scope > p:not(.book_title):not(.place)', info)
      .map((p) => clean(p.textContent))
      .filter(Boolean);

    return {
      titleEl: titleA,
      titleText: clean(titleA ? titleA.textContent : ''),
      link,
      author: fieldText(info, 'author'),
      publisher: fieldText(info, 'publisher'),
      year: fieldText(info, 'day'),
      remarks: fieldText(info, 'remarks'),
      cover,
      locations,
      access,
      actions,
      notes,
    };
  }

  function parseGroups() {
    return $$('.result_list .rd-list').map((g) => {
      const tt = clean(($('.result_class_title', g) || {}).textContent);
      const m = /^(.*?)\s*\(([\d,]+)\)\s*$/.exec(tt);
      const moreA = $('.btn_morebook', g);
      const moreHref = moreA ? moreA.getAttribute('href') || '' : '';
      const c = parseJsCall(moreHref);
      let more = null;
      if (c && c.fn === 'fn_search_more') more = { type: 'local', fq: c.args[0] };
      else if (/^https?:/i.test(moreHref)) more = { type: 'external', url: moreHref };
      return {
        title: m ? m[1] : tt,
        count: m ? num(m[2]) : null,
        more,
        items: $$('.blist_cont', g).map(parseItem).filter(Boolean),
      };
    }).filter((g) => g.title);
  }

  function optionLabel(li) {
    const c = li.cloneNode(true);
    const cnt = num(($('.r_num_color', c) || {}).textContent);
    $$('.r_num_color', c).forEach((n) => n.remove());
    const label = clean(c.textContent).replace(/\(\s*\)\s*$/, '').trim();
    return { label, count: cnt };
  }

  function parseFacets() {
    const sections = $$('.result_limit .limit_list').map((sec) => {
      const title = clean(($('.limit_class_title b', sec) || {}).textContent);
      const options = $$('ul.txt_list > li', sec).map((li) => {
        const a = $('a[href*="fn_refine_del"]', li) || $('a[href^="javascript:"]', li);
        if (!a) return null;
        const call = parseJsCall(a.getAttribute('href'));
        if (!call || !call.args.length) return null;
        return { ...optionLabel(li), call, fq: call.args[0], el: a };
      }).filter(Boolean);
      return { title, options };
    }).filter((s) => s.title && s.options.length);

    // Year range: only offered when the page itself offers it.
    let year = null;
    if ($('#facetYearFrom') || $('[href*="fn_yearSearch"]')) {
      const fq = (baseParams().find(([k, v]) => k === 'fq' && /^PUBYEAR:\[/.test(v)) || [])[1] || null;
      const m = fq ? /^PUBYEAR:\[(\S+) TO (\S+)\]$/.exec(fq) : null;
      year = {
        fq,
        from: m && m[1] !== '*' ? m[1] : '',
        to: m && m[2] !== '*' ? m[2] : '',
      };
    }
    return { sections, year };
  }

  function parseSelected(facets, tabs) {
    const known = new Map();
    for (const s of facets.sections) for (const o of s.options) if (o.label) known.set(o.fq, { label: o.label, section: s.title });
    for (const t of tabs) known.set(t.fq, { label: t.label, section: '자료유형' });
    const seen = new Map();
    for (const a of $$('a[href*="fn_refine_del"]')) {
      const call = parseJsCall(a.getAttribute('href'));
      if (!call || !call.args.length) continue;
      const fq = call.args[0];
      if (seen.has(fq)) continue;
      const k = known.get(fq);
      const li = a.closest('li');
      const liText = li ? clean(li.textContent).replace(/\(?[\d,]+\)?$/, '').trim() : '';
      const sec = a.closest('.limit_list');
      seen.set(fq, {
        fq,
        label: (k && k.label) || liText || fq.replace(/^\^?FACTD_[A-Z_]+:/, ''),
        section: (k && k.section) || clean(sec ? ($('.limit_class_title b', sec) || {}).textContent : ''),
      });
    }
    const chips = Array.from(seen.values());
    const year = facets.year;
    if (year && year.fq) {
      chips.push({ fq: year.fq, label: `${year.from || '처음'}–${year.to || '현재'}`, section: '출판년', href: urlYearClear() });
    }
    return chips;
  }

  function parsePaging() {
    const box = $('.searched_num_paging');
    if (!box) return null;
    const m = /(\d+)\s*\/\s*(\d+)/.exec(clean(($('span', box) || {}).textContent));
    if (!m) return null;
    return { current: Number(m[1]), total: Number(m[2]), count: num(($('b', box) || {}).textContent) };
  }

  function parsePage() {
    const base = baseParams();
    if (!document.getElementById('beginSearchForm')) return { ok: false };
    const qs = base.filter(([k]) => k === 'q').map(([, v]) => clean(v)).filter(Boolean);
    const query = Array.from(new Set(qs)).join(' ');
    const more = getParam(base, 'more') === 'on';
    const currentTypeFq = (base.find(([k, v]) => k === 'fq' && TYPE_FQ.test(v)) || [])[1] || null;
    const groups = parseGroups();
    const facets = parseFacets();

    // Type tabs: prefer the 자료유형 facet, then the grouped results,
    // then what we remembered from the overview page for this exact query
    // and filter set (so remembered counts stay accurate).
    const otherFqs = base.filter(([k, v]) => k === 'fq' && v && !TYPE_FQ.test(v)).map(([, v]) => v).sort();
    const cacheKey = 'klp:types:' + query + '|' + otherFqs.join(',');
    let tabs = [];
    const typeFacet = facets.sections.find((s) => s.options.some((o) => o.call.fn === 'fn_search_more'));
    if (typeFacet) {
      tabs = typeFacet.options.filter((o) => o.call.fn === 'fn_search_more').map((o) => ({ label: o.label, count: o.count, fq: o.fq }));
    }
    if (tabs.length < 2) {
      const fromGroups = groups.filter((g) => g.more && g.more.type === 'local').map((g) => ({ label: g.title, count: g.count, fq: g.more.fq }));
      if (fromGroups.length > tabs.length) tabs = fromGroups;
    }
    const external = groups.filter((g) => g.more && g.more.type === 'external').map((g) => ({ label: g.title, count: g.count, url: g.more.url }));
    if (tabs.length >= 2) store.sset(cacheKey, { tabs, external });
    else {
      const cached = store.sget(cacheKey);
      if (cached && cached.tabs && cached.tabs.length >= 2) {
        tabs = cached.tabs;
        if (!external.length && cached.external) external.push(...cached.external);
      }
    }
    if (currentTypeFq && !tabs.some((t) => t.fq === currentTypeFq)) {
      const g = groups[0];
      tabs = tabs.concat([{ label: g ? g.title : '선택한 자료유형', count: g ? g.count : null, fq: currentTypeFq }]);
    }

    const selected = parseSelected(facets, tabs).filter((s) => !TYPE_FQ.test(s.fq));

    const sortField = $('#sortField');
    const sortFlag = $('#sortFlag');
    const sortBtn = $('button[onclick*="fn_sort"], a[href*="fn_sort("]');

    return {
      ok: true,
      query,
      more,
      currentTypeFq,
      groups,
      facets,
      tabs,
      external,
      selected,
      paging: parsePaging(),
      sort: sortField && sortFlag ? { field: sortField, flag: sortFlag, btn: sortBtn } : null,
    };
  }

  /* ------------------------------------------------------------------ */
  /* Holdings (대출 상태)                                                */
  /* ------------------------------------------------------------------ */

  const copiesCache = new Map();

  async function fetchCopies(b) {
    const key = b.bibctrlno + '|' + b.brnlibCd + '|' + b.lcfpsCd;
    if (copiesCache.has(key)) return copiesCache.get(key);
    const token = ($('meta[name="_csrf"]') || {}).content;
    const header = ($('meta[name="_csrf_header"]') || {}).content || 'X-CSRF-TOKEN';
    const headers = {
      'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
      'X-Requested-With': 'XMLHttpRequest',
    };
    if (token) headers[header] = token;
    const res = await fetch(ORIGIN + '/search/ajax/cmmnBibacsModal.do', {
      method: 'POST',
      credentials: 'same-origin',
      headers,
      body: new URLSearchParams(b),
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    // DOMParser never runs scripts, so the response is only read as data.
    const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
    const copies = $$('.vdtBox', doc).map((box) => {
      const row = (label) => $$('.v_detail', box).find((v) => clean(($('.title', v) || {}).textContent).startsWith(label));
      const ps = (d) => (d ? $$('.inner > p', d).filter((p) => !p.classList.contains('btn_box')).map((p) => clean(p.textContent)) : []);
      const loc = ps(row('소장위치'));
      return {
        regno: (ps(row('등록번호'))[0]) || '',
        place: loc[0] || '',
        callno: loc[1] || '',
        status: (ps(row('도서상태'))[0]) || '',
        due: (ps(row('반납예정일'))[0]) || '',
      };
    });
    copiesCache.set(key, copies);
    return copies;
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
    // Anything else: show the library's own wording instead of guessing what it means.
    const first = copies[0].status || '상태 미상';
    const same = copies.every((c) => c.status === copies[0].status);
    return { kind: kinds[0], text: same ? first : first + ' 외' };
  }

  /* ------------------------------------------------------------------ */
  /* Actions                                                             */
  /* ------------------------------------------------------------------ */

  function ensureKeyword(value) {
    const kw = $('#keyword');
    if (kw && value != null) kw.value = value;
    return kw;
  }

  function doSearch(q, model) {
    const query = clean(q);
    if (!query) return;
    const kw = ensureKeyword(query);
    const inner = $('#inner_search_chk');
    if (inner) inner.checked = false;
    const btn = $('a[href="javascript:fn_search();"], a[href^="javascript:fn_search()"]');
    if (kw && btn && proxyClick(btn)) return;
    // Fallback: same parameters as the library's main-page search box.
    const p = new URLSearchParams([
      ['qf', 'text'], ['q', query], ['fq', 'SEARCH_PROVD_YN:y'],
      ['saveHistory', 'true'], ['menuNm', 'ctlgSearchList'], ['mode', 'keyword'], ['ragSearch', 'n'],
    ]);
    location.href = location.pathname + '?' + p.toString();
  }

  async function copyText(btn, text) {
    try {
      await navigator.clipboard.writeText(text);
      btn.classList.add('copied');
      btn.setAttribute('aria-label', '복사됨');
      setTimeout(() => { btn.classList.remove('copied'); btn.setAttribute('aria-label', '청구기호 복사'); }, 1400);
    } catch (e) {
      window.prompt('청구기호', text);
    }
  }

  /* ------------------------------------------------------------------ */
  /* Rendering                                                           */
  /* ------------------------------------------------------------------ */

  function titleNodes(a) {
    if (!a) return [];
    return Array.from(a.childNodes).map((n) => {
      if (n.nodeType === 1 && n.classList.contains('result_txt')) return h('mark', null, n.textContent);
      return document.createTextNode(n.textContent);
    });
  }

  function badge(kind, text) {
    return h('span', { class: 'badge badge-' + kind }, text);
  }

  function renderCopies(box, copies) {
    box.replaceChildren();
    if (!copies.length) {
      box.append(h('p', { class: 'copies-empty' }, '등록된 소장 정보가 없어요.'));
      return;
    }
    box.append(h('ul', { class: 'copy-list' }, copies.map((c) =>
      h('li', { class: 'copy' },
        badge(statusKind(c.status), c.status || '상태 미상'),
        h('span', { class: 'copy-call mono' }, c.callno || ''),
        h('span', { class: 'copy-meta' },
          c.due ? h('span', { class: 'copy-due' }, '반납예정 ' + c.due) : null,
          c.regno ? h('span', { class: 'copy-reg' }, '등록번호 ' + c.regno) : null),
      ))));
  }

  function renderLocation(loc) {
    const wrap = h('div', { class: 'loc' });
    const copiesBox = h('div', { class: 'copies', hidden: true });

    let statusBtn = null;
    if (loc.bibacs) {
      const label = h('span', { class: 'status-label' }, '대출 상태');
      statusBtn = h('button', { class: 'status-btn', type: 'button', 'aria-expanded': 'false' }, label, icon('down', 14));
      statusBtn.addEventListener('click', async () => {
        const open = statusBtn.getAttribute('aria-expanded') === 'true';
        if (open) {
          statusBtn.setAttribute('aria-expanded', 'false');
          copiesBox.hidden = true;
          return;
        }
        statusBtn.setAttribute('aria-expanded', 'true');
        copiesBox.hidden = false;
        if (copiesBox.dataset.loaded) return;
        copiesBox.replaceChildren(h('p', { class: 'loading' }, h('span', { class: 'spinner' }), '소장 정보를 불러오는 중…'));
        try {
          const copies = await fetchCopies(loc.bibacs);
          copiesBox.dataset.loaded = '1';
          renderCopies(copiesBox, copies);
          const s = summarize(copies);
          label.replaceChildren(badge(s.kind, s.text));
        } catch (e) {
          copiesBox.replaceChildren(h('p', { class: 'copies-error' }, '소장 정보를 불러오지 못했어요. ',
            h('button', { class: 'linklike', type: 'button', onclick: () => { statusBtn.click(); statusBtn.click(); } }, '다시 시도')));
        }
      });
    }

    let callBtn = null;
    if (loc.callno) {
      callBtn = h('button', { class: 'callno', type: 'button', title: '청구기호 복사', 'aria-label': '청구기호 복사' },
        h('span', { class: 'mono' }, loc.callno),
        h('span', { class: 'callno-ic' }, icon('copy', 13), icon('check', 13)));
      callBtn.addEventListener('click', () => copyText(callBtn, loc.callno));
    }

    wrap.append(
      h('div', { class: 'loc-row' },
        h('div', { class: 'loc-place' },
          icon('pin', 15),
          h('span', null, loc.place || '소장위치'),
          loc.shelf ? h('span', { class: 'chip' }, '서가 ' + loc.shelf) : null),
        h('div', { class: 'loc-tools' }, callBtn, statusBtn)),
      copiesBox,
    );
    return wrap;
  }

  function coverEl(item, typeLabel) {
    const short = (typeLabel || '').replace(/^STAR Library\s*/i, '');
    const ph = () => h('div', { class: 'cover ph', 'aria-hidden': 'true' }, icon('book', 22), h('span', null, short));
    if (!item.cover) return ph();
    const img = h('img', { class: 'cover', src: item.cover, alt: '', loading: 'lazy', decoding: 'async' });
    img.addEventListener('error', () => img.replaceWith(ph()));
    return img;
  }

  function renderItem(item, typeLabel) {
    let title;
    const tnodes = titleNodes(item.titleEl);
    if (item.link && item.link.kind === 'url') {
      title = h('a', { class: 'title', href: item.link.href }, tnodes);
    } else if (item.link && item.link.kind === 'external') {
      title = h('a', { class: 'title', href: item.link.href, target: '_blank', rel: 'noopener noreferrer' }, tnodes, ' ', icon('external', 14));
    } else if (item.link) {
      title = h('button', { class: 'title linklike', type: 'button', onclick: () => proxyClick(item.link.el) }, tnodes);
    } else {
      title = h('span', { class: 'title' }, tnodes);
    }

    const meta = [item.author, item.publisher, item.year].filter(Boolean);
    const locs = item.locations.map(renderLocation);
    const MAX_LOCS = 3;
    let moreLocs = null;
    if (locs.length > MAX_LOCS) {
      locs.slice(MAX_LOCS).forEach((l) => { l.hidden = true; });
      moreLocs = h('button', { class: 'linklike small', type: 'button' }, `소장처 ${locs.length - MAX_LOCS}곳 더 보기`);
      moreLocs.addEventListener('click', () => { locs.forEach((l) => { l.hidden = false; }); moreLocs.remove(); });
    }

    const buttons = [
      ...item.access.map((a) => h('button', {
        class: 'btn btn-soft', type: 'button', onclick: () => proxyClick(a.el),
        title: a.range ? '이용 기간 ' + a.range : null,
      }, icon('external', 14), 'Online Access', a.host ? h('span', { class: 'btn-sub' }, a.host) : null)),
      ...item.actions.map((a) => (a.kind === 'url'
        ? h('a', { class: 'btn btn-ghost', href: a.href }, a.label)
        : h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => proxyClick(a.el) }, a.label))),
    ];

    return h('article', { class: 'item' },
      coverEl(item, typeLabel),
      h('div', { class: 'item-body' },
        h('h3', { class: 'item-title' }, title),
        meta.length ? h('p', { class: 'meta' }, meta.map((m, i) => [i ? h('span', { class: 'dot' }, '·') : null, h('span', null, m)])) : null,
        item.remarks ? h('p', { class: 'remarks' }, item.remarks) : null,
        item.notes.map((n) => h('p', { class: 'remarks' }, n)),
        locs.length ? h('div', { class: 'locs' }, locs, moreLocs) : null,
        buttons.length ? h('div', { class: 'actions' }, buttons) : null,
      ));
  }

  function renderTabs(model) {
    if (!model.tabs.length && !model.external.length) return null;
    const allActive = !model.currentTypeFq;
    const tab = (active, href, label, count, ext) => h('a', {
      class: 'tab' + (active ? ' active' : '') + (ext ? ' ext' : ''),
      href,
      'aria-current': active ? 'page' : null,
      target: ext ? '_blank' : null,
      rel: ext ? 'noopener noreferrer' : null,
    }, label, count != null ? h('span', { class: 'tab-count' }, fmt(count)) : null, ext ? icon('external', 12) : null);

    return h('nav', { class: 'tabs', 'aria-label': '자료유형' },
      tab(allActive, allActive ? '#' : urlAllTypes(), '전체', null),
      model.tabs.map((t) => tab(t.fq === model.currentTypeFq, urlType(t.fq), t.label, t.count)),
      model.external.map((t) => tab(false, t.url, t.label, t.count, true)));
  }

  const SORTS = [
    { label: '정확도순', field: '', flag: 'desc' },
    { label: '최신 출판순', field: 'PUBYEAR', flag: 'desc' },
    { label: '오래된 출판순', field: 'PUBYEAR', flag: 'asc' },
    { label: '자료명순', field: 'TITLE_SORT', flag: 'asc' },
    { label: '저자순', field: 'AUTHOR_SORT', flag: 'asc' },
    { label: '출판사순', field: 'PUBLISHER_SORT', flag: 'asc' },
  ];

  function renderSort(model) {
    if (!model.sort || !model.more) return null;
    const { field, flag, btn } = model.sort;
    let idx = SORTS.findIndex((s) => s.field === field.value && (s.field === '' || s.flag === flag.value));
    const options = SORTS.map((s, i) => h('option', { value: String(i), selected: i === idx }, s.label));
    if (idx < 0) options.unshift(h('option', { value: 'cur', selected: true }, '현재 정렬'));
    const select = h('select', { class: 'select', 'aria-label': '정렬' }, options);
    select.addEventListener('change', () => {
      const s = SORTS[Number(select.value)];
      if (!s) return;
      field.value = s.field;
      flag.value = s.flag;
      if (btn) proxyClick(btn);
      else location.href = urlPage(1);
    });
    return h('label', { class: 'sort' }, h('span', { class: 'sr' }, '정렬'), select);
  }

  function renderSummary(model) {
    const current = model.tabs.find((t) => t.fq === model.currentTypeFq);
    const sub = [];
    if (model.more && model.paging) {
      sub.push(`${current ? current.label + ' ' : ''}${fmt(model.paging.count)}건`);
      if (model.paging.total > 1) sub.push(`${fmt(model.paging.current)} / ${fmt(model.paging.total)} 페이지`);
    } else if (!model.more) {
      sub.push('자료유형별 미리보기');
    }
    return h('div', { class: 'summary' },
      h('div', null,
        h('h1', { class: 'heading' }, model.query ? h('span', { class: 'q' }, `‘${model.query}’`) : null, model.query ? ' 검색 결과' : '검색 결과'),
        sub.length ? h('p', { class: 'sub' }, sub.join(' · ')) : null),
      renderSort(model));
  }

  function renderChips(model) {
    if (!model.selected.length) return null;
    return h('div', { class: 'chips' },
      model.selected.map((s) => h('a', { class: 'fchip', href: s.href || urlRefineDel(s.fq), title: '필터 해제' },
        s.section ? h('span', { class: 'fchip-sec' }, s.section) : null, s.label, icon('x', 13))),
      model.selected.length > 1
        ? h('a', { class: 'linklike small', href: listUrl((p) => {
          const drop = new Set(model.selected.map((s) => s.fq));
          p = p.filter(([, v]) => !drop.has(v));
          setParam(p, 'more', hasTypeFq(p) ? 'on' : '');
          setParam(p, 'page', '1');
          return p;
        }) }, '모두 해제')
        : null);
  }

  function renderFacets(model) {
    const sections = model.facets.sections.filter((s) => s.title !== '자료유형');
    const year = model.facets.year;
    if (!sections.length && !year) return null;

    const LIMIT = 6;
    const blocks = sections.map((s) => {
      const items = s.options.map((o) => {
        const selected = o.call.fn === 'fn_refine_del';
        let el;
        const inner = [h('span', { class: 'f-label' }, o.label || o.fq), o.count != null ? h('span', { class: 'f-count' }, fmt(o.count)) : null];
        if (selected) el = h('a', { class: 'f-opt on', href: urlRefineDel(o.fq), title: '필터 해제' }, icon('check', 14), inner);
        else if (o.call.fn === 'fn_refine') el = h('a', { class: 'f-opt', href: urlRefine(o.fq) }, inner);
        else if (o.call.fn === 'fn_search_more') el = h('a', { class: 'f-opt', href: urlType(o.fq) }, inner);
        else el = h('button', { class: 'f-opt', type: 'button', onclick: () => proxyClick(o.el) }, inner);
        return h('li', null, el);
      });
      items.slice(LIMIT).forEach((li) => { li.hidden = true; });
      let toggle = null;
      if (items.length > LIMIT) {
        toggle = h('button', { class: 'linklike small f-more', type: 'button' }, `${items.length - LIMIT}개 더 보기`);
        toggle.addEventListener('click', () => { items.forEach((li) => { li.hidden = false; }); toggle.remove(); });
      }
      return h('section', { class: 'f-sec' }, h('h2', { class: 'f-title' }, s.title), h('ul', { class: 'f-list' }, items), toggle);
    });

    if (year) {
      const from = h('input', { class: 'input year', type: 'number', inputmode: 'numeric', placeholder: '부터', min: '1000', max: '2100', value: year.from, 'aria-label': '출판년 시작' });
      const to = h('input', { class: 'input year', type: 'number', inputmode: 'numeric', placeholder: '까지', min: '1000', max: '2100', value: year.to, 'aria-label': '출판년 끝' });
      const apply = h('button', { class: 'btn btn-soft small', type: 'submit' }, '적용');
      const form = h('form', { class: 'year-form' }, from, h('span', { class: 'faint' }, '–'), to, apply);
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const a = from.value.trim();
        const b = to.value.trim();
        if (!a && !b) {
          if (year.fq) location.href = urlYearClear();
          return;
        }
        location.href = urlYear(a, b);
      });
      blocks.push(h('section', { class: 'f-sec' }, h('h2', { class: 'f-title' }, '출판년'), form));
    }

    const details = h('details', { class: 'filters' },
      h('summary', { class: 'filters-toggle' }, icon('filter', 16), '필터', model.selected.length ? h('span', { class: 'tab-count' }, String(model.selected.length)) : null),
      h('div', { class: 'filters-body' }, blocks));
    const mq = window.matchMedia('(max-width: 900px)');
    details.open = !mq.matches;
    mq.addEventListener('change', (e) => { details.open = !e.matches; });
    return h('aside', { class: 'side' }, details);
  }

  function renderPager(model) {
    const p = model.paging;
    if (!model.more || !p || p.total <= 1) return null;
    const cur = p.current;
    const last = p.total;
    const pages = new Set([1, last]);
    for (let i = cur - 2; i <= cur + 2; i++) if (i >= 1 && i <= last) pages.add(i);
    const sorted = Array.from(pages).sort((a, b) => a - b);
    const out = [];
    sorted.forEach((n, i) => {
      if (i && n - sorted[i - 1] > 1) out.push(h('span', { class: 'pg-gap' }, '…'));
      out.push(n === cur
        ? h('span', { class: 'pg cur', 'aria-current': 'page' }, fmt(n))
        : h('a', { class: 'pg', href: urlPage(n) }, fmt(n)));
    });
    return h('nav', { class: 'pager', 'aria-label': '페이지' },
      cur > 1 ? h('a', { class: 'pg pg-arrow', href: urlPage(cur - 1), 'aria-label': '이전 페이지' }, icon('left')) : h('span', { class: 'pg pg-arrow off' }, icon('left')),
      out,
      cur < last ? h('a', { class: 'pg pg-arrow', href: urlPage(cur + 1), 'aria-label': '다음 페이지' }, icon('right')) : h('span', { class: 'pg pg-arrow off' }, icon('right')));
  }

  function renderResults(model) {
    const withItems = model.groups.filter((g) => g.items.length);
    if (!withItems.length) {
      return h('div', { class: 'empty' },
        h('p', { class: 'empty-title' }, model.query ? '검색 결과가 없어요' : '검색어를 입력해 주세요'),
        model.query ? h('p', { class: 'faint' }, '철자를 확인하거나 더 짧은 검색어로 다시 찾아보세요. 필터가 걸려 있다면 해제해 보세요.') : null);
    }

    if (model.more) {
      const current = model.tabs.find((t) => t.fq === model.currentTypeFq);
      const label = current ? current.label : withItems[0].title;
      return h('div', { class: 'panel' }, withItems.flatMap((g) => g.items.map((it) => renderItem(it, label))));
    }

    return model.groups.map((g) => {
      const moreLink = g.more
        ? (g.more.type === 'local'
          ? h('a', { class: 'more-link', href: urlType(g.more.fq) }, '모두 보기', icon('arrow', 14))
          : h('a', { class: 'more-link', href: g.more.url, target: '_blank', rel: 'noopener noreferrer' }, '사이트에서 보기', icon('external', 13)))
        : null;
      const head = h('div', { class: 'group-head' },
        h('h2', { class: 'group-title' }, g.title, g.count != null ? h('span', { class: 'group-count' }, fmt(g.count)) : null),
        moreLink);
      if (!g.items.length) return h('section', { class: 'group compact' }, head);
      return h('section', { class: 'group' }, head, h('div', { class: 'panel' }, g.items.map((it) => renderItem(it, g.title))));
    });
  }

  function renderTop(model, onDisable) {
    const input = h('input', {
      class: 'search-input', type: 'search', name: 'q', value: model.query,
      placeholder: '책, 논문, 저자를 검색하세요', 'aria-label': '검색어', autocomplete: 'off', enterkeyhint: 'search',
    });
    const form = h('form', { class: 'search', role: 'search' },
      h('span', { class: 'search-ic' }, icon('search', 18)),
      input,
      h('kbd', { class: 'kbd', title: '/ 키로 바로 검색' }, '/'),
      h('button', { class: 'search-btn', type: 'submit' }, '검색'));
    form.addEventListener('submit', (e) => { e.preventDefault(); doSearch(input.value, model); });

    const loginA = $$('body > header a, #top_mymenu_info a').find((a) => /^(LOGIN|LOGOUT|로그인|로그아웃)$/i.test(clean(a.textContent)));
    const loginBtn = loginA
      ? h('button', { class: 'nav-link', type: 'button', onclick: () => proxyClick(loginA) },
        /OUT|아웃/i.test(clean(loginA.textContent)) ? '로그아웃' : '로그인')
      : null;

    return {
      input,
      el: h('header', { class: 'top' },
        h('div', { class: 'top-in' },
          h('a', { class: 'brand', href: '/main.do', title: '도서관 메인' },
            logoMark(),
            h('span', { class: 'brand-text' }, 'KAIST Library', h('span', { class: 'brand-plus' }, 'Plus'))),
          form,
          h('nav', { class: 'nav' },
            h('a', { class: 'nav-link', href: '/myLibrary/myLoan.do' }, icon('user', 15), h('span', null, 'My Library')),
            loginBtn,
            h('button', { class: 'nav-link ghost', type: 'button', onclick: onDisable, title: '원래 도서관 화면으로 돌아가기' }, '원래 화면')))),
    };
  }

  function renderMain(model) {
    return h('main', { class: 'main' },
      renderFacets(model),
      h('section', { class: 'results' },
        renderSummary(model),
        renderTabs(model),
        renderChips(model),
        renderResults(model),
        renderPager(model)));
  }

  function renderApp(model, onDisable) {
    const top = renderTop(model, onDisable);
    const main = renderMain(model);
    const app = h('div', { class: 'klp' },
      top.el,
      main,
      h('footer', { class: 'foot' },
        h('p', null, 'KAIST Library Plus는 학생이 만든 비공식 확장 프로그램이에요. 내용은 도서관 사이트에서 그대로 가져옵니다.'),
        h('p', null, '선택 담기·인쇄·내보내기 같은 기능은 ',
          h('button', { class: 'linklike', type: 'button', onclick: onDisable }, '원래 화면'), '에서 쓸 수 있어요.')));
    return { app, main, input: top.input };
  }

  // Some result groups (e.g. STAR Library) arrive by AJAX after the page
  // loads. Watch the original list for a while and redraw the main area.
  function watchLateResults(rendered) {
    const list = $('.result_list');
    if (!list) return;
    const signature = () => $$('.result_list .rd-list').length + ':' + $$('.result_list .blist_cont').length;
    let last = signature();
    let timer = null;
    const obs = new MutationObserver(() => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        const now = signature();
        if (now === last) return;
        last = now;
        try {
          const fresh = renderMain(parsePage());
          rendered.main.replaceWith(fresh);
          rendered.main = fresh;
        } catch (err) {
          console.warn('[KAIST Library Plus] 늦게 도착한 결과를 그리지 못했어요.', err);
        }
      }, 250);
    });
    obs.observe(list, { childList: true, subtree: true });
    window.__klpObserver = obs;
    setTimeout(() => obs.disconnect(), 30000);
  }

  function renderFloating(onEnable) {
    return h('div', { class: 'klp floating-wrap' },
      h('button', { class: 'floating', type: 'button', onclick: onEnable, title: 'KAIST Library Plus 화면으로 보기' },
        logoMark('small'), '새 화면으로 보기'));
  }

  /* ------------------------------------------------------------------ */
  /* Boot                                                                */
  /* ------------------------------------------------------------------ */

  const PAGE_STYLE = `
    html.klp-on [data-klp-hide] { display: none !important; }
    html.klp-on, html.klp-on body { background: #f5f6f8 !important; min-width: 0 !important; }
    html.klp-on body { margin: 0 !important; padding: 0 !important; width: auto !important; overflow-x: hidden; }
    @media (prefers-color-scheme: dark) { html.klp-on, html.klp-on body { background: #0f1115 !important; } }
    #klp-host { display: block; position: relative; z-index: 1; }
    html:not(.klp-on) #klp-host { position: static; }
  `;

  let cssCache = null;
  async function loadCss() {
    if (cssCache != null) return cssCache;
    if (window.__KLP_CSS__) cssCache = window.__KLP_CSS__; // used by a local test harness only
    else if (IS_EXT) cssCache = await (await fetch(chrome.runtime.getURL('ui.css'))).text();
    else cssCache = '';
    return cssCache;
  }

  function teardown() {
    document.documentElement.classList.remove('klp-on');
    $$('[data-klp-hide]').forEach((el) => el.removeAttribute('data-klp-hide'));
    const host = document.getElementById('klp-host');
    if (host) host.remove();
    if (window.__klpKeyHandler) document.removeEventListener('keydown', window.__klpKeyHandler);
    if (window.__klpObserver) window.__klpObserver.disconnect();
  }

  async function init() {
    teardown();
    if (!document.getElementById('klp-page-style')) {
      document.head.append(h('style', { id: 'klp-page-style' }, PAGE_STYLE));
    }
    const css = await loadCss();
    const host = h('div', { id: 'klp-host' });
    document.body.append(host);
    const shadow = host.attachShadow({ mode: 'open' });
    shadow.append(h('style', null, css));

    const enable = () => { store.set(DISABLED_KEY, null); init(); window.scrollTo(0, 0); };
    const disable = () => { store.set(DISABLED_KEY, '1'); init(); window.scrollTo(0, 0); };

    if (store.get(DISABLED_KEY) === '1') {
      shadow.append(renderFloating(enable));
      return;
    }

    let model;
    try {
      model = parsePage();
    } catch (err) {
      console.warn('[KAIST Library Plus] 화면을 읽지 못해 원래 화면을 그대로 둡니다.', err);
      host.remove();
      return;
    }
    if (!model.ok) { host.remove(); return; }

    let rendered;
    try {
      rendered = renderApp(model, disable);
    } catch (err) {
      console.warn('[KAIST Library Plus] 새 화면을 그리지 못해 원래 화면을 그대로 둡니다.', err);
      host.remove();
      return;
    }

    HIDE_SELECTORS.forEach((sel) => $$(sel).forEach((el) => el.setAttribute('data-klp-hide', '')));
    document.documentElement.classList.add('klp-on');
    shadow.append(rendered.app);
    watchLateResults(rendered);

    window.__klpKeyHandler = (e) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.composedPath()[0];
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      e.preventDefault();
      rendered.input.focus();
      rendered.input.select();
    };
    document.addEventListener('keydown', window.__klpKeyHandler);
  }

  init();
})();
