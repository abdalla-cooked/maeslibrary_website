import * as store from './store.js';
import * as api from './api.js';
import {
  esc, ICON, authorLine, formatDate, coverHTML, starsHTML, paintStars, ratingText,
  statusButtons, cardHTML, cardPanelInner, skeletons,
} from './ui.js';
import { picks, topRated, hasTaste, genresFor, savedGenre, saveGenre, AGES, readerAge } from './recommend.js';
import { initTypeahead, chosenQuery, rememberSearch } from './typeahead.js';
import { seasonalList, SEASON_AGES } from './seasons.js';

const app = document.getElementById('app');
const bookCache = new Map(); // book details seen this visit, by work key
const workCache = new Map(); // full Open Library work records, by work key
let renderToken = 0;
let searchAbort = null;

// Shown on "Suggested" only when this week's top-rated books can't be loaded.
const SUGGESTED = [
  { title: "A Midsummer Night's Dream", author: 'William Shakespeare' },
  { title: 'The Maker of Swans', author: "Paraic O'Donnell" },
  { title: 'Of Mice and Men', author: 'John Steinbeck' },
  { title: 'The Great Gatsby', author: 'F. Scott Fitzgerald' },
  { title: 'Pride and Prejudice', author: 'Jane Austen' },
  { title: 'Little Women', author: 'Louisa May Alcott' },
];
const SUGGESTED_KEY = 'maeslibrary.suggested.v1';
// Jenna's own favourites, shown as their own shelf on the home page.
const JENNA = [
  { title: 'Frankenstein', author: 'Mary Shelley' },
  { title: 'Anne of Green Gables', author: 'L. M. Montgomery' },
  { title: 'What If?', author: 'Randall Munroe' },
  { title: 'The Lord of the Rings', author: 'J.R.R. Tolkien' },
  // Open Library lists this graphic novel under its artist, not Tom King.
  { title: 'Supergirl: Woman of Tomorrow', author: 'Bilquis Evely' },
];
const JENNA_KEY = 'maeslibrary.jenna.v1';

function cache(books) {
  books.forEach((b) => bookCache.set(b.key, b));
  return books;
}
const lookup = (key) => bookCache.get(key) || store.book(key);

// ---------- routing ----------
function route() {
  const raw = location.hash.replace(/^#/, '') || '/';
  const [path, qs = ''] = raw.split('?');
  return { parts: path.split('/').filter(Boolean).map(decodeURIComponent), params: new URLSearchParams(qs) };
}

function render({ keepScroll = false } = {}) {
  const token = ++renderToken;
  const { parts, params } = route();
  const name = parts[0] || 'home';
  document.body.dataset.route = name;
  document.querySelectorAll('[data-nav]').forEach((a) => {
    if (a.dataset.nav === name) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  if (!keepScroll) window.scrollTo(0, 0);

  if (name === 'home') return viewHome(token);
  if (name === 'search') return viewSearch(token, params.get('q') || '', params.get('add') === 'top5');
  if (name === 'book' && parts[1]) return viewBook(token, parts[1]);
  if (name === 'profile') return viewProfile(params.get('tab') || 'read');
  document.title = "Not found · Mae's library";
  app.innerHTML = `${banner(true)}<p class="empty">That page isn't on our shelves. <a href="#/">Go home</a></p>`;
}

// ---------- shared pieces ----------
// A thin gold rule with a small rose in the middle, matching the rose vines down the sides.
const FLOURISH = `<svg class="brand-flourish" viewBox="0 0 280 28" aria-hidden="true" focusable="false">
  <defs>
    <!-- userSpaceOnUse: a straight line has a zero-height bounding box, so bounding-box gradients would not paint. -->
    <linearGradient id="flourish-l" gradientUnits="userSpaceOnUse" x1="12" y1="14" x2="112" y2="14"><stop offset="0" stop-color="#a67e1a" stop-opacity="0"/><stop offset="1" stop-color="#a67e1a"/></linearGradient>
    <linearGradient id="flourish-r" gradientUnits="userSpaceOnUse" x1="268" y1="14" x2="168" y2="14"><stop offset="0" stop-color="#a67e1a" stop-opacity="0"/><stop offset="1" stop-color="#a67e1a"/></linearGradient>
  </defs>
  <path d="M12 14H112" stroke="url(#flourish-l)" stroke-width="1.6" stroke-linecap="round"/>
  <path d="M168 14H268" stroke="url(#flourish-r)" stroke-width="1.6" stroke-linecap="round"/>
  <path d="M112 14c3.5 0 5.5-3 3.5-5.2s-5 .2-3.6 2.2" fill="none" stroke="#a67e1a" stroke-width="1.2" stroke-linecap="round"/>
  <path d="M168 14c-3.5 0-5.5-3-3.5-5.2s5 .2 3.6 2.2" fill="none" stroke="#a67e1a" stroke-width="1.2" stroke-linecap="round"/>
  <path d="M131 16C127 10.5 120 10.5 116 15C120 19.5 127 20 131 16Z" fill="#8eaa85"/>
  <path d="M149 16C153 10.5 160 10.5 164 15C160 19.5 153 20 149 16Z" fill="#8eaa85"/>
  <g transform="translate(140 14) scale(0.5)">
    <ellipse cx="-9" cy="4" rx="12" ry="10" fill="#f4c6cd"/>
    <ellipse cx="9" cy="4" rx="12" ry="10" fill="#f0b6c0"/>
    <ellipse cx="0" cy="-7" rx="13" ry="10" fill="#f7d0d6"/>
    <ellipse cx="0" cy="9" rx="11" ry="8" fill="#eaa8b4"/>
    <circle r="8.5" fill="#e89cab"/>
    <path d="M-4 1C-5-4 1-7 5-4C8-1 6 4 1 5C-3 6-5 2-2 0C0-2 3-1 2 1" fill="none" stroke="#cd7386" stroke-width="1.6" stroke-linecap="round"/>
  </g>
</svg>`;

const banner = (small = false) =>
  `<a class="banner${small ? ' banner-small' : ''}" href="#/" aria-label="Mae's library home"><h1 class="brand">Mae’s library</h1>${FLOURISH}</a>`;

const searchBar = (q = '', pick = false) => `
  <form class="search" role="search" data-form="search">
    <div class="ta-field">
      <span class="ta-ghost" aria-hidden="true"></span>
      <input name="q" type="search" placeholder="Search..." value="${esc(q)}" aria-label="Search books by title, author or ISBN" autocomplete="off" enterkeyhint="search"
        role="combobox" aria-autocomplete="both" aria-expanded="false" aria-controls="ta-list">
    </div>
    ${pick ? '<input type="hidden" name="add" value="top5">' : ''}
    <button type="submit" aria-label="Search">${ICON.search}</button>
    <ul class="ta-list" id="ta-list" role="listbox" aria-label="Suggested books" hidden></ul>
  </form>`;

function setTitle(text) {
  document.title = text ? `${text} · Mae's library` : "Mae's library";
}

// ---------- home ----------
// Looks up a fixed list of books once, then keeps them in localStorage.
async function loadList(list, storageKey) {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) || 'null');
    if (Array.isArray(saved) && saved.length) return cache(saved);
  } catch { /* fetch fresh below */ }
  // A list entry can name a `coverId` when Open Library's default cover is a poor edition.
  const results = await Promise.allSettled(list.map((s) =>
    api.findBook(s.title, s.author).then((book) => (s.coverId ? { ...book, coverId: s.coverId } : book))));
  const books = results.filter((r) => r.status === 'fulfilled').map((r) => r.value);
  if (books.length === list.length) localStorage.setItem(storageKey, JSON.stringify(books));
  return cache(books);
}
// This week's top-rated books for the reader's age band, or the fixed list if the catalog
// can't supply enough of them. Returns { books, age } (age is null for the fixed list).
const MIN_SUGGESTED = 3;
async function loadSuggested() {
  try {
    const { books, age } = await topRated();
    if (books.length >= MIN_SUGGESTED) return { books: cache(books), age };
  } catch { /* fall back below */ }
  return { books: await loadList(SUGGESTED, SUGGESTED_KEY), age: null };
}
const loadJenna = () => loadList(JENNA, JENNA_KEY);

function viewHome(token) {
  setTitle('');
  const recent = store.all((e) => e.read).slice(0, 6);
  const listed = store.all((e) => e.listed).slice(0, 6);
  cache([...recent, ...listed].map((x) => x.book));
  const season = seasonalList();
  const shelf = (title, items, link) => `
    <section class="shelf">
      <div class="shelf-head"><h2 class="shelf-title small">${title}</h2><a href="${link}">See all</a></div>
      <div class="card-row">${items.map((x) => cardHTML(x.book, x.entry)).join('')}</div>
    </section>`;

  app.innerHTML = `
    ${banner()}
    ${searchBar()}
    <section class="shelf">
      <h2 class="shelf-title script">Suggested</h2>
      <p class="shelf-sub" id="suggested-sub"></p>
      <div class="card-row" id="suggested">${skeletons(6)}</div>
    </section>
    <section class="shelf season-shelf" data-season="${season.season}">
      <h2 class="shelf-title small">Books for this season</h2>
      <p class="shelf-sub">${season.label} reads for ages ${SEASON_AGES}</p>
      <div class="card-row" id="season">${skeletons(season.list.length)}</div>
    </section>
    <section class="shelf">
      <h2 class="shelf-title small">Jenna’s recommendations</h2>
      <div class="card-row" id="jenna">${skeletons(JENNA.length)}</div>
    </section>
    <section class="shelf" id="picks-shelf">
      <div class="shelf-head">
        <h2 class="shelf-title small">Picked for you</h2>
        ${hasTaste() ? `<button type="button" class="btn refresh-btn" data-action="refresh-picks" title="Show a different set of picks">${ICON.refresh}<span>New picks</span></button>` : ''}
      </div>
      <p class="shelf-sub" id="picks-because"></p>
      ${hasTaste() ? genreChips() : ''}
      <div class="card-row" id="picks">${hasTaste() ? skeletons(6) : `<p class="empty">Read, rate or like a few books (or fill your Top 5) and more suggestions picked just for you will show up here.</p>`}</div>
    </section>
    ${recent.length ? shelf('Recently read', recent, '#/profile?tab=read') : ''}
    ${listed.length ? shelf('On My List', listed, '#/profile?tab=list') : ''}`;

  const fill = (id) => (books) => {
    if (token === renderToken) {
      document.getElementById(id).innerHTML = books.length
        ? books.map((b) => cardHTML(b, store.entry(b.key))).join('')
        : `<p class="empty">Couldn't reach the library catalog. Check your connection and refresh.</p>`;
    }
    return books;
  };
  // Each shelf fills as soon as it's ready; "Picked for you" waits for the others so it doesn't repeat their books.
  const suggestedShelf = loadSuggested().then(({ books, age }) => {
    if (token === renderToken && age) {
      document.getElementById('suggested-sub').textContent = `Top-rated for ages ${age.label} · new picks every Monday`;
    }
    return fill('suggested')(books);
  });
  const seasonShelf = loadList(season.list, season.storageKey).then(fill('season'));
  Promise.all([suggestedShelf, seasonShelf, loadJenna().then(fill('jenna'))]).then(([suggested, seasonal, jenna]) => {
    if (token === renderToken && hasTaste()) loadPicks(token, [...suggested, ...seasonal, ...jenna].map((b) => b.key));
  });
}

// A row of genre chips that narrows "Picked for you". The choice is remembered between visits.
function genreChips() {
  const genres = genresFor();
  const current = currentGenre()?.id || '';
  const chip = (id, label) =>
    `<button type="button" class="chip" data-action="pick-genre" data-genre="${id}" aria-pressed="${id === current}">${esc(label)}</button>`;
  return `<div class="chip-row" role="group" aria-label="Show picks from one genre">${chip('', 'All genres')}${genres.map((g) => chip(g.id, g.label)).join('')}</div>`;
}

// The saved genre, if the reader's age band allows it (Romance is hidden for under-12s).
const currentGenre = () => genresFor().find((g) => g.id === savedGenre()) || null;

let picksExclude = []; // the Suggested shelf's books, so a refresh keeps skipping them
let picksRequest = 0; // only the newest request may fill the shelf (chips can be clicked quickly)

async function loadPicks(token, exclude, { refresh = false } = {}) {
  picksExclude = exclude;
  const request = ++picksRequest;
  const genre = currentGenre();
  const grid = document.getElementById('picks');
  const sub = document.getElementById('picks-because');
  const current = () => token === renderToken && request === picksRequest;
  try {
    const { books, because, age } = await picks({ exclude, refresh, genre: genre?.id });
    if (!current()) return;
    cache(books);
    grid.innerHTML = books.length
      ? books.map((b) => cardHTML(b, store.entry(b.key))).join('')
      : genre
        ? `<p class="empty">No new ${esc(genre.label.toLowerCase())} picks right now. Try another genre.</p>`
        : `<p class="empty">No new suggestions right now. Try liking or rating a few more books.</p>`;
    sub.textContent = !books.length || !because.length ? ''
      : genre ? `${genre.label} picks, leaning on ${because.join(', ')} · picked for ages ${age.label}`
      : `Because you enjoyed ${because.join(', ')} · picked for ages ${age.label}`;
  } catch {
    if (current()) grid.innerHTML = `<p class="empty">Couldn't load suggestions just now. Refresh to try again.</p>`;
  }
}

// ---------- search ----------
async function viewSearch(token, q, pick) {
  setTitle(q ? `Search: ${q}` : 'Search');
  app.innerHTML = `
    ${banner(true)}
    <div class="search-frame">${searchBar(q, pick)}</div>
    ${pick ? '<p class="pick-note">Search for a book, then press “+ Top 5” on it.</p>' : ''}
    <section class="shelf">
      <h2 class="shelf-title small">${q ? `Results for “${esc(q)}”` : 'Find a book'}</h2>
      <div class="card-grid" id="results">${q ? skeletons(12) : '<p class="empty">Search by title, author or ISBN.</p>'}</div>
    </section>`;
  if (!q) {
    app.querySelector('.search input').focus();
    return;
  }

  searchAbort?.abort();
  searchAbort = new AbortController();
  const results = document.getElementById('results');
  try {
    const books = cache(await api.searchBooks(q, { signal: searchAbort.signal }));
    if (token !== renderToken) return;
    results.innerHTML = books.length
      ? books.map((b) => cardHTML(b, store.entry(b.key), { pick })).join('')
      : `<p class="empty">No books found for “${esc(q)}”. Try a different spelling or the author's name.</p>`;
  } catch (err) {
    if (err.name === 'AbortError' || token !== renderToken) return;
    results.innerHTML = `<p class="empty">The search didn't go through (${esc(err.message)}). Try again in a moment.</p>`;
  }
}

// ---------- book page ----------
function bookActionsHTML(book, e) {
  const top = store.inTop5(book.key);
  return `
    ${statusButtons(book, e)}
    <button type="button" class="top5-btn${top ? ' is-on' : ''}" data-action="toggle-top5" aria-pressed="${top}">
      ${top ? '★ In my Top 5' : '+ Add to Top 5'}
    </button>
    <div class="rate">
      <span class="act-label">${e.rating ? 'Your rating' : 'Rate it'}</span>
      ${starsHTML(e.rating, { interactive: true, size: 'lg', title: book.title })}
    </div>`;
}

function logHTML(book, e) {
  const status = e.read
    ? `You read this${e.dateRead ? ` on ${formatDate(e.dateRead)}` : ''}${e.rating ? ` and gave it ${ratingText(e.rating).replace(' out of 5', '/5')}` : ''}.`
    : 'Log it to add it to your reads. Saving also marks it as read.';
  return `
    <h2>${e.review ? 'Your review' : 'Log &amp; review'}</h2>
    <p class="log-status">${status}</p>
    <form data-form="log">
      <label class="field">Date read
        <input type="date" name="dateRead" value="${esc(e.dateRead || store.today())}" max="${store.today()}">
      </label>
      <label class="field">Review
        <textarea name="review" rows="6" maxlength="10000" placeholder="What did you think of ${esc(book.title)}?">${esc(e.review)}</textarea>
      </label>
      <div class="form-actions">
        <button class="btn primary" type="submit">${e.read ? 'Save' : 'Log as read'}</button>
        ${e.read ? '<button class="btn ghost danger" type="button" data-action="clear-log">Remove from my reads</button>' : ''}
      </div>
    </form>`;
}

async function viewBook(token, key) {
  setTitle('Book');
  app.innerHTML = `${banner(true)}<p class="loading">Opening the book…</p>`;
  let work = workCache.get(key);
  if (!work) {
    try {
      work = await api.getWork(key);
      workCache.set(key, work);
    } catch {
      work = null;
    }
  }
  if (token !== renderToken) return;

  const known = lookup(key);
  if (!work && !known) {
    app.innerHTML = `${banner(true)}<p class="empty">We couldn't open that book. Check your connection or <a href="#/search">search again</a>.</p>`;
    return;
  }
  const book = {
    key,
    title: known?.title || work.title,
    authors: known?.authors?.length ? known.authors : work?.authors || [],
    year: known?.year ?? work?.year ?? null,
    coverId: known?.coverId ?? work?.coverId ?? null,
  };
  bookCache.set(key, book);
  setTitle(book.title);
  const e = store.entry(key);
  const paragraphs = (work?.description || '').split(/\n\s*\n/).filter((p) => p.trim());

  app.innerHTML = `
    ${banner(true)}
    <article class="book paper" data-key="${esc(key)}">
      <div class="book-side">
        <div class="book-cover">${coverHTML(book, 'L')}</div>
        <button type="button" class="btn ghost" data-action="change-cover">Change cover</button>
      </div>
      <dialog class="cover-dialog" aria-labelledby="cover-dialog-title">
        <header>
          <h2 id="cover-dialog-title">Choose a cover</h2>
          <button type="button" class="dialog-close" data-action="close-cover" aria-label="Close">×</button>
        </header>
        <p class="muted cover-hint">Pick a cover from another edition, or upload your own picture.</p>
        <div class="cover-options" id="cover-options"></div>
        <footer class="form-actions">
          <label class="btn gold" style="cursor:pointer">Upload your own<input type="file" accept="image/*" data-action="upload-cover" hidden></label>
          <button type="button" class="btn ghost" data-action="reset-cover">Use original cover</button>
        </footer>
      </dialog>
      <div class="book-main">
        <h1 class="book-title">${esc(book.title)}</h1>
        <p class="book-by">${book.authors.length ? `by <strong>${esc(authorLine(book))}</strong>` : 'Unknown author'}${book.year ? ` · ${book.year}` : ''}</p>
        <div class="book-actions" data-key="${esc(key)}" data-view="actions">${bookActionsHTML(book, e)}</div>
        <section class="log" data-key="${esc(key)}" data-view="log">${logHTML(book, e)}</section>
        ${paragraphs.length || work?.subjects?.length ? `
          <section class="about">
            <h2>About the book</h2>
            ${paragraphs.map((p) => `<p>${esc(p.trim())}</p>`).join('')}
            ${work?.subjects?.length ? `<div class="tags">${work.subjects.map((s) => `<a class="tag" href="#/search?q=${encodeURIComponent(s)}">${esc(s)}</a>`).join('')}</div>` : ''}
          </section>` : ''}
      </div>
    </article>`;
}

// ---------- profile ----------
const TABS = [
  { id: 'read', label: 'Read', filter: (e) => e.read },
  { id: 'reviews', label: 'Reviews', filter: (e) => e.read && e.review.trim() },
  { id: 'list', label: 'My List', filter: (e) => e.listed },
  { id: 'liked', label: 'Liked', filter: (e) => e.liked },
];

function diaryRow({ book, entry: e }, showReview) {
  return `
    <li class="diary-row paper" data-key="${esc(book.key)}">
      <a class="diary-cover" href="#/book/${encodeURIComponent(book.key)}" aria-label="${esc(book.title)}">${coverHTML(book, 'M')}</a>
      <div>
        <a class="diary-title" href="#/book/${encodeURIComponent(book.key)}">${esc(book.title)}</a>
        <p class="diary-sub">${esc(authorLine(book))}${book.year ? ` · ${book.year}` : ''}</p>
        <div class="diary-meta">
          ${e.rating ? starsHTML(e.rating, { size: 'sm light' }) : '<span>No rating</span>'}
          ${e.liked ? ICON.heartSmall : ''}
          ${!showReview && e.review.trim() ? '<span>Reviewed</span>' : ''}
        </div>
        ${showReview ? `<p class="diary-review">${esc(e.review)}</p>` : ''}
      </div>
      <span class="diary-date">${e.dateRead ? `Read ${formatDate(e.dateRead)}` : ''}</span>
    </li>`;
}

function profileHeadHTML(editing) {
  const p = store.profile();
  const s = store.stats();
  const initial = (p.name || 'M').trim().charAt(0).toUpperCase() || 'M';
  const body = editing
    ? `<form class="profile-form" data-form="profile">
        <label class="field">Name <input name="name" value="${esc(p.name)}" maxlength="40" required></label>
        <label class="field">Bio <textarea name="bio" maxlength="300" placeholder="A line or two about what you love to read">${esc(p.bio)}</textarea></label>
        <div class="photo-actions">
          <label class="btn ghost" style="cursor:pointer">${p.photo ? 'Change photo' : 'Add a photo'}<input type="file" accept="image/*" data-action="upload-avatar" hidden></label>
          ${p.photo ? '<button class="btn ghost" type="button" data-action="remove-avatar">Remove photo</button>' : ''}
        </div>
        <div class="form-actions">
          <button class="btn primary" type="submit">Save profile</button>
          <button class="btn ghost" type="button" data-action="cancel-profile">Cancel</button>
        </div>
      </form>`
    : `<div class="profile-id">
        <h1 class="profile-name">${esc(p.name || 'Reader')}</h1>
        <p class="profile-bio">${p.bio ? esc(p.bio) : 'No bio yet.'}</p>
        <div class="profile-actions">
          <button class="btn ghost" type="button" data-action="edit-profile">Edit profile</button>
          ${ageSelectHTML()}
        </div>
      </div>
      <div class="stats">
        <div class="stat"><b>${s.read}</b><span>Books read</span></div>
        <div class="stat"><b>${s.thisYear}</b><span>This year</span></div>
        <div class="stat"><b>${s.reviews}</b><span>Reviews</span></div>
      </div>`;
  const face = p.photo ? `<img src="${esc(p.photo)}" alt="">` : esc(initial);
  return `<label class="avatar${p.photo ? ' has-photo' : ''}" title="Change profile picture">
      ${face}
      <span class="avatar-edit" aria-hidden="true">${ICON.camera}</span>
      <input type="file" accept="image/*" data-action="upload-avatar" aria-label="Change profile picture" hidden>
    </label>${body}`;
}

// Sets which age band "Picked for you" draws from. Saved on change, no need to press Edit.
function ageSelectHTML() {
  const current = readerAge().id;
  const options = AGES.map((a) =>
    `<option value="${esc(a.id)}"${a.id === current ? ' selected' : ''}>Ages ${esc(a.label)}</option>`).join('');
  return `<label class="age-pick">Age for recommendations <select data-action="set-age">${options}</select></label>`;
}

function top5HTML() {
  const books = store.top5();
  return Array.from({ length: 5 }, (_, i) => {
    const b = books[i];
    if (!b) {
      return `<div class="slot"><span class="rank">${i + 1}</span><a class="slot-empty" href="#/search?add=top5"><div><span>+</span>Add a book</div></a></div>`;
    }
    cache([b]);
    return `
      <div class="slot" data-key="${esc(b.key)}">
        <span class="rank">${i + 1}</span>
        <div class="slot-controls">
          <button type="button" data-action="top5-left" aria-label="Move ${esc(b.title)} up" ${i === 0 ? 'disabled' : ''}>‹</button>
          <button type="button" data-action="top5-right" aria-label="Move ${esc(b.title)} down" ${i === books.length - 1 ? 'disabled' : ''}>›</button>
          <button type="button" data-action="top5-remove" aria-label="Remove ${esc(b.title)} from Top 5">×</button>
        </div>
        ${cardHTML(b, store.entry(b.key))}
      </div>`;
  }).join('');
}

function viewProfile(tabId, { editing = false } = {}) {
  const p = store.profile();
  setTitle(p.name ? `${p.name}'s profile` : 'Profile');
  const tab = TABS.find((t) => t.id === tabId) || TABS[0];
  const items = store.all(tab.filter);
  cache(items.map((x) => x.book));
  if (tab.id === 'read') items.sort((a, b) => (b.entry.dateRead || '').localeCompare(a.entry.dateRead || ''));

  let list;
  if (!items.length) {
    const hints = {
      read: 'Books you log as read show up here.',
      reviews: 'Write a review on any book page and it shows up here.',
      list: 'Press the My List clock on any book to save it for later.',
      liked: 'Press the heart on any book to like it.',
    };
    list = `<p class="empty">${hints[tab.id]} <a href="#/search">Find a book</a></p>`;
  } else if (tab.id === 'read' || tab.id === 'reviews') {
    list = `<ul class="diary">${items.map((x) => diaryRow(x, tab.id === 'reviews')).join('')}</ul>`;
  } else {
    list = `<div class="card-grid">${items.map((x) => cardHTML(x.book, x.entry)).join('')}</div>`;
  }

  app.innerHTML = `
    ${banner(true)}
    <section class="profile-head paper">${profileHeadHTML(editing)}</section>

    <section class="shelf" style="margin-top:36px">
      <h2 class="shelf-title small">Top 5</h2>
      <div class="top5">${top5HTML()}</div>
    </section>

    <section class="shelf">
      <nav class="tabs" aria-label="Your books">
        ${TABS.map((t) => `<a class="tab" href="#/profile?tab=${t.id}" ${t.id === tab.id ? 'aria-current="page"' : ''}>${t.label}<small>${store.all(t.filter).length}</small></a>`).join('')}
      </nav>
      ${list}
    </section>

    <section class="data-note paper">
      <span class="muted">Your library is saved in this browser. Download a backup to keep it safe or move it to another device.</span>
      <span class="form-actions">
        <button class="btn ghost" type="button" data-action="export">Download backup</button>
        <label class="btn ghost" style="cursor:pointer">Restore backup<input type="file" accept="application/json,.json" data-action="import" hidden></label>
      </span>
    </section>`;

  if (editing) app.querySelector('.profile-form input')?.focus();
}

// ---------- keeping the page in sync after a change ----------
function refresh(key, { log = false } = {}) {
  if (document.body.dataset.route === 'profile') {
    render({ keepScroll: true });
    return;
  }
  const book = lookup(key);
  const e = store.entry(key);
  document.querySelectorAll(`[data-view][data-key="${CSS.escape(key)}"]`).forEach((el) => {
    const view = el.dataset.view;
    if (view === 'card') el.querySelector('.card-panel').innerHTML = cardPanelInner(book, e);
    if (view === 'actions') el.innerHTML = bookActionsHTML(book, e);
    if (view === 'log' && log) {
      // Keep anything typed but not saved yet.
      const draft = el.querySelector('textarea')?.value;
      const unsaved = draft !== undefined && draft !== e.review && log !== 'saved';
      el.innerHTML = logHTML(book, e);
      if (unsaved) el.querySelector('textarea').value = draft;
    }
  });
}

// ---------- cover picker ----------
const coverOptionsCache = new Map(); // work key -> cover ids from its editions

async function openCoverPicker(key) {
  const dialog = app.querySelector('.cover-dialog');
  const grid = dialog.querySelector('#cover-options');
  const book = lookup(key);
  dialog.showModal();
  grid.innerHTML = '<p class="loading">Finding covers…</p>';

  let ids = coverOptionsCache.get(key);
  if (!ids) {
    let fromEditions = [];
    try {
      fromEditions = await api.getEditionCovers(key);
    } catch { /* fall back to the covers we already know */ }
    const fromWork = workCache.get(key)?.covers || [];
    ids = [...new Set([book.coverId, ...fromWork, ...fromEditions].filter((c) => c > 0))].slice(0, 60);
    if (fromEditions.length) coverOptionsCache.set(key, ids);
  }
  if (!dialog.open) return;

  const choice = store.coverChoice(key);
  const currentId = choice?.image ? null : choice?.coverId ?? book.coverId;
  grid.innerHTML = ids.length
    ? ids.map((id) => `
        <button type="button" class="cover-option${id === currentId ? ' is-current' : ''}" data-action="pick-cover" data-cover-id="${id}"
          aria-label="${id === currentId ? 'Current cover' : 'Use this cover'}">
          <img class="opt-img" src="${api.coverUrl(id, 'M')}" alt="" loading="lazy">
        </button>`).join('')
    : '<p class="empty">No other covers found for this book. You can upload your own.</p>';
}

function applyCover(key, choice, message) {
  if (!store.setCover(lookup(key), choice)) {
    toast('Not enough space to save that picture. Try a smaller one.');
    return;
  }
  app.querySelector('.cover-dialog')?.close();
  toast(message);
  render({ keepScroll: true });
}

// Shrink an uploaded picture so it fits comfortably in the browser's storage.
async function shrinkImage(file) {
  if (!file.type.startsWith('image/')) throw new Error('not an image');
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 500 / bitmap.width, 750 / bitmap.height);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  return canvas.toDataURL('image/jpeg', 0.85);
}

// Profile pictures: centre-cropped to a square and kept small so they fit in localStorage.
async function squareImage(file, size = 320) {
  if (!file.type.startsWith('image/')) throw new Error('not an image');
  const bitmap = await createImageBitmap(file);
  const side = Math.min(bitmap.width, bitmap.height);
  const out = Math.min(size, side);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = out;
  canvas.getContext('2d').drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, out, out);
  bitmap.close?.();
  return canvas.toDataURL('image/jpeg', 0.85);
}

// Redraw only the avatar (and the photo buttons when editing) so a half-typed name or bio isn't lost.
function refreshAvatar() {
  const head = app.querySelector('.profile-head');
  if (!head) return;
  const editing = !!head.querySelector('.profile-form');
  const tmp = document.createElement('div');
  tmp.innerHTML = profileHeadHTML(editing);
  head.querySelector('.avatar').replaceWith(tmp.querySelector('.avatar'));
  const photo = head.querySelector('.photo-actions');
  if (photo) photo.replaceWith(tmp.querySelector('.photo-actions'));
}

let toastTimer;
function toast(message) {
  const el = document.getElementById('toast');
  el.textContent = message;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2400);
}

// ---------- actions ----------
function setRating(key, rating) {
  const book = lookup(key);
  if (!book) return;
  const wasRead = store.entry(key).read;
  store.updateEntry(book, { rating });
  toast(rating ? `Rated ${book.title} ${ratingText(rating).replace(' out of 5', '/5')}` : 'Rating removed');
  if (rating && !wasRead) setTimeout(() => toast(`Logged ${book.title} as read`), 1200);
  refresh(key, { log: true });
}

function handleAction(action, el) {
  const key = el.closest('[data-key]')?.dataset.key;
  const book = key && lookup(key);

  switch (action) {
    case 'pick-genre': {
      const id = el.dataset.genre;
      if (id === (currentGenre()?.id || '')) return;
      saveGenre(id);
      document.querySelectorAll('[data-action="pick-genre"]').forEach((c) => c.setAttribute('aria-pressed', String(c.dataset.genre === id)));
      document.getElementById('picks').innerHTML = skeletons(6);
      loadPicks(renderToken, picksExclude);
      break;
    }
    case 'refresh-picks': {
      if (el.disabled) return;
      el.disabled = true;
      el.classList.add('is-busy');
      const grid = document.getElementById('picks');
      grid.innerHTML = skeletons(6);
      loadPicks(renderToken, picksExclude, { refresh: true }).finally(() => {
        el.disabled = false;
        el.classList.remove('is-busy');
      });
      break;
    }
    case 'toggle-read': {
      const e = store.entry(key);
      if (e.read && (e.rating || e.review.trim()) &&
          !confirm(`Unmark “${book.title}” as read? This also removes your rating and review.`)) return;
      store.updateEntry(book, { read: !e.read });
      toast(e.read ? 'Removed from your reads' : `Logged ${book.title} as read`);
      refresh(key, { log: true });
      break;
    }
    case 'toggle-like': {
      const e = store.entry(key);
      store.updateEntry(book, { liked: !e.liked });
      toast(e.liked ? 'Unliked' : `You liked ${book.title}`);
      refresh(key);
      break;
    }
    case 'toggle-list': {
      const e = store.entry(key);
      store.updateEntry(book, { listed: !e.listed });
      toast(e.listed ? 'Removed from My List' : 'Added to My List');
      refresh(key);
      break;
    }
    case 'toggle-top5':
    case 'pick-top5': {
      if (action === 'toggle-top5' && store.inTop5(key)) {
        store.removeTop5(key);
        toast('Removed from your Top 5');
        refresh(key);
        break;
      }
      const result = store.addTop5(book);
      if (result === 'full') {
        toast('Your Top 5 is full. Remove one on your profile first.');
        break;
      }
      toast(result === 'exists' ? 'Already in your Top 5' : `Added ${book.title} to your Top 5`);
      if (action === 'pick-top5') location.hash = '#/profile';
      else refresh(key);
      break;
    }
    case 'top5-left': store.moveTop5(key, -1); render({ keepScroll: true }); break;
    case 'top5-right': store.moveTop5(key, 1); render({ keepScroll: true }); break;
    case 'top5-remove': store.removeTop5(key); toast('Removed from your Top 5'); render({ keepScroll: true }); break;
    case 'clear-log': {
      if (!confirm(`Remove “${book.title}” from your reads? Your rating and review will be deleted.`)) return;
      store.updateEntry(book, { read: false });
      toast('Removed from your reads');
      refresh(key, { log: 'saved' });
      break;
    }
    case 'change-cover': openCoverPicker(key); break;
    case 'close-cover': el.closest('dialog')?.close(); break;
    case 'pick-cover': applyCover(key, { coverId: Number(el.dataset.coverId) }, 'Cover updated'); break;
    case 'reset-cover': applyCover(key, null, 'Back to the original cover'); break;
    case 'edit-profile': viewProfile(route().params.get('tab') || 'read', { editing: true }); break;
    case 'cancel-profile': render({ keepScroll: true }); break;
    case 'remove-avatar':
      store.setProfile({ photo: '' });
      refreshAvatar();
      toast('Profile picture removed');
      break;
    case 'export': {
      const blob = new Blob([store.exportJSON()], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `maes-library-backup-${store.today()}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      break;
    }
  }
}

document.addEventListener('click', (ev) => {
  // A click on the dimmed area around the cover picker closes it.
  if (ev.target instanceof HTMLDialogElement) {
    ev.target.close();
    return;
  }
  const el = ev.target.closest('[data-action]');
  if (el && el.tagName !== 'INPUT') {
    ev.preventDefault();
    handleAction(el.dataset.action, el);
    return;
  }
  const stars = ev.target.closest('.stars-input');
  if (stars) {
    const key = stars.closest('[data-key]')?.dataset.key;
    const picked = ratingAt(stars, ev.clientX);
    setRating(key, picked === Number(stars.dataset.rating) ? 0 : picked);
  }
});

// The age select, an uploaded cover, or a backup to restore.
document.addEventListener('change', async (ev) => {
  const input = ev.target;
  if (input.dataset?.action === 'set-age') {
    store.setProfile({ ageBand: input.value });
    toast(`Picks will now suit ages ${AGES.find((a) => a.id === input.value).label}`);
    return;
  }
  if (input.dataset?.action === 'upload-avatar' && input.files?.[0]) {
    try {
      const photo = await squareImage(input.files[0]);
      toast(store.setProfile({ photo }) ? 'Profile picture updated' : "Couldn't save that picture. Try a smaller one.");
      refreshAvatar();
    } catch {
      toast("Couldn't read that picture. Try a JPG or PNG.");
    } finally {
      input.value = '';
    }
    return;
  }
  if (input.dataset?.action === 'upload-cover' && input.files?.[0]) {
    const key = input.closest('[data-key]').dataset.key;
    try {
      applyCover(key, { image: await shrinkImage(input.files[0]) }, 'Cover updated');
    } catch {
      toast("Couldn't read that picture. Try a JPG or PNG.");
    } finally {
      input.value = '';
    }
    return;
  }
  if (input.dataset?.action !== 'import' || !input.files?.[0]) return;
  try {
    const text = await input.files[0].text();
    if (!confirm('Replace your current library with this backup?')) return;
    store.importJSON(text);
    toast('Backup restored');
    render({ keepScroll: true });
  } catch (err) {
    toast(err.message || "Couldn't read that file");
  } finally {
    input.value = '';
  }
});

document.addEventListener('submit', (ev) => {
  const form = ev.target.closest('form[data-form]');
  if (!form) return;
  ev.preventDefault();
  const data = new FormData(form);

  if (form.dataset.form === 'search') {
    const q = chosenQuery(form); // the guessed title, if there is one
    const add = data.get('add') ? '&add=top5' : '';
    if (!q) return form.querySelector('input').focus();
    rememberSearch(q);
    const next = `#/search?q=${encodeURIComponent(q)}${add}`;
    if (location.hash === next) render();
    else location.hash = next;
  }

  if (form.dataset.form === 'log') {
    const key = form.closest('[data-key]').dataset.key;
    const book = lookup(key);
    store.updateEntry(book, {
      read: true,
      dateRead: String(data.get('dateRead') || '') || store.today(),
      review: String(data.get('review') || '').trim(),
    });
    toast('Saved to your reads');
    refresh(key, { log: 'saved' });
  }

  if (form.dataset.form === 'profile') {
    store.setProfile({
      name: String(data.get('name') || '').trim() || 'Reader',
      bio: String(data.get('bio') || '').trim(),
    });
    toast('Profile saved');
    render({ keepScroll: true });
  }
});

// ---------- star rating: hover preview, half stars, keyboard ----------
function ratingAt(el, clientX) {
  const stars = [...el.querySelectorAll('.star')];
  for (let i = 0; i < stars.length; i++) {
    const r = stars[i].getBoundingClientRect();
    if (clientX <= r.right + 1) return i + (clientX < r.left + r.width / 2 ? 0.5 : 1);
  }
  return 5;
}

document.addEventListener('pointermove', (ev) => {
  const el = ev.target.closest?.('.stars-input');
  if (el && ev.pointerType === 'mouse') paintStars(el, ratingAt(el, ev.clientX));
});

document.addEventListener('pointerout', (ev) => {
  const el = ev.target.closest?.('.stars-input');
  if (el && !el.contains(ev.relatedTarget)) paintStars(el, Number(el.dataset.rating));
});

document.addEventListener('keydown', (ev) => {
  const el = ev.target.closest?.('.stars-input');
  if (!el) return;
  const current = Number(el.dataset.rating);
  const steps = { ArrowRight: 0.5, ArrowUp: 0.5, ArrowLeft: -0.5, ArrowDown: -0.5 };
  let next;
  if (ev.key in steps) next = Math.min(5, Math.max(0, current + steps[ev.key]));
  else if (ev.key === 'Home' || ev.key === 'Delete' || ev.key === 'Backspace') next = 0;
  else if (ev.key === 'End') next = 5;
  else if (/^[0-5]$/.test(ev.key)) next = Number(ev.key);
  else return;
  ev.preventDefault();
  if (next === current) return;
  const key = el.closest('[data-key]').dataset.key;
  setRating(key, next);
  // Keep keyboard focus on the re-rendered stars.
  document.querySelector(`[data-key="${CSS.escape(key)}"] .stars-input`)?.focus();
});

// Covers that fail to load fall back to the typeset cover underneath.
document.addEventListener('error', (ev) => {
  if (!(ev.target instanceof HTMLImageElement)) return;
  if (ev.target.classList.contains('cover-img')) ev.target.remove();
  if (ev.target.classList.contains('opt-img')) ev.target.closest('.cover-option')?.remove();
}, true);

window.addEventListener('hashchange', () => render());
// Search guesses start from the reader's own books and every book shown this visit.
initTypeahead({ books: () => [...store.top5(), ...store.all().map((x) => x.book), ...bookCache.values()] });
render();
