// Everything the reader saves lives in this browser's localStorage.
// Shape:
//   profile: { name, bio, ageBand, photo (square JPEG dataURL) }
//   books:   { [workKey]: { key, title, authors, year, coverId } }
//   entries: { [workKey]: { read, liked, listed, rating (0-5, halves), review, dateRead, updatedAt } }
//   top5:    [workKey, ...] (at most 5, in order)
//   covers:  { [workKey]: { coverId } | { image: dataURL } } (covers the reader picked)

const KEY = 'maeslibrary.v1';

const blankEntry = () => ({ read: false, liked: false, listed: false, rating: 0, review: '', dateRead: '', updatedAt: '' });
const blankState = () => ({ version: 1, profile: { name: 'Mae', bio: '' }, books: {}, entries: {}, top5: [], covers: {} });

const isObject = (v) => v && typeof v === 'object' && !Array.isArray(v);

function normalise(data) {
  const base = blankState();
  if (!isObject(data)) return base;
  const books = isObject(data.books) ? data.books : {};
  return {
    ...base,
    profile: { ...base.profile, ...(isObject(data.profile) ? data.profile : {}) },
    books,
    entries: isObject(data.entries) ? data.entries : {},
    top5: Array.isArray(data.top5) ? data.top5.filter((k) => books[k]).slice(0, 5) : [],
    covers: isObject(data.covers) ? data.covers : {},
  };
}

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? normalise(JSON.parse(raw)) : blankState();
  } catch {
    return blankState();
  }
}

let state = load();

function persist() {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
    return true;
  } catch (err) {
    console.error('Could not save your library', err);
    return false;
  }
}

export const today = () => new Date().toLocaleDateString('en-CA'); // YYYY-MM-DD in local time

function remember(book) {
  const prev = state.books[book.key] || {};
  state.books[book.key] = {
    key: book.key,
    title: book.title || prev.title || 'Untitled',
    authors: book.authors?.length ? book.authors : prev.authors || [],
    year: book.year ?? prev.year ?? null,
    coverId: book.coverId ?? prev.coverId ?? null,
  };
}

// ---------- profile ----------
export const profile = () => state.profile;

// Returns false (and keeps the old profile) if the browser couldn't save it, e.g. a photo too big for storage.
export function setProfile(patch) {
  const prev = state.profile;
  state.profile = { ...prev, ...patch };
  if (persist()) return true;
  state.profile = prev;
  return false;
}

// ---------- books and entries ----------
export const book = (key) => state.books[key] || null;

export const entry = (key) => ({ ...blankEntry(), ...(state.entries[key] || {}) });

export function updateEntry(bookData, patch) {
  const prev = entry(bookData.key);
  const next = { ...prev, ...patch, updatedAt: new Date().toISOString() };

  // Rating or reviewing a book means you've read it.
  if (!('read' in patch) && (next.rating > 0 || next.review.trim())) next.read = true;
  if (next.read && !next.dateRead) next.dateRead = today();
  // Unmarking a book as read clears what belonged to that read.
  if (!next.read) Object.assign(next, { rating: 0, review: '', dateRead: '' });

  remember(bookData);
  if (!next.read && !next.liked && !next.listed) delete state.entries[bookData.key];
  else state.entries[bookData.key] = next;
  persist();
  return next;
}

// Every saved book whose entry passes the filter, newest change first.
export function all(filter = () => true) {
  return Object.entries(state.entries)
    .map(([key, e]) => ({ book: state.books[key], entry: { ...blankEntry(), ...e } }))
    .filter((x) => x.book && filter(x.entry))
    .sort((a, b) => b.entry.updatedAt.localeCompare(a.entry.updatedAt));
}

export function stats() {
  const year = String(new Date().getFullYear());
  const entries = Object.values(state.entries);
  return {
    read: entries.filter((e) => e.read).length,
    thisYear: entries.filter((e) => e.read && (e.dateRead || '').startsWith(year)).length,
    reviews: entries.filter((e) => (e.review || '').trim()).length,
    listed: entries.filter((e) => e.listed).length,
    liked: entries.filter((e) => e.liked).length,
  };
}

// ---------- top 5 ----------
export const top5 = () => state.top5.map((k) => state.books[k]).filter(Boolean);
export const inTop5 = (key) => state.top5.includes(key);

export function addTop5(bookData) {
  if (inTop5(bookData.key)) return 'exists';
  if (state.top5.length >= 5) return 'full';
  remember(bookData);
  state.top5.push(bookData.key);
  persist();
  return 'added';
}

export function removeTop5(key) {
  state.top5 = state.top5.filter((k) => k !== key);
  persist();
}

export function moveTop5(key, delta) {
  const i = state.top5.indexOf(key);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= state.top5.length) return;
  [state.top5[i], state.top5[j]] = [state.top5[j], state.top5[i]];
  persist();
}

// ---------- chosen covers ----------
export const coverChoice = (key) => state.covers[key] || null;

// choice: { coverId } for an Open Library cover, { image } for an uploaded one, or null for the default.
// Returns false if the browser ran out of storage space.
export function setCover(bookData, choice) {
  const prev = state.covers[bookData.key];
  remember(bookData);
  if (choice) state.covers[bookData.key] = choice;
  else delete state.covers[bookData.key];
  if (persist()) return true;
  if (prev) state.covers[bookData.key] = prev;
  else delete state.covers[bookData.key];
  return false;
}

// ---------- backup ----------
export const exportJSON = () => JSON.stringify(state, null, 2);

export function importJSON(text) {
  const data = JSON.parse(text);
  if (!isObject(data) || !isObject(data.entries) || !isObject(data.books)) {
    throw new Error("That file isn't a Mae's library backup.");
  }
  state = normalise(data);
  persist();
}
