/*
 * KAIST Library Plus — Clicker dialog relay (page world, document_start).
 *
 * Only in the hidden tab the app drives (bridge mode). Clicker uses alert()
 * for messages such as "로그인 상태가 아닙니다". In a background tab nobody can
 * press OK, so the tab would freeze and the app would wait in vain. Here the
 * message is handed to the app instead, which shows it on its own screen.
 * confirm() answers "no" so nothing is accepted on the user's behalf.
 * Clicker tabs the user opens themselves are left untouched.
 */
(() => {
  'use strict';
  let on = /klp-bridge=1/.test(location.hash);
  try { on = on || sessionStorage.getItem('klp:bridge') === '1'; } catch (e) { /* storage blocked */ }
  if (!on) return;
  const relay = (kind, message) => {
    window.dispatchEvent(new CustomEvent('klp:dialog', {
      detail: JSON.stringify({ kind, message: message == null ? '' : String(message) }),
    }));
  };
  window.alert = function (message) { relay('alert', message); };
  window.confirm = function (message) { relay('confirm', message); return false; };
  window.prompt = function (message) { relay('prompt', message); return null; };
})();
