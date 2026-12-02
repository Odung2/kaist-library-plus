/*
 * KAIST Library Plus — notices KAIST's "Web Service Security" block page
 * (wfrd.kaist.ac.kr). If the hidden tab the app uses for Clicker lands here,
 * the app says so right away instead of waiting. The app ignores this from
 * any other tab. It only reads the page; it does not try to get past it.
 */
(() => {
  const first = ((document.body && document.body.innerText) || '').trim().split('\n')[0] || '';
  try {
    chrome.runtime.sendMessage({ type: 'klp:bridge', event: 'blocked', message: first.slice(0, 200) }).catch(() => {});
  } catch (e) { /* app closed */ }
})();
