/*
 * KAIST Library Plus — page bridge (runs in the page's MAIN world).
 *
 * The library page wires most actions to `javascript:fn_xxx()` links.
 * Content scripts live in an isolated world, so instead of calling page
 * functions directly, content.js tags the page's own element and asks this
 * bridge to click it. That way every action runs exactly the code the
 * library wrote, as if the user had clicked the original button.
 */
(() => {
  if (window.__klpBridge) return;
  window.__klpBridge = true;

  document.addEventListener('klp:proxy-click', (event) => {
    const id = String(event.detail || '');
    if (!/^p\d+$/.test(id)) return;
    const el = document.querySelector('[data-klp-proxy="' + id + '"]');
    if (el) el.click();
  });
})();
