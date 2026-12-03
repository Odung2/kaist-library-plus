// Local-only storage for the app (this browser profile only).
// The extension keeps it in its own localStorage. The userscript build swaps
// in the userscript manager's storage (useStorage) so nothing lands in the
// library site's localStorage.

let backend = {
  get: (key) => localStorage.getItem(key),
  set: (key, text) => localStorage.setItem(key, text),
};
export function useStorage(next) { backend = next; }

const read = (key, fallback) => {
  try {
    const v = JSON.parse(backend.get(key));
    return v == null ? fallback : v;
  } catch (e) {
    return fallback;
  }
};
const write = (key, value) => {
  try { backend.set(key, JSON.stringify(value)); } catch (e) { /* storage full or blocked */ }
};

export const favorites = {
  all: () => read('klp:favorites', []),
  has: (id) => favorites.all().some((f) => f.bib && f.bib.id === id),
  // Returns true when the item is now saved.
  toggle(item) {
    const list = favorites.all();
    const i = list.findIndex((f) => f.bib && f.bib.id === item.bib.id);
    if (i >= 0) list.splice(i, 1);
    else list.unshift({ ...item, savedAt: Date.now() });
    write('klp:favorites', list.slice(0, 300));
    return i < 0;
  },
};

export const recents = {
  all: () => read('klp:recent', []),
  add(q) {
    const query = (q || '').trim();
    if (!query) return;
    const list = recents.all().filter((x) => x !== query);
    list.unshift(query);
    write('klp:recent', list.slice(0, 8));
  },
  remove(q) { write('klp:recent', recents.all().filter((x) => x !== q)); },
  clear() { write('klp:recent', []); },
};

// Remember covers seen in search results so the detail page can show them at once.
export const coverCache = {
  get: (id) => (id ? read('klp:covers', {})[id] || null : null),
  set(id, url) {
    if (!id || !url) return;
    const map = read('klp:covers', {});
    if (map[id] === url) return;
    map[id] = url;
    const keys = Object.keys(map);
    if (keys.length > 400) keys.slice(0, keys.length - 400).forEach((k) => delete map[k]);
    write('klp:covers', map);
  },
};

// Small preferences. pageSize: results per page (the library offers 20–200).
export const PAGE_SIZES = [20, 30, 50, 100, 200];
export const prefs = {
  pageSize() {
    const n = Number(read('klp:pageSize', 20));
    return PAGE_SIZES.includes(n) ? n : 20;
  },
  setPageSize(n) { if (PAGE_SIZES.includes(Number(n))) write('klp:pageSize', Number(n)); },
};
