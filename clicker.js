/*
 * KAIST Library Plus — Clicker page script (runs on libit.kaist.ac.kr/Clicker/*).
 * Loads the timetable/booking module. Everything it does goes through this
 * Clicker page's own origin, exactly like Clicker's own buttons.
 *
 * In the hidden tab the app drives (bridge mode) it also reports progress and
 * passes on Clicker's alert messages (see clicker-guard.js) so the app never
 * waits on a tab that is stuck.
 */
(() => {
  if (window.__klpClicker) return;
  window.__klpClicker = true;

  let bridge = /klp-bridge=1/.test(location.hash);
  try {
    if (bridge) sessionStorage.setItem('klp:bridge', '1');
    else bridge = sessionStorage.getItem('klp:bridge') === '1';
  } catch (e) { /* storage blocked */ }

  const tell = (msg) => {
    try { chrome.runtime.sendMessage({ type: 'klp:bridge', ...msg }).catch(() => {}); } catch (e) { /* app closed */ }
  };

  if (bridge) {
    tell({ event: 'progress', step: 'clicker' });
    window.addEventListener('klp:dialog', (e) => {
      let d = null;
      try { d = JSON.parse(e.detail); } catch (err) { /* not ours */ }
      if (d && d.message) tell({ event: 'notice', kind: d.kind, message: d.message });
    });
  }

  const run = async () => {
    try {
      const mod = await import(chrome.runtime.getURL('app/js/clicker-page.js'));
      await mod.mount();
    } catch (err) {
      if (bridge) tell({ event: 'error', message: '예약 시스템 화면을 읽지 못했어요.' });
      console.warn('[KAIST Library Plus] Clicker 화면을 꾸미지 못해 원래 화면을 그대로 둡니다.', err);
    }
  };
  // After the page's own ready handlers, like document_idle.
  const later = () => setTimeout(run, 0);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', later, { once: true });
  else later();
})();
