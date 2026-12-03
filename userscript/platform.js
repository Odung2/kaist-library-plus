// What the app needs from the browser it runs in — userscript version.
// Same exports as app/js/platform.js; build.mjs puts this file in its place.
//
// Here the app runs on a library.kaist.ac.kr tab, so library requests are
// plain same-origin requests. For Clicker (libit.kaist.ac.kr) the app keeps a
// hidden frame instead of the extension's background tab: the frame gets its
// ticket from the library exactly like the library's own 협업공간 button, and
// the userscript copy running inside the frame (clicker-page.js, bridge mode)
// runs Clicker's own requests there and answers over postMessage.

/* global __KLP_VERSION__ */
const LIB = 'https://library.kaist.ac.kr';
export const CLICKER = 'https://libit.kaist.ac.kr';
const FIREWALL = 'https://wfrd.kaist.ac.kr';

export const version = () => __KLP_VERSION__;

export const bridgeHint = '화면 뒤에서 예약 시스템에 연결하고 있어요. 잠시만 기다려 주세요.';

let bridge = null; // { frame, onEvent, heard, seq, waiting }

export const currentBridge = () => bridge;

export function closeBridge() {
  if (!bridge) return;
  const b = bridge;
  bridge = null;
  clearTimeout(b.silence);
  for (const done of b.waiting.values()) done(null);
  b.waiting.clear();
  b.frame.remove();
}

const fail = (b, message) => { if (bridge === b) b.onEvent({ event: 'error', message }); };
const UNREACHABLE = '예약 시스템이 응답하지 않아요. Safari 설정 → 확장 프로그램 → Userscripts에서 libit.kaist.ac.kr도 허용했는지 확인하거나, 아래 "Clicker 화면으로 열기"를 써 주세요.';

export function openBridge(roomNo, onEvent) {
  closeBridge();
  const name = 'klp-bridge-' + Math.random().toString(36).slice(2);
  const frame = document.createElement('iframe');
  frame.name = name;
  frame.title = '예약 시스템 연결';
  frame.tabIndex = -1;
  frame.setAttribute('aria-hidden', 'true');
  // No allow-modals: Clicker's alert()/confirm() stay silent (confirm → "no"),
  // like the extension's clicker-guard. No allow-top-navigation: Clicker can
  // never move the app page itself.
  frame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-forms');
  frame.style.cssText = 'position:fixed;left:-10px;top:-10px;width:1px;height:1px;border:0;opacity:0;pointer-events:none;';
  document.body.append(frame);
  const b = { frame, onEvent, heard: false, seq: 0, waiting: new Map(), silence: null };
  bridge = b;

  // Same request as the library's fn_fcltyReserve (see launch.js).
  setTimeout(() => { if (bridge === b) onEvent({ event: 'progress', step: 'library' }); }, 0);
  fetch(`/main/fcltyReserve.do?${new URLSearchParams({ roomNo })}`, {
    credentials: 'same-origin',
    headers: { 'X-Requested-With': 'XMLHttpRequest' },
  })
    .then((r) => r.json())
    .then((data) => {
      if (bridge !== b) return;
      if (!data || !data.result) {
        fail(b, (data && data.resultMsg) || '예약 시스템을 열지 못했어요. 도서관에 로그인했는지 확인해 주세요.');
        return;
      }
      onEvent({ event: 'progress', step: 'ticket' });
      const form = document.createElement('form');
      form.method = 'POST';
      form.target = name;
      // strtype 4 = Clicker's own "예약신청" menu (starts at 유의사항). The
      // fragment never reaches the server; the script inside the frame reads it.
      form.action = `${CLICKER}/Clicker/UserPublicObjectsAction/#klp-room=${encodeURIComponent(roomNo)}&klp-bridge=1`;
      const fields = [['SpaceTypeID', data.SpaceTypeID], ['actiondate', data.actiondate], ['strUserid', data.strUserid], ['Secretdata', data.Secretdata], ['GroupId', ''], ['strtype', '4'], ['Eng', 'false']];
      for (const [k, v] of fields) {
        const input = document.createElement('input');
        input.type = 'hidden';
        input.name = k;
        input.value = v == null ? '' : String(v);
        form.append(input);
      }
      document.body.append(form);
      form.submit();
      form.remove();
      // The frame loads, but nobody in it answers: the userscript isn't
      // allowed on libit.kaist.ac.kr, or Clicker refused to be framed.
      frame.addEventListener('load', () => {
        clearTimeout(b.silence);
        b.silence = setTimeout(() => { if (!b.heard) fail(b, UNREACHABLE); }, 5000);
      });
    })
    .catch(() => fail(b, '로그인이 필요해요. 도서관에 로그인한 뒤 다시 시도해 주세요.'));
  return b;
}

window.addEventListener('message', (e) => {
  const b = bridge;
  if (!b || e.source !== b.frame.contentWindow) return;
  if (e.origin !== CLICKER && e.origin !== FIREWALL) return;
  const d = e.data;
  if (!d || d.klp !== 1) return;
  b.heard = true;
  if (d.type === 'klp:bridge' && d.msg) b.onEvent(d.msg);
  else if (d.type === 'klp:resp' && e.origin === CLICKER) {
    const done = b.waiting.get(d.id);
    if (done) { b.waiting.delete(d.id); done(d.resp); }
  }
});

const lost = () => Object.assign(new Error('예약 시스템 연결이 끊겼어요.'), { kind: 'session' });

export function bridgeSend(msg) {
  return new Promise((resolve, reject) => {
    const b = bridge;
    const win = b && b.frame.contentWindow;
    if (!win) { reject(lost()); return; }
    const id = ++b.seq;
    // Booking checks a few things in a row; give up only after a long pause.
    const timer = setTimeout(() => { b.waiting.delete(id); reject(lost()); }, 60000);
    b.waiting.set(id, (resp) => {
      clearTimeout(timer);
      if (!resp) reject(lost());
      else if (resp.ok) resolve(resp.data);
      else reject(Object.assign(new Error(resp.error || '예약 시스템이 요청을 처리하지 못했어요.'), { kind: resp.kind }));
    });
    win.postMessage({ klp: 1, type: 'klp:req', id, msg }, CLICKER);
  });
}

// A hidden frame has nothing to show; the "Clicker 화면으로 열기" link is the way to look.
export const canShowBridge = () => false;
export function showBridge() {}

// A userscript manager runs on the sites the user allowed; nothing to ask here.
export const hasClickerAccess = () => Promise.resolve(true);
export const requestClickerAccess = () => Promise.resolve(true);

export { LIB };
