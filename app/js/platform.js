// What the app needs from the browser it runs in — Chrome extension version.
// The userscript build (userscript/platform.js) swaps in its own file with the
// same exports, so app.js works unchanged in both.

const LIB = 'https://library.kaist.ac.kr';

export const version = () => chrome.runtime.getManifest().version;

/* ------------------------------------------------------------------ */
/* Clicker bridge: a background tab on Clicker's own page               */
/* ------------------------------------------------------------------ */
// The tab opens through the library page (launch.js), the same way the
// library's own 협업공간 button does it, and clicker-page.js (bridge mode)
// runs Clicker's own requests there for the app.

export const bridgeHint = '탭 줄에 연결용 탭이 하나 생겨요. 건드리지 않아도 되고, 이 화면을 나가면 저절로 닫혀요.';

let bridge = null; // { tabId, listener, pending }

export const currentBridge = () => bridge;

export function closeBridge() {
  if (!bridge) return;
  const { tabId, listener } = bridge;
  bridge = null;
  chrome.runtime.onMessage.removeListener(listener);
  if (tabId != null) chrome.tabs.remove(tabId).catch(() => {});
}

export function openBridge(roomNo, onEvent) {
  closeBridge();
  const b = { tabId: null, listener: null, pending: [] };
  b.listener = (msg, sender) => {
    if (!msg || msg.type !== 'klp:bridge' || !sender.tab) return;
    if (b.tabId == null) { b.pending.push([msg, sender.tab.id]); return; }
    if (sender.tab.id === b.tabId) onEvent(msg);
  };
  chrome.runtime.onMessage.addListener(b.listener);
  bridge = b;
  const url = `${LIB}/main.do#klp-space=${encodeURIComponent(roomNo)}&bridge=1`;
  chrome.tabs.create({ url, active: false }).then((tab) => {
    if (bridge !== b) { chrome.tabs.remove(tab.id).catch(() => {}); return; }
    b.tabId = tab.id;
    for (const [m, id] of b.pending) if (id === tab.id) onEvent(m);
    b.pending = [];
  });
  return b;
}

const lost = () => Object.assign(new Error('예약 시스템 연결이 끊겼어요.'), { kind: 'session' });

export function bridgeSend(msg) {
  return new Promise((resolve, reject) => {
    if (!bridge || bridge.tabId == null) { reject(lost()); return; }
    chrome.tabs.sendMessage(bridge.tabId, msg, (resp) => {
      if (chrome.runtime.lastError || !resp) { reject(lost()); return; }
      if (resp.ok) resolve(resp.data);
      else reject(Object.assign(new Error(resp.error || '예약 시스템이 요청을 처리하지 못했어요.'), { kind: resp.kind }));
    });
  });
}

// The bridge is a real tab the user can look at when it gets stuck.
export const canShowBridge = (b) => !!b && b.tabId != null;
export function showBridge(b) {
  if (canShowBridge(b)) chrome.tabs.update(b.tabId, { active: true }).catch(() => {});
}

/* ------------------------------------------------------------------ */
/* Site access                                                         */
/* ------------------------------------------------------------------ */
// The Clicker-side scripts only run if Chrome lets this extension onto
// libit.kaist.ac.kr (site access can be narrowed in Chrome's settings).
const CLICKER_ORIGINS = ['https://libit.kaist.ac.kr/Clicker/*'];
// Asked for together so the firewall notice page (only read, see blocked.js)
// is covered by the same Chrome prompt.
const REQUEST_ORIGINS = [...CLICKER_ORIGINS, 'https://wfrd.kaist.ac.kr/*'];

export const hasClickerAccess = () => chrome.permissions.contains({ origins: CLICKER_ORIGINS }).catch(() => true);
export const requestClickerAccess = () => chrome.permissions.request({ origins: REQUEST_ORIGINS }).catch(() => false);
