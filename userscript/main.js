// Entry of the userscript build (runs at document-start on every matched page).
// build.mjs bundles it with the app modules; `__require(name)` loads one of
// them, `__KLP_CSS__` is ui.css + app.css, and `runLauncher()` is launch.js.
//
//   library.kaist.ac.kr/main.do?klp…        → the app takes over this tab
//   library.kaist.ac.kr/main.do#klp-space=N → opens Clicker in this tab
//                                              (the app's "Clicker 화면으로 열기")
//   library.kaist.ac.kr/kaibook/*#klp-review → 카이북클럽 review form with the book chosen
//   other library pages                     → a small button that opens the app
//   libit.kaist.ac.kr/Clicker/* in the app's hidden frame → bridge for the app
//   libit.kaist.ac.kr/Clicker/* as a normal page          → timetable on top of Clicker
//   wfrd.kaist.ac.kr in the app's hidden frame → tells the app the firewall bounced it

/* global __require, __KLP_CSS__, __KLP_KAIBOOK__, runLauncher, GM */
const LIB = 'https://library.kaist.ac.kr';
const APP_PATH = '/main.do?klp=1#/';
const inFrame = (() => { try { return window.top !== window; } catch (e) { return true; } })();

const onReady = (fn) => {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(fn, 0), { once: true });
  else setTimeout(fn, 0);
};

// The userscript manager's storage, read once up front so store.js can stay
// synchronous. Without it (a manager lacking GM.*) the library site's
// localStorage is used, under the same "klp:" keys the extension uses.
async function managerStorage() {
  if (typeof GM === 'undefined' || !GM || typeof GM.getValue !== 'function' || typeof GM.setValue !== 'function') return null;
  try {
    const keys = typeof GM.listValues === 'function' ? await GM.listValues() : ['klp:favorites', 'klp:recent', 'klp:covers', 'klp:pageSize'];
    const cache = new Map();
    await Promise.all(keys.filter((k) => /^klp:/.test(k)).map(async (k) => cache.set(k, await GM.getValue(k, null))));
    return {
      get: (k) => (cache.has(k) ? cache.get(k) : null),
      set: (k, v) => { cache.set(k, v); Promise.resolve(GM.setValue(k, v)).catch(() => {}); },
    };
  } catch (e) {
    return null;
  }
}

function el(tag, attrs = {}, text) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  if (text) node.textContent = text;
  return node;
}

const LOGO = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" rx="22" fill="#0d4ea6"/><rect x="20" y="27" width="27.5" height="48" rx="4" fill="#fff"/><rect x="52.5" y="27" width="27.5" height="48" rx="4" fill="#fff"/></svg>');

/* ------------------------------------------------------------------ */
/* library.kaist.ac.kr                                                 */
/* ------------------------------------------------------------------ */

// The tab stays on the library's origin, so the app's requests are ordinary
// same-origin requests. The library page itself is only a host: a CSP
// <meta> placed before the parser reaches any <script> keeps the library's
// own scripts from running, the page stays hidden while it loads, and once
// it has been parsed its content is swapped for the app. (Stopping the load
// instead leaves Chrome unable to paint the page again.)
function takeOver() {
  const root = document.documentElement || document.appendChild(document.createElement('html'));
  const early = document.createElement('head');
  early.append(
    el('meta', { 'http-equiv': 'Content-Security-Policy', content: "script-src 'none'; object-src 'none'" }),
    el('style', {}, 'html{visibility:hidden!important;background:#f5f6f8}'));
  root.prepend(early);
  const storage = managerStorage(); // read while the page loads
  onReady(async () => {
    const head = document.createElement('head');
    head.append(
      el('meta', { charset: 'utf-8' }),
      el('meta', { name: 'viewport', content: 'width=device-width, initial-scale=1, viewport-fit=cover' }),
      el('meta', { name: 'theme-color', content: '#0d4ea6' }),
      el('meta', { name: 'apple-mobile-web-app-title', content: 'Library Plus' }),
      el('link', { rel: 'icon', href: LOGO }),
      el('link', { rel: 'apple-touch-icon', href: LOGO }),
      el('title', {}, 'KAIST Library Plus'),
      el('style', {}, __KLP_CSS__));
    root.replaceChildren(head, document.createElement('body'));
    root.setAttribute('lang', 'ko');
    for (const a of Array.from(root.attributes)) if (a.name !== 'lang') root.removeAttribute(a.name);
    const kv = await storage;
    if (kv) __require('store').useStorage(kv);
    __require('app'); // boot() draws the app into <body>
  });
}

// A small way into the app from the library's own pages.
function entryButton() {
  if (!document.body || document.getElementById('klp-open-app')) return;
  const a = el('a', { id: 'klp-open-app', href: LIB + APP_PATH, title: 'KAIST Library Plus로 보기' });
  a.setAttribute('style', [
    'position:fixed', 'right:14px', 'bottom:calc(14px + env(safe-area-inset-bottom))', 'z-index:2147483000',
    'display:flex', 'align-items:center', 'gap:8px', 'padding:9px 14px 9px 10px', 'border-radius:999px',
    'background:#0d4ea6', 'color:#fff', 'text-decoration:none', 'box-shadow:0 6px 18px rgba(13,78,166,.35)',
    'font:600 14px/1 -apple-system,BlinkMacSystemFont,"Apple SD Gothic Neo","Noto Sans KR",sans-serif',
  ].join(';'));
  const img = el('img', { src: LOGO, alt: '', width: '22', height: '22' });
  img.setAttribute('style', 'display:block;width:22px;height:22px;border-radius:6px;box-shadow:0 0 0 1.5px rgba(255,255,255,.7)');
  a.append(img, document.createTextNode('Library Plus'));
  // The library's pages are desktop-width; on a phone they are shown zoomed
  // out, so the button is scaled back up to a tappable size.
  const zoomedOut = window.matchMedia('(pointer: coarse)').matches && screen.width ? document.documentElement.clientWidth / screen.width : 1;
  if (zoomedOut > 1.2) {
    a.style.transformOrigin = 'right bottom';
    a.style.transform = `scale(${Math.min(zoomedOut, 3).toFixed(2)})`;
  }
  document.body.append(a);
}

// kaibook.js opens 카이북클럽's own review form, so it has to run in the page's
// world: it goes in as a <script> (카이북클럽 sets no CSP). It does nothing
// unless the app sent this tab there.
function pageScript(code) {
  const s = document.createElement('script');
  s.textContent = code;
  (document.head || document.documentElement).append(s);
  s.remove();
}

function onLibrary() {
  if (inFrame) return;
  const appPage = location.pathname === '/main.do' && new URLSearchParams(location.search).has('klp');
  if (appPage) { takeOver(); return; }
  if (/^#klp-space=/.test(location.hash)) { onReady(runLauncher); return; }
  if (location.pathname.startsWith('/kaibook/')) pageScript(__KLP_KAIBOOK__);
  onReady(entryButton);
}

/* ------------------------------------------------------------------ */
/* libit.kaist.ac.kr (Clicker)                                         */
/* ------------------------------------------------------------------ */

// Bridge mode: only inside the app's hidden frame (it posts to this frame
// with #klp-bridge=1). Requests are taken only from the library page that
// owns the frame, and replies go only to it.
function bridgeFlag() {
  if (!inFrame) return false;
  const on = /klp-bridge=1/.test(location.hash);
  try {
    if (on) sessionStorage.setItem('klp:bridge', '1');
    return on || sessionStorage.getItem('klp:bridge') === '1';
  } catch (e) {
    return on;
  }
}

const toApp = (data) => { try { window.parent.postMessage({ klp: 1, ...data }, LIB); } catch (e) { /* app gone */ } };

const clickerHost = {
  bridge: bridgeFlag,
  tell: (msg) => toApp({ type: 'klp:bridge', msg }),
  listen(handle) {
    window.addEventListener('message', (e) => {
      if (e.source !== window.parent || e.origin !== LIB) return;
      const d = e.data;
      if (!d || d.klp !== 1 || d.type !== 'klp:req') return;
      const reply = handle(d.msg) || Promise.resolve({ ok: false, error: '예약 시스템 연결이 끊겼어요.', kind: 'session' });
      reply.then((resp) => toApp({ type: 'klp:resp', id: d.id, resp }));
    });
  },
  css: () => Promise.resolve(__KLP_CSS__),
};

function onClicker() {
  const bridge = bridgeFlag();
  if (bridge) clickerHost.tell({ event: 'progress', step: 'clicker' });
  onReady(async () => {
    try {
      await __require('clicker-page').mount(clickerHost);
    } catch (err) {
      if (bridge) clickerHost.tell({ event: 'error', message: '예약 시스템 화면을 읽지 못했어요.' });
      console.warn('[KAIST Library Plus] Clicker 화면을 꾸미지 못해 원래 화면을 그대로 둡니다.', err);
    }
  });
}

/* ------------------------------------------------------------------ */
/* wfrd.kaist.ac.kr (KAIST's web firewall notice)                      */
/* ------------------------------------------------------------------ */

// Only read, never worked around: the app just says the connection was blocked.
function onFirewall() {
  if (!inFrame) return;
  onReady(() => {
    const first = ((document.body && document.body.innerText) || '').trim().split('\n')[0] || '';
    toApp({ type: 'klp:bridge', msg: { event: 'blocked', message: first.slice(0, 200) } });
  });
}

// Once per page, even if a manager injects twice.
if (!window.__klpUserscript) {
  window.__klpUserscript = true;
  if (location.hostname === 'library.kaist.ac.kr') onLibrary();
  else if (location.hostname === 'libit.kaist.ac.kr') onClicker();
  else if (location.hostname === 'wfrd.kaist.ac.kr') onFirewall();
}
