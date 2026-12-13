// Small DOM helpers shared by the app views. All page data goes through
// textContent / attributes — never innerHTML — so library HTML can't inject markup.

export const clean = (s) => (s || '').replace(/\s+/g, ' ').trim();
export const num = (s) => {
  const d = String(s == null ? '' : s).replace(/[^\d]/g, '');
  return d ? Number(d) : null;
};
export const fmt = (n) => (n == null ? '' : Number(n).toLocaleString('ko-KR'));
// Only http(s) links from page data become hrefs (no javascript: or data: URLs).
export function webUrl(u, base) {
  try {
    const url = new URL(u, base);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
  } catch (e) {
    return null;
  }
}

export function h(tag, props, ...kids) {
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
  plus: [['path', { d: 'M12 5v14' }], ['path', { d: 'M5 12h14' }]],
  image: [['rect', { x: 3, y: 4, width: 18, height: 16, rx: 2 }], ['circle', { cx: 9, cy: 10, r: 2 }], ['path', { d: 'm21 16-5-5-9 9' }]],
  book: [['path', { d: 'M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20' }]],
  user: [['circle', { cx: 12, cy: 8, r: 4 }], ['path', { d: 'M4 21a8 8 0 0 1 16 0' }]],
  pen: [['path', { d: 'M12 20h9' }], ['path', { d: 'M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z' }]],
  star: [['path', { d: 'M12 2.8l2.8 5.8 6.3.9-4.6 4.4 1.1 6.3L12 17.2l-5.6 3 1.1-6.3L2.9 9.5l6.3-.9z' }]],
  home: [['path', { d: 'M3 10.5 12 3l9 7.5' }], ['path', { d: 'M5 9.5V20a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1V9.5' }]],
  clock: [['circle', { cx: 12, cy: 12, r: 9 }], ['path', { d: 'M12 7v5l3 2' }]],
  login: [['path', { d: 'M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4' }], ['path', { d: 'm10 17 5-5-5-5' }], ['path', { d: 'M15 12H3' }]],
  refresh: [['path', { d: 'M21 12a9 9 0 1 1-2.6-6.4' }], ['path', { d: 'M21 4v5h-5' }]],
  alert: [['circle', { cx: 12, cy: 12, r: 9 }], ['path', { d: 'M12 8v5' }], ['path', { d: 'M12 16.5h.01' }]],
  shelf: [['path', { d: 'M4 4v16' }], ['path', { d: 'M9 4v16' }], ['path', { d: 'm14 4.5 4.5 15' }], ['path', { d: 'M3 20h18' }]],
  compass: [['circle', { cx: 12, cy: 12, r: 9 }], ['path', { d: 'm15.5 8.5-2 5-5 2 2-5z' }]],
  calendar: [['rect', { x: 3, y: 5, width: 18, height: 16, rx: 2 }], ['path', { d: 'M16 3v4' }], ['path', { d: 'M8 3v4' }], ['path', { d: 'M3 10h18' }]],
  file: [['path', { d: 'M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z' }], ['path', { d: 'M14 3v6h6' }]],
  sparkle: [['path', { d: 'M12 3v4' }], ['path', { d: 'M12 17v4' }], ['path', { d: 'M3 12h4' }], ['path', { d: 'M17 12h4' }], ['path', { d: 'm6 6 2.5 2.5' }], ['path', { d: 'm15.5 15.5 2.5 2.5' }], ['path', { d: 'm6 18 2.5-2.5' }], ['path', { d: 'm15.5 8.5 2.5-2.5' }]],
  trophy: [['path', { d: 'M8 21h8' }], ['path', { d: 'M12 17v4' }], ['path', { d: 'M7 4h10v5a5 5 0 0 1-10 0z' }], ['path', { d: 'M17 5h3v2a3 3 0 0 1-3 3' }], ['path', { d: 'M7 5H4v2a3 3 0 0 0 3 3' }]],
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
export function logoMark(extraClass = '') {
  return h('span', { class: 'brand-mark' + (extraClass ? ' ' + extraClass : '') }, logoSvg());
}

export function icon(name, size = 16, extraClass = '') {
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
  svg.setAttribute('class', ('ic ' + extraClass).trim());
  for (const [tag, attrs] of ICONS[name] || []) {
    const node = document.createElementNS(SVGNS, tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    svg.append(node);
  }
  return svg;
}

// Turn a small HTML fragment (e.g. a book intro) into plain paragraphs.
export function htmlToParagraphs(html) {
  const safe = (html || '').replace(/<br\s*\/?>/gi, '\n').replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, '');
  const doc = new DOMParser().parseFromString('<div>' + safe + '</div>', 'text/html');
  return (doc.body.textContent || '')
    .split(/\n\s*\n|\n/)
    .map((s) => s.trim())
    .filter(Boolean);
}
