/*
 * KAIST Library Plus — Clicker launcher (runs on library.kaist.ac.kr/main.do).
 *
 * The app opens  https://library.kaist.ac.kr/main.do#klp-space=<roomNo>[&bridge=1]
 * and this script does exactly what the library's own "협업공간 예약" button
 * does (fn_fcltyReserve): ask the library for a Clicker ticket and post it to
 * Clicker. The only difference is that it opens in this tab instead of a popup.
 * The request therefore leaves from the library page itself, like the
 * official button.
 *
 * bridge=1: the app opened this tab in the background and will drive Clicker
 * from its own screen (see app/js/clicker-page.js, bridge mode).
 */
(() => {
  'use strict';
  if (!/^#klp-space=/.test(location.hash)) return;
  const q = new URLSearchParams(location.hash.slice(1));
  const roomNo = q.get('klp-space');
  if (!/^\d+$/.test(roomNo || '')) return;
  const bridge = q.get('bridge') === '1';
  history.replaceState(null, '', location.pathname + location.search);

  const note = document.createElement('div');
  note.setAttribute('style', [
    'position:fixed', 'inset:0', 'z-index:2147483646', 'display:grid', 'place-items:center',
    'background:rgba(245,246,248,.94)', 'font:600 16px/1.5 -apple-system,BlinkMacSystemFont,"Apple SD Gothic Neo",sans-serif', 'color:#15181d',
  ].join(';'));
  note.textContent = bridge ? 'KAIST Library Plus가 예약 시스템에 연결하고 있어요. 이 탭은 자동으로 닫혀요.' : '협업공간 예약 시스템으로 이동하고 있어요…';
  document.body.append(note);

  const tell = (msg) => {
    if (!bridge) return;
    try { chrome.runtime.sendMessage({ type: 'klp:bridge', ...msg }).catch(() => {}); } catch (e) { /* app gone */ }
  };
  tell({ event: 'progress', step: 'library' });

  const fail = (msg) => {
    note.textContent = msg;
    note.style.cursor = 'pointer';
    note.addEventListener('click', () => note.remove());
    tell({ event: 'error', message: msg.replace(/\s*\(눌러서 닫기\)$/, '') });
  };

  fetch('/main/fcltyReserve.do?' + new URLSearchParams({ roomNo }), {
    credentials: 'same-origin',
    headers: { 'X-Requested-With': 'XMLHttpRequest' },
  })
    .then((r) => r.json())
    .then((data) => {
      if (!data || !data.result) {
        fail((data && data.resultMsg) || '예약 시스템을 열지 못했어요. 도서관에 로그인했는지 확인해 주세요. (눌러서 닫기)');
        return;
      }
      tell({ event: 'progress', step: 'ticket' });
      const form = document.createElement('form');
      form.method = 'POST';
      const fields = [['SpaceTypeID', data.SpaceTypeID], ['actiondate', data.actiondate], ['strUserid', data.strUserid], ['Secretdata', data.Secretdata]];
      // strtype 4 = Clicker's own "예약신청" menu (starts at 유의사항).
      // The fragment never reaches the server; the Clicker-side script reads it.
      form.action = 'https://libit.kaist.ac.kr/Clicker/UserPublicObjectsAction/#klp-room=' + roomNo + (bridge ? '&klp-bridge=1' : '');
      fields.push(['GroupId', ''], ['strtype', '4'], ['Eng', 'false']);
      for (const [k, v] of fields) {
        const input = document.createElement('input');
        input.type = 'hidden';
        input.name = k;
        input.value = v == null ? '' : String(v);
        form.append(input);
      }
      document.body.append(form);
      form.submit();
    })
    .catch(() => fail('로그인이 필요해요. 도서관에 로그인한 뒤 다시 시도해 주세요. (눌러서 닫기)'));
})();
