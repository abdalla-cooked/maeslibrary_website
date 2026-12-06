// Guesses for the search bar: while someone types, the best matching title is written out
// in grey after their text, with a short list of matches underneath. Pressing search (or Enter)
// searches the guess. Tab or → takes the guess into the box; Esc drops it and searches the typed text.
// Recent searches come first: all ten when the box is empty, then the ones that match what's typed.
import * as api from './api.js';
import { esc, authorLine, bookCoverUrl } from './ui.js';
import { POPULAR } from './popular.js';

const MIN_CHARS = 2;
const HISTORY_ICON = '<svg viewBox="0 0 24 24"><path d="M3.5 12a8.5 8.5 0 1 0 2.5-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M3 4v4.5h4.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M12 7.5V12l3 2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
const MAX_ITEMS = 6;
const WAIT_MS = 300; // pause in typing before asking Open Library
const BACKOFF_MS = 30000; // after a failed lookup, use only local books for a while
const HISTORY_KEY = 'maeslibrary.searches.v1';
const MAX_HISTORY = 10;

const remoteCache = new Map(); // lowercased text → books from Open Library
const states = new WeakMap(); // per search form
let remoteDownUntil = 0;
let localBooks = () => [];

const lower = (s) => String(s || '').toLowerCase();
const words = (s) => lower(s).match(/[\p{L}\p{N}]+/gu) || [];

function stateOf(form) {
  if (!states.has(form)) states.set(form, { items: [], active: -1, dismissed: false, timer: 0, abort: null, req: 0 });
  return states.get(form);
}

// ---------- search history: the last ten searches, newest first, kept in this browser ----------
function history() {
  try {
    const list = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]');
    return Array.isArray(list) ? list.filter((q) => typeof q === 'string' && q.trim()) : [];
  } catch {
    return [];
  }
}
function saveHistory(list) {
  try {
    if (list.length) localStorage.setItem(HISTORY_KEY, JSON.stringify(list.slice(0, MAX_HISTORY)));
    else localStorage.removeItem(HISTORY_KEY);
  } catch { /* storage full or blocked: history just isn't kept */ }
}
// Called when a search runs. A repeat moves to the top instead of appearing twice.
export function rememberSearch(q) {
  const text = String(q || '').trim();
  if (!text) return;
  saveHistory([text, ...history().filter((h) => lower(h) !== lower(text))]);
}
// Past searches that fit the typed text (all of them when nothing is typed), those starting with it first.
function recentMatches(text) {
  const want = lower(text).trim();
  const hits = history().filter((h) => !want || lower(h).includes(want));
  const first = hits.filter((h) => lower(h).startsWith(want));
  return [...first, ...hits.filter((h) => !first.includes(h))]
    .slice(0, MAX_HISTORY)
    .map((h) => ({ recent: true, key: `recent:${lower(h)}`, title: h }));
}

// Books the site already knows: quick, and still useful when Open Library is down.
function localMatches(text, books = localBooks()) {
  const want = words(text);
  if (!want.length) return [];
  const seen = new Set();
  return books
    .filter((b) => b?.key && (seen.has(b.key) ? false : seen.add(b.key)))
    .filter((b) => {
      const have = words(`${b.title} ${(b.authors || []).join(' ')}`);
      return want.every((w, i) => have.some((h) => (i === want.length - 1 ? h.startsWith(w) : h === w)));
    })
    .sort((a, b) => Number(startsWith(b.title, text)) - Number(startsWith(a.title, text)));
}

const startsWith = (title, text) => text.trim() !== '' && lower(title).startsWith(lower(text));

// One entry per book and per title. Titles that continue what was typed go first (local ones
// before Open Library's), so the grey guess is always the top suggestion.
function merge(text, recent, ...lists) {
  const keys = new Set();
  const titles = new Set(recent.map((r) => lower(r.title).trim()));
  const all = [];
  for (const b of lists.flat()) {
    const t = lower(b.title).trim();
    if (keys.has(b.key) || titles.has(t)) continue;
    keys.add(b.key);
    titles.add(t);
    all.push(b);
  }
  const first = all.filter((b) => startsWith(b.title, text));
  return [...recent, ...[...first, ...all.filter((b) => !first.includes(b))].slice(0, MAX_ITEMS)];
}

// The title written out after the typed text: the first suggestion that starts with it.
function guessOf(form) {
  const st = stateOf(form);
  const text = form.querySelector('input[name="q"]').value;
  if (st.dismissed || text !== text.trimStart() || text.trim().length < MIN_CHARS) return null;
  return st.items.find((b) => startsWith(b.title, text)) || null;
}

function paint(form) {
  const st = stateOf(form);
  const input = form.querySelector('input[name="q"]');
  const ghost = form.querySelector('.ta-ghost');
  const list = form.querySelector('.ta-list');
  const text = input.value;
  const guess = st.active >= 0 ? null : guessOf(form);

  // Grey completion. Hidden once the text no longer fits, since it would no longer line up.
  const fits = input.scrollWidth <= input.clientWidth + 1;
  ghost.innerHTML = guess && fits ? `<span class="ta-typed">${esc(text)}</span>${esc(guess.title.slice(text.length))}` : '';

  const open = st.items.length > 0 && !st.dismissed && form.contains(document.activeElement);
  list.hidden = !open;
  input.setAttribute('aria-expanded', String(open));
  if (!open) {
    input.removeAttribute('aria-activedescendant');
    return;
  }
  const shown = guess?.key ?? st.items[st.active]?.key;
  const recentCount = st.items.filter((b) => b.recent).length;
  list.innerHTML = st.items
    .map((b, i) => {
      const t = b.title;
      const title = startsWith(t, text) ? `<b>${esc(t.slice(0, text.length))}</b>${esc(t.slice(text.length))}` : esc(t);
      if (b.recent) {
        const head = i === 0
          ? `<li class="ta-head" role="presentation"><span>Recent searches</span><button type="button" class="ta-clear">Clear</button></li>`
          : '';
        const rule = i === recentCount - 1 && recentCount < st.items.length ? ' ta-last-recent' : '';
        return `${head}<li class="ta-item ta-recent${b.key === shown ? ' is-active' : ''}${rule}" id="ta-opt-${i}" role="option" aria-selected="${i === st.active}" data-ta-index="${i}">
          <span class="ta-icon" aria-hidden="true">${HISTORY_ICON}</span>
          <span class="ta-text"><span class="ta-title">${title}</span></span>
        </li>`;
      }
      const cover = bookCoverUrl(b, 'S');
      return `<li class="ta-item${b.key === shown ? ' is-active' : ''}" id="ta-opt-${i}" role="option" aria-selected="${i === st.active}" data-ta-index="${i}">
        ${cover ? `<img class="ta-cover" src="${esc(cover)}" alt="" loading="lazy">` : '<span class="ta-cover" aria-hidden="true"></span>'}
        <span class="ta-text"><span class="ta-title">${title}</span>${b.authors?.length ? `<span class="ta-author">${esc(authorLine(b))}</span>` : ''}</span>
      </li>`;
    })
    .join('');
  if (st.active >= 0) input.setAttribute('aria-activedescendant', `ta-opt-${st.active}`);
  else input.removeAttribute('aria-activedescendant');
}

function update(form) {
  const st = stateOf(form);
  const text = form.querySelector('input[name="q"]').value;
  const key = lower(text).trim();
  st.dismissed = false;
  st.active = -1;
  clearTimeout(st.timer);
  st.abort?.abort();
  const req = ++st.req;

  const recent = recentMatches(text);
  if (key.length < MIN_CHARS) {
    st.items = recent;
    paint(form);
    return;
  }
  const local = localMatches(text);
  // The built-in list of well-known books goes last, so Open Library's copies (with covers) win.
  const popular = localMatches(text, POPULAR);
  st.items = merge(text, recent, local, remoteCache.get(key) || [], popular);
  paint(form);
  if (remoteCache.has(key) || Date.now() < remoteDownUntil) return;

  st.timer = setTimeout(async () => {
    st.abort = new AbortController();
    try {
      const books = await api.suggestTitles(text, { signal: st.abort.signal });
      remoteCache.set(key, books);
      if (req !== st.req) return; // they've typed more since
      st.items = merge(text, recentMatches(text), local, books, popular);
      paint(form);
    } catch (err) {
      if (err.name !== 'AbortError') remoteDownUntil = Date.now() + BACKOFF_MS;
    }
  }, WAIT_MS);
}

function close(form) {
  const st = stateOf(form);
  clearTimeout(st.timer);
  st.abort?.abort();
  st.req++;
  st.items = [];
  st.active = -1;
  paint(form);
}

// What a search should look for: the highlighted suggestion, else the grey guess, else the typed text.
// Called by the search form's submit handler.
export function chosenQuery(form) {
  const st = stateOf(form);
  const input = form.querySelector('input[name="q"]');
  const pick = st.items[st.active] || guessOf(form);
  const q = (pick ? pick.title : input.value).trim();
  input.value = q;
  close(form);
  return q;
}

export function initTypeahead({ books }) {
  localBooks = books;
  const formOf = (el) => el?.closest?.('form[data-form="search"]');

  document.addEventListener('input', (ev) => {
    if (ev.target.name === 'q' && formOf(ev.target)) update(formOf(ev.target));
  });

  document.addEventListener('focusin', (ev) => {
    const form = formOf(ev.target);
    // Always refresh: reopens a list closed by Esc or by clicking away, and an empty box shows recent searches.
    if (form && ev.target.name === 'q') update(form);
  });

  document.addEventListener('focusout', (ev) => {
    const form = formOf(ev.target);
    if (form && !form.contains(ev.relatedTarget)) setTimeout(() => paint(form)); // hides the list, keeps the guess
  });

  document.addEventListener('keydown', (ev) => {
    const input = ev.target;
    const form = input.name === 'q' && formOf(input);
    if (!form) return;
    const st = stateOf(form);
    const n = st.items.length;
    const atEnd = input.selectionStart === input.value.length && input.selectionEnd === input.value.length;

    if ((ev.key === 'ArrowDown' || ev.key === 'ArrowUp') && n) {
      ev.preventDefault();
      if (st.dismissed) {
        // Closed with Esc: the first arrow press only reopens the list.
        st.dismissed = false;
        paint(form);
        return;
      }
      const step = ev.key === 'ArrowDown' ? 1 : -1;
      // Positions run typed text (-1), then items 0…n-1, wrapping round.
      st.active = ((st.active + 1 + step + n + 1) % (n + 1)) - 1;
      paint(form);
    } else if ((ev.key === 'Tab' && !ev.shiftKey) || (ev.key === 'ArrowRight' && atEnd)) {
      const pick = st.items[st.active] || guessOf(form);
      if (!pick || pick.title === input.value) return;
      ev.preventDefault();
      input.value = pick.title;
      update(form);
    } else if (ev.key === 'Escape' && !st.dismissed && (n || form.querySelector('.ta-ghost').textContent)) {
      // A second Esc falls through to the search box's own clear.
      ev.preventDefault();
      st.dismissed = true;
      st.active = -1;
      paint(form);
    }
  });

  // Keep focus in the box while a suggestion is pressed, then search that title.
  document.addEventListener('pointerdown', (ev) => {
    if (ev.target.closest?.('.ta-item, .ta-head')) ev.preventDefault();
  });
  document.addEventListener('click', (ev) => {
    const clear = ev.target.closest?.('.ta-clear');
    if (clear && formOf(clear)) {
      saveHistory([]);
      update(formOf(clear));
      return;
    }
    const item = ev.target.closest?.('.ta-item');
    const form = formOf(item);
    if (!form) return;
    const st = stateOf(form);
    st.active = Number(item.dataset.taIndex);
    form.requestSubmit();
  });

  // Typing after the text was cut off by the box's width: re-check whether the guess fits.
  window.addEventListener('resize', () => {
    const form = document.querySelector('form[data-form="search"]');
    if (form && stateOf(form).items.length) paint(form);
  });
}
