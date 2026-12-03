// KAIST Library Plus — timetable + booking UI drawn on top of Clicker's own
// "자원 및 일시선택" page (libit.kaist.ac.kr). Loaded by clicker.js (extension)
// or bundled into the userscript, which passes its own `host` to mount().
//
// All requests are same-origin requests from this Clicker page, with the same
// endpoints and fields Clicker's own scripts use:
//   getStudyRoomMatrix → ValidPermissionStudyRoom / ValidPermissionUser →
//   Create form (allowed durations) → IsClickerUserFoundWithName → BookingPublicObjects

import { h, icon, clean, num, fmt, logoMark } from './dom.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));

export class ClickerError extends Error {
  constructor(message, kind) {
    super(message);
    this.kind = kind;
  }
}

/* ------------------------------------------------------------------ */
/* Page context                                                        */
/* ------------------------------------------------------------------ */

function pageScripts() {
  return $$('script').filter((s) => !s.src).map((s) => s.textContent).join('\n');
}

// Values Clicker printed into this page for its own GoNext/GoUpdateNext calls.
export function readContext() {
  const js = pageScripts();
  if (!/getStudyRoomMatrix/.test(js) || !/doStudyRoomBookTimeClicked/.test(js)) return null;
  const parm = (k) => {
    const m = new RegExp(`parm\\.push\\(\\[\\s*'${k}'\\s*,\\s*'([^']*)'\\s*\\]\\)`).exec(js);
    return m ? m[1] : '';
  };
  return {
    spaceTypeId: (/parameter\.SpaceTypeID\s*=\s*"([^"]*)"/.exec(js) || [])[1] || parm('SpaceTypeID'),
    date: (/parameter\.ActionDate\s*=\s*"(\d{8})"/.exec(js) || [])[1] || '',
    strUserid: parm('strUserid'),
    Secretdata: parm('Secretdata'),
    userId: (/UserId:\s*'([^']+)'/.exec(js) || [])[1] || '',
  };
}

function rememberRoomNo() {
  const m = /klp-room=(\d+)/.exec(location.hash);
  try {
    if (m) sessionStorage.setItem('klp:roomNo', m[1]);
    return m ? m[1] : sessionStorage.getItem('klp:roomNo');
  } catch (e) {
    return m ? m[1] : null;
  }
}

/* ------------------------------------------------------------------ */
/* Same-origin Clicker client                                          */
/* ------------------------------------------------------------------ */

function parseHtml(html) {
  const safe = String(html || '').replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, '');
  return new DOMParser().parseFromString(safe, 'text/html');
}

async function cfetch(path, { method = 'GET', data, as = 'json' } = {}) {
  const url = new URL(path, location.origin);
  const init = { method, credentials: 'same-origin', headers: { 'X-Requested-With': 'XMLHttpRequest' } };
  if (method === 'GET' && data) url.search = new URLSearchParams(data).toString();
  if (method === 'POST') {
    init.headers['Content-Type'] = 'application/x-www-form-urlencoded; charset=UTF-8';
    init.body = new URLSearchParams(data || {});
  }
  let res;
  try { res = await fetch(url, init); } catch (e) { throw new ClickerError('예약 시스템에 연결하지 못했어요.', 'network'); }
  if (!res.ok) throw new ClickerError(`예약 시스템이 오류를 돌려줬어요 (${res.status}).`, 'http');
  const text = await res.text();
  if (as === 'text') {
    if (text.length < 600 && /window\.location\s*=/.test(text)) throw new ClickerError('예약 시스템 연결이 끊겼어요.', 'session');
    return text;
  }
  try { return JSON.parse(text); } catch (e) { throw new ClickerError('예약 시스템 연결이 끊겼어요.', 'session'); }
}

const ok0 = (res) => res && String(res.l_communication_status) === '0';

function parseJsCallArgs(code) {
  const args = [];
  const re = /'((?:[^'\\]|\\.)*)'/g;
  let a;
  while ((a = re.exec(code || ''))) args.push(a[1]);
  return args;
}

// Slot boxes as Clicker draws them:
//   free  → clicker-box-for-yes, onclick doStudyRoomBookTimeClicked(roomId, 'HHMM', 'YYYYMMDD')
//   other → clicker-box-for-in-booking, title '김**'
//   mine  → clicker-box-for-in-booking clicker-box-for-my-booking,
//           onclick doStudyRoomBookTimeUserClicked(bookingId, roomName, …)
function parseSlots(html) {
  const doc = parseHtml(String(html || '').replace(/\sonclick\s*=/gi, ' data-onclick='));
  return $$('.clicker-box-for-booking', doc).map((el) => {
    const args = parseJsCallArgs(el.getAttribute('data-onclick'));
    const spans = $$('span', el).map((s) => clean(s.textContent));
    const mine = el.classList.contains('clicker-box-for-my-booking');
    const shown = (spans.find((s) => /^\d{1,2}:\d{2}$/.test(s)) || '').replace(':', '').padStart(4, '0');
    // Only the free box carries the time as its second argument.
    const time = (!mine && /^\d{4}$/.test(args[1] || '') ? args[1] : '') || shown;
    const free = !mine && el.classList.contains('clicker-box-for-yes') && args.length >= 2;
    const booked = el.classList.contains('clicker-box-for-in-booking');
    return {
      time,
      label: time.length === 4 ? time.slice(0, 2) + ':' + time.slice(2) : time,
      state: free ? 'free' : mine ? 'mine' : booked ? 'booked' : 'closed',
      who: booked && !mine ? el.getAttribute('title') || spans[3] || '' : '',
      bookingId: mine && /^\d{6,24}$/.test(args[0] || '') ? args[0] : '',
    };
  }).filter((s) => /^\d{4}$/.test(s.time));
}

/* ------------------------------------------------------------------ */
/* My bookings (Clicker's "예약내역" page, /Clicker/MyClicker)          */
/* ------------------------------------------------------------------ */

const ymdDash = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// One page of the 예약내역 table. Rows look like
//   <td>2026-12-11 02:00-04:00<br>교양분관 그룹스터디룸 2B</td>
//   <td><span class="label label-info">예약중</span></td>
//   <td><a href="/Clicker/UserPublicObjectsAction/Update/<id>/?…">상세정보</a></td>
//   <td><a href="/Clicker/CancelClickerBooking/<id>?type=1&canceltype=2">예약취소</a></td>
function parseMyClicker(html) {
  const doc = parseHtml(html);
  const table = $('table', doc);
  if (!table) return null;
  const rows = $$('tr', table).filter((tr) => tr.querySelector('td')).map((tr) => {
    const td = $$('td', tr);
    const lines = (td[0] ? td[0].innerHTML.split(/<br\s*\/?>/i) : []).map((x) => clean(parseHtml(x).body.textContent));
    const m = /(\d{4}-\d{2}-\d{2})\s+(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})/.exec(lines[0] || '');
    const label = td[1] && $('.label', td[1]);
    const detail = td[2] && $('a[href]', td[2]);
    const cancel = td[3] && $('a[href*="CancelClickerBooking"]', td[3]);
    const id = (/\/(\d{6,24})(?:[/?]|$)/.exec((cancel || detail || { getAttribute: () => '' }).getAttribute('href') || '') || [])[1] || '';
    const tone = label ? ((/label-(\w+)/.exec(label.className) || [])[1] || '') : '';
    return {
      id,
      date: m ? m[1] : '',
      start: m ? m[2].padStart(5, '0') : '',
      end: m ? m[3].padStart(5, '0') : '',
      room: lines.slice(1).filter(Boolean).join(' '),
      status: label ? clean(label.textContent) : clean(td[1] ? td[1].textContent : ''),
      tone,
      cancellable: !!cancel,
    };
  }).filter((r) => r.id && r.date);
  const next = $$('a[href*="MyClicker"]', doc).some((a) => /이후|다음|next/i.test(a.getAttribute('title') || a.textContent));
  return { rows, next };
}

async function fetchMyClicker(query) {
  let res;
  try {
    res = await fetch('/Clicker/MyClicker?' + new URLSearchParams(query), { credentials: 'same-origin' });
  } catch (e) {
    throw new ClickerError('예약 시스템에 연결하지 못했어요.', 'network');
  }
  if (/ClickerErrorMessage/i.test(res.url)) throw new ClickerError('예약 시스템 연결이 끊겼어요.', 'session');
  if (!res.ok) throw new ClickerError(`예약 시스템이 오류를 돌려줬어요 (${res.status}).`, 'http');
  const page = parseMyClicker(await res.text());
  if (!page) throw new ClickerError('예약 시스템 연결이 끊겼어요.', 'session');
  return page;
}

// Bookings from today on (the 예약내역 page lists 5 per page, newest first).
async function myBookings() {
  const from = new Date();
  const to = new Date(from.getFullYear() + 1, from.getMonth(), from.getDate());
  const all = [];
  for (let tp = 1; tp <= 10; tp++) {
    const page = await fetchMyClicker({ startDate: ymdDash(from), endDate: ymdDash(to), tp: String(tp) });
    const fresh = page.rows.filter((r) => !all.some((x) => x.id === r.id));
    all.push(...fresh);
    if (!page.next || !fresh.length) break;
  }
  return all.sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
}

// Same request as the 예약취소 button on the 예약내역 page. Whether it
// worked is read back from the list, not from the reply page.
async function cancelBooking(id) {
  if (!/^\d{6,24}$/.test(String(id || ''))) throw new ClickerError('취소할 예약을 찾지 못했어요.', 'bad');
  const before = await myBookings();
  const item = before.find((b) => b.id === id);
  if (!item) throw new ClickerError('예약 내역에서 이 예약을 찾지 못했어요. 이미 취소됐을 수 있어요.', 'rejected');
  if (!item.cancellable) throw new ClickerError('이 예약은 취소할 수 없어요.', 'rejected');
  let reply = '';
  try {
    const res = await fetch(`/Clicker/CancelClickerBooking/${encodeURIComponent(id)}?type=1&canceltype=2`, { credentials: 'same-origin' });
    reply = await res.text();
  } catch (e) {
    throw new ClickerError('예약 시스템에 연결하지 못했어요.', 'network');
  }
  const after = await myBookings();
  const now = after.find((b) => b.id === id);
  if (now && now.cancellable && now.status === item.status) {
    const said = clean((/alert\(\s*["']([^"']{2,120})["']/.exec(reply) || [])[1] || '');
    if (/취소\s*되었|취소되었|완료/.test(said)) throw new ClickerError('취소 요청은 보냈는데 예약 내역에 아직 남아 있어요. 잠시 뒤 새로고침해서 확인해 주세요.', 'rejected');
    throw new ClickerError(said ? `취소되지 않았어요: ${said}` : '취소되지 않았어요. 잠시 뒤 다시 시도해 주세요.', 'rejected');
  }
  return after;
}

export function makeApi(ctx) {
  return {
    async matrix(date) {
      const data = await cfetch('/Clicker/getStudyRoomMatrix', {
        data: { SpaceCode: '', ActionDate: date, GroupId: '', SpaceTypeID: ctx.spaceTypeId, eng: 'False' },
      });
      return (Array.isArray(data) ? data : []).map((r) => ({
        id: String(r.l_id),
        name: clean(r.l_room_name),
        capacity: num(r.l_person_count),
        min: num(r.l_person_count_min),
        slots: parseSlots(r.l_room_book_status_html || r.l_seat_object_div || ''),
        // Our own photo of the room, else the picture Clicker shows (many are an "이미지 준비중" card, see roomSheet).
        photo: localPhoto(r.l_room_name) || (r.l_image_profile && !/onready/i.test(r.l_image_profile) ? new URL(r.l_image_profile, location.origin).href : ''),
      }));
    },
    // Same checks as doStudyRoomBookTimeClicked(), then the Create form for durations.
    async prepare(room, date, time) {
      const v1 = await cfetch('/Clicker/ValidPermissionStudyRoom', { data: { MotherId: room.id, UserId: ctx.userId, strType: '1', strBookDate: date } });
      if (!ok0(v1)) throw new ClickerError((v1 && v1.l_communication_message) || '이 공간을 예약할 수 없어요.', 'rejected');
      const v2 = await cfetch('/Clicker/ValidPermissionUser', { data: { MotherId: room.id, UserId: ctx.userId, JoinMember: '', ValidCount: '0', Eng: 'False' } });
      if (!ok0(v2)) throw new ClickerError((v2 && v2.l_communication_message) || '예약 권한이 없어요.', 'rejected');
      const html = await cfetch(`/Clicker/UserPublicObjectsAction/Create/${encodeURIComponent(room.id)}/`, {
        method: 'POST',
        as: 'text',
        data: { actiondate: date, GroupId: '', SpaceTypeID: ctx.spaceTypeId, strtype: '', actiontime: time, strUserid: ctx.strUserid, Secretdata: ctx.Secretdata, Eng: 'false' },
      });
      const doc = parseHtml(html);
      const opts = (id) => Array.from((doc.getElementById(id) || { options: [] }).options).map((o) => o.value);
      const hours = opts('l_duration_booking');
      if (!hours.length) throw new ClickerError('예약 화면을 불러오지 못했어요. 아래 원래 시간표에서 시도해 주세요.', 'parse');
      const m = /var\s+UserCheckCount\s*=\s*"(\d+)"/.exec(html);
      return {
        hours,
        halves: opts('l_duration_sub_booking').length ? opts('l_duration_sub_booking') : ['00'],
        hasSubject: !!doc.getElementById('l_subject_booking'),
        hasMembers: !!doc.getElementById('withuser') || /IsClickerUserFoundWithName/.test(html),
        validCount: m ? m[1] : '0',
      };
    },
    // Same lookup as Clicker's 참석자 "검색" popup (clicker_search.html):
    // a name or a student number, whole or partial. Only what the popup shows
    // is passed on; `key` is the account id the popup hands to setChildValue().
    async searchUsers(q) {
      const query = clean(q);
      if (query.length < 2) throw new ClickerError('학번이나 이름을 2글자 이상 입력해 주세요.', 'bad');
      const data = await cfetch('/clicker/KaistUserInfo', { data: { UserName: query } });
      const list = Array.isArray(data) ? data : [];
      return {
        total: list.length,
        users: list.slice(0, 30).map((u) => ({
          name: clean(u.libtechAccountName),
          dept: clean(u.libtechAccountDepartName),
          shown: clean(u.libtechAccountUseridQr),
          key: String(u.libtechAccountUserid || ''),
        })).filter((u) => u.name && u.key),
      };
    },
    // Mirrors setChildValue(). `studentId` is a typed student number or the
    // account id from searchUsers().
    async checkAttendee(room, date, studentId, name, members) {
      const res = await cfetch('/Clicker/IsClickerUserFoundWithName', {
        method: 'POST',
        data: { UserId: studentId, UserName: encodeURI(name), TransactionType: '1', BookingDate: date, strMotherId: room.id, with: members },
      });
      if (!ok0(res)) throw new ClickerError((res && res.l_communication_message) || '참석자를 찾지 못했어요.', 'rejected');
      return { token: `${res.g_clicker_l_user_id}^${name};`, masked: String(res.g_clicker_l_user_id || '') };
    },
    // Mirrors doBookingStudyRoom().
    async book(b) {
      const v = await cfetch('/Clicker/ValidPermissionUser', { data: { MotherId: b.room.id, UserId: ctx.userId, JoinMember: b.members, ValidCount: b.validCount, Eng: 'False' } });
      if (!ok0(v)) throw new ClickerError((v && v.l_communication_message) || '예약 조건을 만족하지 않아요.', 'rejected');
      const res = await cfetch('/Clicker/BookingPublicObjects', {
        method: 'POST',
        data: {
          ClickerType: '1', strRoomId: b.room.id, strUserId: ctx.userId, strUserPass: '', strDeviceName: 'desktop',
          strDate: b.date, strTime: b.time, strDuration: b.hours, strPhone: '', strNote: '', strPersonCount: String(b.personCount),
          strSubject: b.subject || '', strMembersJoin: b.members, strStaff: '', strRequestAircon: '0', strRequestStaff: '0',
          strRequestProjector: '0', strRequestPager: '0', strCountMic: '0', strCountWireLessMic: '0', strEventType: '',
          strHostingEvent: '', strDurationHalf: b.half || '00',
        },
      });
      if (!ok0(res)) throw new ClickerError((res && res.l_communication_message) || '예약하지 못했어요.', 'rejected');
      return { bookingId: res.g_clicker_l_booking_id || null };
    },
    // These two don't need the timetable page; they work from any Clicker page
    // of this session (also the 유의사항 page, before agreeing).
    myBookings,
    cancel: cancelBooking,
  };
}

// API methods the bridge may run before the user agreed to the terms.
const NO_CTX = new Set(['myBookings', 'cancel']);

/* ------------------------------------------------------------------ */
/* Small UI helpers                                                    */
/* ------------------------------------------------------------------ */

const pad2 = (n) => String(n).padStart(2, '0');
const isoOf = (ymd) => `${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6, 8)}`;
const ymdOf = (iso) => iso.replace(/-/g, '');
function shiftIso(iso, days) {
  const [y, m, d] = iso.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return `${t.getUTCFullYear()}-${pad2(t.getUTCMonth() + 1)}-${pad2(t.getUTCDate())}`;
}
const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];
function isoLabel(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return `${m}월 ${d}일 (${WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]})`;
}
function addMinutes(hhmm, mins) {
  const t = Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(2)) + mins;
  const hh = t >= 1440 && t % 1440 === 0 ? 24 : Math.floor(t / 60) % 24;
  return `${pad2(hh)}:${pad2(t % 60)}`;
}
function commonPrefix(names) {
  if (names.length < 2) return '';
  let p = names[0];
  for (const n of names) while (p && !n.startsWith(p)) p = p.slice(0, -1);
  const cut = p.lastIndexOf(' ');
  return cut > 0 ? p.slice(0, cut + 1) : '';
}

function infoDialog(root, title, body) {
  return new Promise((resolve) => {
    const dlg = h('dialog', { class: 'dlg' },
      h('form', { method: 'dialog', class: 'dlg-in' },
        h('p', { class: 'dlg-title' }, title),
        body ? h('p', { class: 'dlg-body' }, body) : null,
        h('div', { class: 'dlg-actions' }, h('button', { class: 'btn btn-primary', value: 'ok', autofocus: true }, '확인'))));
    dlg.addEventListener('close', () => { resolve(); dlg.remove(); });
    root.append(dlg);
    dlg.showModal();
  });
}

function toast(root, message, kind = 'ok') {
  const t = h('div', { class: 'toast toast-' + kind, role: kind === 'error' ? 'alert' : 'status' }, icon(kind === 'error' ? 'alert' : 'check', 16), message);
  root.append(t);
  requestAnimationFrame(() => t.classList.add('show'));
  setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 300); }, kind === 'error' ? 5000 : 3000);
}

/* ------------------------------------------------------------------ */
/* Booking sheet                                                       */
/* ------------------------------------------------------------------ */

async function bookingSheet(env, room, iso, slot, shortName) {
  const { api, root } = env;
  const date = ymdOf(iso);
  let prep;
  try {
    prep = await api.prepare(room, date, slot.time);
  } catch (e) {
    if (e.kind === 'session') env.onSession();
    else toast(root, e.message, 'error');
    return false;
  }
  const i0 = room.slots.findIndex((s) => s.time === slot.time);
  let freeMin = 0;
  for (let i = i0; i >= 0 && i < room.slots.length && room.slots[i].state === 'free'; i++) freeMin += 30;
  const durations = [];
  for (const hh of prep.hours) for (const mm of prep.halves) {
    const mins = Number(hh) * 60 + Number(mm);
    if (mins > 0) durations.push({ hh, mm, mins });
  }
  durations.sort((a, b) => a.mins - b.mins);
  const fits = durations.filter((d) => d.mins <= freeMin);
  const pick = fits.length ? fits[fits.length - 1] : durations[0];

  return new Promise((resolve) => {
    const attendees = [];
    const errorEl = h('p', { class: 'dlg-error', role: 'alert', hidden: true });
    const showError = (msg) => { errorEl.textContent = msg; errorEl.hidden = !msg; };
    const durSel = h('select', { class: 'select dlg-select', 'aria-label': '이용 시간' },
      durations.map((d) => h('option', { value: `${d.hh}|${d.mm}`, selected: d === pick, disabled: d.mins > freeMin },
        `${d.mins >= 60 ? Math.floor(d.mins / 60) + '시간' : ''}${d.mins % 60 ? ' ' + (d.mins % 60) + '분' : ''} (${slot.label}–${addMinutes(slot.time, d.mins)})${d.mins > freeMin ? ' · 뒤에 예약 있음' : ''}`)));
    const subject = prep.hasSubject ? h('input', { class: 'input dlg-input', type: 'text', maxlength: '50', placeholder: '예: 알고리즘 스터디', 'aria-label': '모임명' }) : null;
    const chips = h('div', { class: 'att-list' });
    const countEl = h('p', { class: 'faint small' });
    const q = h('input', { class: 'input', type: 'search', placeholder: '학번 또는 이름', 'aria-label': '참석자 검색 (학번 또는 이름)', autocomplete: 'off' });
    const searchBtn = h('button', { class: 'btn btn-soft', type: 'button' }, '검색');
    const results = h('div', { class: 'att-results', role: 'list' });
    const sid = h('input', { class: 'input', type: 'text', inputmode: 'numeric', placeholder: '학번', 'aria-label': '참석자 학번' });
    const nm = h('input', { class: 'input', type: 'text', placeholder: '이름', 'aria-label': '참석자 이름' });
    const addBtn = h('button', { class: 'btn btn-soft', type: 'button' }, '추가');
    const manual = h('details', { class: 'att-manual' },
      h('summary', { class: 'faint small' }, '검색이 안 되면 학번·이름으로 직접 추가'),
      h('div', { class: 'att-add' }, sid, nm, addBtn));
    const submit = h('button', { class: 'btn btn-primary', type: 'button' }, '예약하기');
    const need = Math.max(1, room.min || 1);
    const sync = () => {
      const people = 1 + attendees.length;
      countEl.textContent = `참석 ${people}명 (본인 포함)${room.capacity ? ` · 정원 ${room.capacity}명` : ''}${need > 1 ? ` · 최소 ${need}명` : ''}`;
      submit.disabled = people < need || !durSel.value || durSel.selectedOptions[0].disabled;
      chips.replaceChildren(...attendees.map((a, i) => h('span', { class: 'att' }, a.name, h('span', { class: 'faint' }, a.masked || a.studentId),
        h('button', { class: 'att-x', type: 'button', 'aria-label': `${a.name} 빼기`, onclick: () => { attendees.splice(i, 1); sync(); } }, icon('x', 12)))));
    };
    durSel.addEventListener('change', sync);
    // Adds one attendee after Clicker confirms them (same check as its own form).
    const addChecked = async (studentId, name, shown) => {
      const r = await api.checkAttendee(room, date, studentId, name, attendees.map((a) => a.token).join(''));
      if (attendees.some((a) => a.token === r.token)) throw new ClickerError('이미 추가한 참석자예요.', 'bad');
      attendees.push({ studentId: shown || studentId, name, token: r.token, masked: shown || r.masked });
      sync();
    };
    let searching = 0;
    const search = async () => {
      const text = clean(q.value);
      if (text.length < 2) { showError('학번이나 이름을 2글자 이상 입력해 주세요.'); return; }
      showError('');
      const my = ++searching;
      searchBtn.disabled = true;
      results.replaceChildren(h('p', { class: 'faint small' }, h('span', { class: 'spinner' }), '찾는 중…'));
      try {
        const { total, users } = await api.searchUsers(text);
        if (my !== searching) return;
        if (!users.length) {
          results.replaceChildren(h('p', { class: 'faint small' }, '검색된 사람이 없어요. 참석자 본인이 도서관 홈페이지에서 개인정보 이용 동의를 해야 검색될 수 있어요.'));
        } else {
          const shown = users.slice(0, 8);
          const added = (u) => attendees.some((a) => a.name === u.name && a.masked === u.shown);
          results.replaceChildren(
            ...shown.map((u) => {
              const pick = h('button', { class: 'att-hit', type: 'button', role: 'listitem', disabled: added(u), 'aria-label': `${u.name} ${u.dept} 참석자로 추가` },
                h('span', { class: 'att-hit-name' }, u.name),
                h('span', { class: 'faint' }, [u.dept, u.shown].filter(Boolean).join(' · ')),
                h('span', { class: 'att-hit-add' }, added(u) ? '추가됨' : [icon('plus', 14), '추가']));
              pick.addEventListener('click', async () => {
                pick.disabled = true;
                showError('');
                try {
                  await addChecked(u.key, u.name, u.shown);
                  q.value = '';
                  results.replaceChildren();
                  q.focus();
                } catch (e) {
                  pick.disabled = false;
                  showError(e.kind === 'session' ? '예약 시스템 연결이 끊겼어요. 창을 닫고 "다시 연결"을 눌러 주세요.' : e.message);
                }
              });
              return pick;
            }),
            ...(total > shown.length ? [h('p', { class: 'faint small' }, `${total}명 중 ${shown.length}명만 보여요. 학번을 더 입력해 보세요.`)] : []));
        }
      } catch (e) {
        if (my !== searching) return;
        results.replaceChildren();
        showError(e.kind === 'session' ? '예약 시스템 연결이 끊겼어요. 창을 닫고 "다시 연결"을 눌러 주세요.' : e.message);
      }
      searchBtn.disabled = false;
    };
    searchBtn.addEventListener('click', search);
    q.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); search(); } });
    // A whole student number needs no 검색 press.
    q.addEventListener('input', () => { if (/^\d{8}$/.test(clean(q.value))) search(); });
    const add = async () => {
      const id = clean(sid.value);
      const name = clean(nm.value);
      if (!id || !name) { showError('참석자의 학번과 이름을 모두 입력해 주세요.'); return; }
      if (attendees.some((a) => a.studentId === id)) { showError('이미 추가한 참석자예요.'); return; }
      showError('');
      addBtn.disabled = true;
      try {
        await addChecked(id, name);
        sid.value = '';
        nm.value = '';
        sid.focus();
      } catch (e) {
        showError(e.kind === 'session' ? '예약 시스템 연결이 끊겼어요. 창을 닫고 "다시 연결"을 눌러 주세요.' : e.message);
      }
      addBtn.disabled = false;
    };
    addBtn.addEventListener('click', add);
    [sid, nm].forEach((el) => el.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } }));

    const dlg = h('dialog', { class: 'dlg dlg-wide' },
      h('form', { method: 'dialog', class: 'dlg-in', onsubmit: (e) => e.preventDefault() },
        h('p', { class: 'dlg-title' }, '협업공간 예약'),
        h('p', { class: 'dlg-book' }, icon('calendar', 15), `${shortName || room.name} · ${isoLabel(iso)} ${slot.label}부터`),
        h('div', { class: 'dlg-sec' }, h('p', { class: 'dlg-sub' }, '이용 시간'), durSel),
        subject ? h('div', { class: 'dlg-sec' }, h('p', { class: 'dlg-sub' }, '모임명'), subject) : null,
        prep.hasMembers ? h('div', { class: 'dlg-sec' },
          h('p', { class: 'dlg-sub' }, '참석자'),
          h('p', { class: 'dlg-body' }, '학번(일부만 써도 돼요)이나 이름으로 찾아서 고르세요. 참석자로 등록된 사람만 학생증으로 문을 열 수 있고, 예약자 본인은 넣지 않아도 돼요.'),
          h('div', { class: 'att-add att-search' }, q, searchBtn),
          results,
          chips, countEl, manual) : null,
        errorEl,
        h('div', { class: 'dlg-actions' },
          h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => dlg.close('cancel') }, '취소'),
          submit)));

    submit.addEventListener('click', async () => {
      const [hh, mm] = durSel.value.split('|');
      showError('');
      submit.disabled = true;
      submit.replaceChildren(h('span', { class: 'spinner' }), '예약 중…');
      try {
        await api.book({
          room, date, time: slot.time, hours: hh, half: mm, subject: subject ? clean(subject.value) : '',
          members: attendees.map((a) => a.token).join(''), personCount: 1 + attendees.length, validCount: prep.validCount,
        });
        dlg.close('done');
        await infoDialog(root, '예약했어요', `${room.name} · ${isoLabel(iso)} ${slot.label}–${addMinutes(slot.time, Number(hh) * 60 + Number(mm))}. 예약 시작 40분 안에 입실하지 않으면 자동 취소돼요.`);
      } catch (e) {
        showError(e.kind === 'session' ? '예약 시스템 연결이 끊겼어요. 창을 닫고 "다시 연결"을 눌러 주세요.' : e.message);
        submit.replaceChildren('예약하기');
        sync();
      }
    });
    dlg.addEventListener('close', () => { resolve(dlg.returnValue === 'done'); dlg.remove(); });
    root.append(dlg);
    sync();
    dlg.showModal();
  });
}

// The user's own booking: what it covers, and 예약 취소 behind a second confirm.
function mineSheet(env, room, iso, slot, shortName) {
  const { api, root } = env;
  const same = (s) => s.state === 'mine' && (slot.bookingId ? s.bookingId === slot.bookingId : true);
  let i0 = room.slots.findIndex((s) => s.time === slot.time);
  let i1 = i0;
  while (i0 > 0 && same(room.slots[i0 - 1]) && room.slots[i0 - 1].time < room.slots[i0].time) i0--;
  while (i1 < room.slots.length - 1 && same(room.slots[i1 + 1]) && room.slots[i1 + 1].time > room.slots[i1].time) i1++;
  const from = room.slots[i0];
  const span = `${from.label}–${addMinutes(room.slots[i1].time, 30)}`;
  return new Promise((resolve) => {
    const errorEl = h('p', { class: 'dlg-error', role: 'alert', hidden: true });
    const actions = h('div', { class: 'dlg-actions' });
    const note = h('p', { class: 'dlg-body' }, '예약 시작 40분 안에 입실하지 않으면 자동 취소돼요.');
    const dlg = h('dialog', { class: 'dlg' },
      h('form', { method: 'dialog', class: 'dlg-in', onsubmit: (e) => e.preventDefault() },
        h('p', { class: 'dlg-title' }, '내 예약'),
        h('p', { class: 'dlg-book' }, icon('calendar', 15), `${shortName || room.name} · ${isoLabel(iso)} ${span}`),
        note, errorEl, actions));
    const close = h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => dlg.close('close') }, '닫기');
    const ask = () => {
      errorEl.hidden = true;
      if (!slot.bookingId) {
        actions.replaceChildren(close);
        return;
      }
      const cancel = h('button', { class: 'btn btn-danger', type: 'button' }, '예약 취소');
      cancel.addEventListener('click', confirmStep);
      actions.replaceChildren(close, cancel);
    };
    function confirmStep() {
      note.textContent = '정말 이 예약을 취소할까요? 취소하면 되돌릴 수 없어요.';
      const back = h('button', { class: 'btn btn-ghost', type: 'button' }, '아니요');
      back.addEventListener('click', () => { note.textContent = '예약 시작 40분 안에 입실하지 않으면 자동 취소돼요.'; ask(); });
      const yes = h('button', { class: 'btn btn-danger', type: 'button', autofocus: true }, '네, 취소할게요');
      yes.addEventListener('click', async () => {
        yes.disabled = true;
        back.disabled = true;
        yes.replaceChildren(h('span', { class: 'spinner' }), '취소 중…');
        try {
          await api.cancel(slot.bookingId);
          dlg.close('done');
        } catch (e) {
          if (e.kind === 'session') { dlg.close('close'); env.onSession(); return; }
          errorEl.textContent = e.message;
          errorEl.hidden = false;
          yes.disabled = false;
          back.disabled = false;
          yes.replaceChildren('네, 취소할게요');
        }
      });
      actions.replaceChildren(back, yes);
      yes.focus();
    }
    ask();
    dlg.addEventListener('close', () => {
      const done = dlg.returnValue === 'done';
      dlg.remove();
      if (done) toast(root, '예약을 취소했어요.');
      resolve(done);
    });
    root.append(dlg);
    dlg.showModal();
  });
}

// Where a room is: the library's public 층별 안내도 for its building and floor.
const LIB = 'https://library.kaist.ac.kr';
const FLOOR_MAPS = [
  { key: '학술문화관(도서관)', floors: { 1: 'library_map01.jpg', 2: 'library_map02.jpg', 3: 'library_map03.jpg', 4: 'library_map04.jpg' }, fallback: 2, guide: '/libGuidance/libUse/fcltyGuidance.do' },
  { key: '학술문화관(문화관)', floors: { 1: 'cultural_01.jpg', 2: 'cultural_02.jpg', 3: 'cultural_03.jpg', 4: 'cultural_04.jpg', 5: 'cultural_05.jpg' }, fallback: 4, guide: '/libGuidance/libUse/fcltyGuidance/fcltyGuidance2.do' },
  // 1층: 그룹스터디룸 1~8, A~D · 2층: 2A~2D
  { key: '교양분관', floors: { 1: 'library_map05.jpg', 2: 'library_map06.jpg' }, fallback: 1, guide: '/libGuidance/libUse/fcltyGuidance/fcltyGuidance3.do' },
];
export function roomPlace(room, short) {
  const b = FLOOR_MAPS.find((m) => room.name.includes(m.key));
  if (!b) return null;
  // "2A", "4G[개방형]" → that floor; names without a floor digit use the building's usual floor.
  const m = /^(\d)[A-Za-z]/.exec(short || '') || /\s(\d)[A-Za-z]/.exec(room.name);
  const floor = m && b.floors[m[1]] ? Number(m[1]) : b.fallback;
  return { building: b.key, floor, map: `${LIB}/common/images/kor/${b.floors[floor]}`, guide: LIB + b.guide };
}

// Floors each space's rooms are on (from the library's 층별 안내도).
const SPACE_FLOORS = { '학술문화관(도서관)': [2, 3, 4], '학술문화관(문화관)': [4], '교양분관': [1, 2] };
// All floor maps for one space — for the space cards and the timetable header.
export function spaceMaps(building, name) {
  const text = `${building || ''} ${name || ''}`;
  const b = FLOOR_MAPS.find((m) => text.includes(m.key));
  if (!b) return [];
  return (SPACE_FLOORS[b.key] || [b.fallback]).filter((f) => b.floors[f])
    .map((f) => ({ src: `${LIB}/common/images/kor/${b.floors[f]}`, caption: `${b.key} ${f}층 안내도`, floor: f, guide: LIB + b.guide }));
}
// "2~4층", "1·2층", "4층"
export function floorsLabel(maps) {
  const f = maps.map((m) => m.floor).filter(Boolean);
  if (!f.length) return '';
  return f.length > 2 ? `${f[0]}~${f[f.length - 1]}층` : `${f.join('·')}층`;
}

// Photos taken for this project at each room's door (people removed), in app/img/rooms.
// ASSET_BASE is where this file lives; the userscript build has no image files
// of its own, so it gets '' (no local photos) or a base URL (see build.mjs).
const ASSET_BASE = import.meta.url;
const ROOM_PHOTOS = [
  { prefix: '학술문화관(도서관)그룹스터디룸', file: 'lib', rooms: ['2A', '2B', '3A', '3B', '3C', '3D', '4A', '4B', '4C', '4D'] },
  { prefix: '학술문화관(문화관)콜라보레이션룸', file: 'collab', rooms: ['4B', '4C', '4F', '4I'] },
  { prefix: '교양분관그룹스터디룸', file: 'gyo', rooms: ['1', '2A'] },
];
// "학술문화관(도서관) 그룹스터디룸 2A" → that photo's URL, or ''.
export function localPhoto(roomName) {
  const text = String(roomName || '').replace(/\s+/g, '');
  for (const set of ROOM_PHOTOS) {
    if (!text.startsWith(set.prefix)) continue;
    const room = text.slice(set.prefix.length).replace(/\[.*$/, '').toUpperCase();
    if (set.rooms.includes(room)) return ASSET_BASE ? new URL(`../img/rooms/${set.file}-${room}.jpg`, ASSET_BASE).href : '';
  }
  return '';
}

// Whether a Clicker room picture is a real photo (not its 350×350 "이미지 준비중" card).
const photoChecks = new Map();
export function checkPhoto(url) {
  if (!url) return Promise.resolve(false);
  if (!photoChecks.has(url)) {
    photoChecks.set(url, new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve(!(img.naturalWidth === 350 && img.naturalHeight === 350));
      img.onerror = () => resolve(false);
      img.src = url;
    }));
  }
  return photoChecks.get(url);
}

function bigImage(src, alt) {
  const img = h('img', { class: 'room-map', src, alt });
  img.addEventListener('error', () => img.replaceWith(h('p', { class: 'faint small' }, '이미지를 불러오지 못했어요.')));
  return img;
}

// Large view of a few images (photos and floor maps), one under another.
export function imageGallery(root, title, items) {
  const guide = (items.find((it) => it.guide) || {}).guide;
  const dlg = h('dialog', { class: 'dlg dlg-wide dlg-room' },
    h('form', { method: 'dialog', class: 'dlg-in' },
      h('p', { class: 'dlg-title' }, title),
      items.map((it) => [it.caption ? h('p', { class: 'dlg-sub' }, it.caption) : null, bigImage(it.src, it.caption || title)]),
      guide ? h('p', { class: 'faint small' }, '그림에서 방 이름(그룹스터디룸, 콜라보레이션룸 등)이 적힌 곳을 찾아보세요. ',
        h('a', { class: 'linklike', href: guide, target: '_blank', rel: 'noopener' }, '도서관 층별 안내 열기')) : null,
      h('div', { class: 'dlg-actions' }, h('button', { class: 'btn btn-primary', value: 'ok', autofocus: true }, '닫기'))));
  dlg.addEventListener('close', () => dlg.remove());
  root.append(dlg);
  dlg.showModal();
}

// A floating preview of a room photo while the pointer is on the room name.
function hoverPreview(root, target, src, alt) {
  let tip = null;
  const hide = () => { if (tip) { tip.remove(); tip = null; } };
  // Beside the name, kept inside the window (the photo's height is known once it loads).
  const place = () => {
    if (!tip) return;
    const r = target.getBoundingClientRect();
    const th = tip.offsetHeight || 300, tw = tip.offsetWidth || 272;
    const left = r.right + 12 + tw <= window.innerWidth - 8 ? r.right + 12 : Math.max(8, r.left - tw - 12);
    tip.style.left = `${Math.round(left)}px`;
    tip.style.top = `${Math.round(Math.max(8, Math.min(r.top - 10, window.innerHeight - th - 8)))}px`;
  };
  const show = () => {
    hide();
    const img = h('img', { src, alt });
    tip = h('div', { class: 'room-hover', role: 'tooltip' }, img, h('span', null, alt));
    root.append(tip);
    img.addEventListener('load', place);
    place();
  };
  target.addEventListener('mouseenter', show);
  target.addEventListener('mouseleave', hide);
  target.addEventListener('focusin', show);
  target.addEventListener('focusout', hide);
}

// 위치·사진: the room's photo (ours, or a real one from Clicker) and its floor map.
function roomSheet(root, room, short) {
  const place = roomPlace(room, short);
  const photo = room.photo ? h('img', { class: 'room-photo', src: room.photo, alt: `${short || room.name} 사진`, hidden: '' }) : null;
  if (photo) {
    // Most rooms only have Clicker's 350×350 "이미지 준비중" card — skip that.
    photo.addEventListener('load', () => { photo.hidden = photo.naturalWidth === 350 && photo.naturalHeight === 350; });
    photo.addEventListener('error', () => photo.remove());
  }
  const map = place ? h('img', { class: 'room-map', src: place.map, alt: `${place.building} ${place.floor}층 안내도` }) : null;
  if (map) map.addEventListener('error', () => map.replaceWith(h('p', { class: 'faint small' }, '안내도를 불러오지 못했어요. 아래 링크에서 볼 수 있어요.')));
  const facts = [room.capacity ? `정원 ${room.capacity}명` : null, room.min ? `최소 ${room.min}명` : null].filter(Boolean).join(' · ');
  const dlg = h('dialog', { class: 'dlg dlg-wide dlg-room' },
    h('form', { method: 'dialog', class: 'dlg-in' },
      h('p', { class: 'dlg-title' }, short || room.name),
      h('p', { class: 'dlg-book' }, icon('pin', 15), [room.name, facts].filter(Boolean).join(' · ')),
      photo,
      place ? h('p', { class: 'dlg-sub' }, `${place.building} ${place.floor}층 안내도`) : null,
      map,
      place ? h('p', { class: 'faint small' }, '그림에서 방 이름(그룹스터디룸, 콜라보레이션룸 등)이 적힌 곳을 찾아보세요. ',
        h('a', { class: 'linklike', href: place.guide, target: '_blank', rel: 'noopener' }, '도서관 층별 안내 열기')) : null,
      h('div', { class: 'dlg-actions' }, h('button', { class: 'btn btn-primary', value: 'ok', autofocus: true }, '닫기'))));
  dlg.addEventListener('close', () => dlg.remove());
  root.append(dlg);
  dlg.showModal();
}

/* ------------------------------------------------------------------ */
/* Timetable (shared by the Clicker overlay and the app)               */
/* ------------------------------------------------------------------ */

// Renders the date bar + room × time grid into `container`.
// env: { api, firstIso, startIso, dialogRoot, onSessionLost }
export function mountTimetable(container, env) {
  let iso = env.startIso || env.firstIso;
  const sheetEnv = { api: env.api, root: env.dialogRoot || container, onSession: () => env.onSessionLost() };

  // Room name → 위치 (floor map). Rooms with a real Clicker photo also get a
  // "사진 보기" button and a photo preview while the pointer is on the name.
  function roomHead(r, short) {
    const open = () => roomSheet(sheetEnv.root, r, short);
    const name = h('button', { class: 'tt-room-name', type: 'button', title: `${short} 위치 보기`, onclick: open }, short, icon('pin', 12));
    const photoBtn = h('button', { class: 'tt-room-photo', type: 'button', hidden: '', onclick: open }, icon('image', 12), '사진 보기');
    const wrap = h('span', { class: 'tt-room-line' }, name, photoBtn);
    if (r.photo) {
      checkPhoto(r.photo).then((real) => {
        if (!real) return;
        photoBtn.hidden = false;
        name.title = `${short} 사진·위치 보기`;
        hoverPreview(sheetEnv.root, wrap, r.photo, `${short} 사진`);
      });
    }
    return wrap;
  }

  async function render(nextIso) {
    if (nextIso) iso = nextIso;
    container.replaceChildren(h('p', { class: 'loading' }, h('span', { class: 'spinner' }), '시간표를 불러오는 중…'));
    let rooms;
    try {
      rooms = await env.api.matrix(ymdOf(iso));
    } catch (e) {
      if (e.kind === 'session') { env.onSessionLost(); return; }
      container.replaceChildren(h('div', { class: 'state error' }, icon('alert', 28), h('p', { class: 'state-title' }, e.message),
        h('div', { class: 'state-actions' }, h('button', { class: 'btn btn-soft', type: 'button', onclick: () => render() }, icon('refresh', 14), '다시 시도'))));
      return;
    }
    const times = Array.from(new Set(rooms.flatMap((r) => r.slots.map((s) => s.time)))).sort();
    const prefix = commonPrefix(rooms.map((r) => r.name));
    if (env.onRooms) env.onRooms(rooms, prefix);
    const freeCount = rooms.reduce((n, r) => n + r.slots.filter((s) => s.state === 'free').length, 0);
    const dateInput = h('input', { class: 'input date', type: 'date', value: iso, min: env.firstIso, 'aria-label': '날짜' });
    dateInput.addEventListener('change', () => { if (dateInput.value) render(dateInput.value); });

    const table = h('table', { class: 'tt-table' },
      h('thead', null, h('tr', null,
        h('th', { class: 'tt-room', scope: 'col' }, '공간'),
        times.map((t) => h('th', { scope: 'col', class: t.endsWith('00') ? 'tt-hour' : 'tt-half' }, t.endsWith('00') ? t.slice(0, 2) : '')))),
      h('tbody', null, rooms.map((r) => {
        const short = prefix ? r.name.slice(prefix.length) : r.name;
        const byTime = new Map(r.slots.map((s) => [s.time, s]));
        return h('tr', null,
          h('th', { class: 'tt-room', scope: 'row' },
            roomHead(r, short),
            h('span', { class: 'tt-room-meta' }, [r.capacity ? `정원 ${r.capacity}` : null, r.min ? `최소 ${r.min}` : null].filter(Boolean).join(' · '))),
          times.map((t) => {
            const s = byTime.get(t);
            if (!s) return h('td', null, h('span', { class: 'cell none' }));
            if (s.state === 'free') {
              return h('td', null, h('button', {
                class: 'cell free', type: 'button', title: `${short} ${s.label} 예약`, 'aria-label': `${short} ${s.label} 예약하기`,
                onclick: async () => { if (await bookingSheet(sheetEnv, r, iso, s, short)) render(); },
              }));
            }
            if (s.state === 'mine') {
              return h('td', null, h('button', {
                class: 'cell mine', type: 'button', title: `${short} ${s.label} 내 예약`, 'aria-label': `${short} ${s.label} 내 예약 보기`,
                onclick: async () => { if (await mineSheet(sheetEnv, r, iso, s, short)) render(); },
              }));
            }
            return h('td', null, h('span', { class: 'cell ' + s.state, title: s.state === 'booked' ? `${s.label} 예약됨${s.who ? ' (' + s.who + ')' : ''}` : `${s.label} 예약 불가` }));
          }));
      })));

    container.replaceChildren(
      h('div', { class: 'tt-bar' },
        h('div', { class: 'tt-date' },
          h('button', { class: 'pg pg-arrow', type: 'button', 'aria-label': '전날', disabled: iso <= env.firstIso, onclick: () => render(shiftIso(iso, -1)) }, icon('left')),
          dateInput,
          h('button', { class: 'pg pg-arrow', type: 'button', 'aria-label': '다음날', onclick: () => render(shiftIso(iso, 1)) }, icon('right'))),
        h('div', { class: 'tt-legend' },
          h('span', null, h('i', { class: 'cell free' }), '예약 가능'),
          h('span', null, h('i', { class: 'cell mine' }), '내 예약'),
          h('span', null, h('i', { class: 'cell booked' }), '예약됨'),
          h('span', null, h('i', { class: 'cell closed' }), '예약 불가'),
          h('span', { class: 'faint' }, `${isoLabel(iso)} · 빈 칸 ${fmt(freeCount)}개 · 칸을 누르면 그 시간부터 예약해요`))),
      rooms.length ? h('div', { class: 'tt-scroll' }, table) : h('div', { class: 'empty soft' }, h('p', null, '이 날은 예약할 수 있는 공간이 없어요.')));
  }

  render();
  return { render };
}

export const isoFromYmd = (ymd) => (/^\d{8}$/.test(ymd || '') ? isoOf(ymd) : null);

/* ------------------------------------------------------------------ */
/* Clicker page: overlay mode (user opened Clicker in a normal tab)    */
/* ------------------------------------------------------------------ */


function nativeParts() {
  const parts = [];
  const section = $('#section_for_booking');
  if (section) parts.push(section);
  const date = $('#textShowDate');
  if (date) {
    let box = date.parentElement;
    for (let i = 0; i < 3 && box && !(box.querySelector('#buttonDateDecrement') && box.querySelector('#buttonDateIncrement')); i++) box = box.parentElement;
    if (box && box !== document.body && !box.contains(section)) parts.push(box);
  }
  return parts;
}

function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

async function mountOverlay(ctx, roomNo) {
  const anchor = $('#section_for_booking') || $('.space-matrix');
  if (!anchor || document.getElementById('klp-clicker')) return;
  const host = document.createElement('div');
  host.id = 'klp-clicker';
  host.style.cssText = 'display:block;margin:12px 0 20px;';
  const natives = nativeParts();
  (natives[natives.length - 1] || anchor).before(host);
  const shadow = host.attachShadow({ mode: 'open' });
  shadow.append(h('style', null, await channel.css()));
  const root = h('div', { class: 'klp clicker-embed' });
  shadow.append(root);

  let showNative = false;
  const applyNative = () => natives.forEach((el) => { el.style.display = showNative ? '' : 'none'; });
  applyNative();
  const nativeToggle = h('button', { class: 'btn btn-ghost', type: 'button' }, '원래 시간표 보기');
  nativeToggle.addEventListener('click', () => {
    showNative = !showNative;
    applyNative();
    nativeToggle.textContent = showNative ? '원래 시간표 숨기기' : '원래 시간표 보기';
  });

  const body = h('div', { class: 'tt-body' });
  root.append(h('section', { class: 'tt-embed' },
    h('div', { class: 'tt-embed-head' },
      h('div', null,
        h('p', { class: 'tt-embed-title' }, logoMark('small'), 'Library Plus 시간표'),
        h('p', { class: 'faint small' }, '빈 칸을 누르면 그 시간부터 예약해요. 예약은 이 예약 시스템에 그대로 들어가요.')),
      nativeToggle),
    body));

  const firstIso = isoFromYmd(ctx.date) || todayIso();
  const reconnect = () => {
    if (roomNo) location.href = 'https://library.kaist.ac.kr/main.do#klp-space=' + roomNo;
    else location.reload();
  };
  mountTimetable(body, {
    api: makeApi(ctx),
    firstIso,
    dialogRoot: root,
    onSessionLost: () => body.replaceChildren(h('div', { class: 'state error' },
      icon('alert', 28),
      h('p', { class: 'state-title' }, '예약 시스템 연결이 끊겼어요.'),
      h('p', { class: 'faint' }, '도서관에서 새로 연결하면 이어서 예약할 수 있어요. (이용약관 동의를 한 번 더 거쳐요)'),
      h('div', { class: 'state-actions' }, h('button', { class: 'btn btn-primary', type: 'button', onclick: reconnect }, icon('refresh', 14), '다시 연결')))),
  });
}

/* ------------------------------------------------------------------ */
/* Clicker page: bridge mode (the app opened this tab in background)   */
/* ------------------------------------------------------------------ */
// The app (chrome-extension page) shows all the UI. This tab only runs the
// same-origin Clicker requests the app asks for, so the requests come from
// Clicker's own page exactly like its own buttons.

function bridgeFlag() {
  const on = /klp-bridge=1/.test(location.hash);
  try {
    if (on) sessionStorage.setItem('klp:bridge', '1');
    return on || sessionStorage.getItem('klp:bridge') === '1';
  } catch (e) {
    return on;
  }
}

// How this page reaches the app. The default goes through the extension;
// the userscript build replaces it (see mount()).
let channel = {
  bridge: bridgeFlag,
  tell(msg) {
    try { chrome.runtime.sendMessage({ type: 'klp:bridge', ...msg }).catch(() => {}); } catch (e) { /* app closed */ }
  },
  // handle(msg) → Promise of the reply, or null when the message isn't ours.
  listen(handle) {
    chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      const reply = handle(msg);
      if (!reply) return false;
      reply.then(sendResponse);
      return true; // async response
    });
  },
  async css() {
    const files = ['ui.css', 'app/app.css'];
    const texts = await Promise.all(files.map((f) => fetch(chrome.runtime.getURL(f)).then((r) => r.text()).catch(() => '')));
    return texts.join('\n');
  },
};
const tell = (msg) => channel.tell(msg);

function termsLines() {
  const text = ($('#mainWrap') || document.body).innerText || '';
  return text.split('\n').map((l) => clean(l)).filter((l) => /^[-※]/.test(l));
}

// Same form GoNext('/Clicker/UserPublicObjectsAction', 'false', '1') posts —
// sent only after the user pressed 동의 in the app.
function agreeAndContinue() {
  const js = pageScripts();
  const parm = (k) => {
    const m = new RegExp(`parm\\.push\\(\\[\\s*'${k}'\\s*,\\s*'([^']*)'\\s*\\]\\)`).exec(js);
    return m ? m[1] : '';
  };
  const form = document.createElement('form');
  form.method = 'POST';
  form.action = '/Clicker/UserPublicObjectsAction';
  for (const [k, v] of [['actiondate', parm('actiondate')], ['GroupId', parm('GroupId')], ['SpaceTypeID', parm('SpaceTypeID')], ['strtype', '1'], ['strUserid', parm('strUserid')], ['Secretdata', parm('Secretdata')], ['Eng', 'false']]) {
    const input = document.createElement('input');
    input.type = 'hidden';
    input.name = k;
    input.value = v;
    form.append(input);
  }
  document.body.append(form);
  form.submit();
}

function runBridge(ctx) {
  const onTerms = !!$('#confirmOK');
  channel.listen((msg) => {
    if (!msg || typeof msg.type !== 'string') return null;
    if (msg.type === 'klp:agree' && onTerms) {
      agreeAndContinue();
      return Promise.resolve({ ok: true });
    }
    if (msg.type === 'klp:api' && (ctx || NO_CTX.has(msg.method))) {
      const api = makeApi(ctx || {});
      const fn = Object.prototype.hasOwnProperty.call(api, msg.method) ? api[msg.method] : null;
      if (typeof fn !== 'function') return Promise.resolve({ ok: false, error: '알 수 없는 요청이에요.', kind: 'bad' });
      return fn.apply(api, Array.isArray(msg.args) ? msg.args : [])
        .then((data) => ({ ok: true, data }), (e) => ({ ok: false, error: e.message, kind: e.kind || 'error' }));
    }
    return null;
  });
  if (ctx) tell({ event: 'ready', date: ctx.date });
  else if (onTerms) tell({ event: 'terms', lines: termsLines() });
  else if (/wfrd\.kaist\.ac\.kr/.test(pageScripts())) tell({ event: 'blocked', message: '' }); // KAIST web firewall bounce
  else {
    // Pages that alert and then move on (e.g. "로그인 상태가 아닙니다") end
    // here for a moment; only complain if this page is still here after that.
    setTimeout(() => tell({ event: 'error', message: '예약 시스템 화면을 알아보지 못했어요.' }), 1500);
  }
}

/* ------------------------------------------------------------------ */
/* Entry                                                               */
/* ------------------------------------------------------------------ */

// customHost: { bridge, tell, listen, css } — any of them, to replace the
// extension's ways of talking to the app (the userscript build passes these).
export async function mount(customHost) {
  if (customHost) channel = { ...channel, ...customHost };
  // Remember which library space this is as early as the 유의사항 page (the
  // #klp-room fragment is lost once Clicker moves to the next step).
  const roomNo = rememberRoomNo();
  const ctx = readContext();
  const usable = ctx && ctx.userId && ctx.spaceTypeId ? ctx : null;
  if (channel.bridge()) { runBridge(usable); return; }
  if (usable) await mountOverlay(usable, roomNo);
}
