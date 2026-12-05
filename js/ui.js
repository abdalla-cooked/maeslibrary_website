import { coverUrl } from './api.js';
import { coverChoice } from './store.js';

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ESCAPES[c]);

export const ICON = {
  camera: `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M9.2 4.5 7.8 6.5H5A2.5 2.5 0 0 0 2.5 9v8.5A2.5 2.5 0 0 0 5 20h14a2.5 2.5 0 0 0 2.5-2.5V9A2.5 2.5 0 0 0 19 6.5h-2.8l-1.4-2Z"/><circle cx="12" cy="13" r="3.6" fill="none" stroke="#fff" stroke-width="1.8"/></svg>`,
  eye: `<svg viewBox="0 0 24 24" aria-hidden="true"><path class="fillable" d="M1.6 12S5.6 4.8 12 4.8 22.4 12 22.4 12 18.4 19.2 12 19.2 1.6 12 1.6 12Z" style="fill:none"/><circle cx="12" cy="12" r="3.6" fill="currentColor"/></svg>`,
  heart: `<svg viewBox="0 0 24 24" aria-hidden="true"><path class="fillable" d="M12 20.6s-7.4-4.5-9.5-9.1C1 8 3.1 4.4 6.6 4.4c2.1 0 3.9 1.3 5.4 3.3 1.5-2 3.3-3.3 5.4-3.3 3.5 0 5.6 3.6 4.1 7.1-2.1 4.6-9.5 9.1-9.5 9.1Z"/></svg>`,
  clock: `<svg viewBox="0 0 24 24" aria-hidden="true"><circle class="fillable" cx="11" cy="11" r="8.2" style="fill:none"/><path d="M11 6.5V11l3 2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="18.5" cy="18.5" r="4.6" fill="currentColor"/><path d="M18.5 16.4v4.2M16.4 18.5h4.2" stroke="#2e3846" stroke-width="1.8" stroke-linecap="round"/></svg>`,
  search: `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M15.4 15.4 21 21" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>`,
  refresh: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.34-5.66" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><path d="M20.5 3.5v5h-5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  heartSmall: `<svg class="heart" viewBox="0 0 24 24" aria-label="Liked" role="img"><path fill="currentColor" d="M12 20.6s-7.4-4.5-9.5-9.1C1 8 3.1 4.4 6.6 4.4c2.1 0 3.9 1.3 5.4 3.3 1.5-2 3.3-3.3 5.4-3.3 3.5 0 5.6 3.6 4.1 7.1-2.1 4.6-9.5 9.1-9.5 9.1Z"/></svg>`,
};

export const authorLine = (book) => (book.authors || []).join(', ');

export function formatRating(r) {
  return Number.isInteger(r) ? String(r) : r.toFixed(1);
}

export function formatDate(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

// The cover the reader picked for this book, if any, otherwise Open Library's default.
export function bookCoverUrl(book, size = 'M') {
  const choice = coverChoice(book.key);
  return choice?.image || coverUrl(choice?.coverId ?? book.coverId, size);
}

// Cover image with a typeset fallback underneath; app.js removes images that fail to load.
export function coverHTML(book, size = 'M') {
  const url = bookCoverUrl(book, size);
  return `<div class="cover">
    <div class="cover-fallback"><span class="cf-title">${esc(book.title)}</span><span class="cf-author">${esc(authorLine(book))}</span></div>
    ${url ? `<img class="cover-img" src="${url}" alt="Cover of ${esc(book.title)}" loading="lazy" decoding="async">` : ''}
  </div>`;
}

function starFills(rating) {
  return [1, 2, 3, 4, 5]
    .map((i) => {
      const fill = Math.max(0, Math.min(1, rating - (i - 1))) * 100;
      return `<span class="star"><span class="star-fill" style="width:${fill}%"></span></span>`;
    })
    .join('');
}

export function ratingText(rating) {
  return rating ? `${formatRating(rating)} out of 5 stars` : 'Not rated';
}

export function starsHTML(rating, { interactive = false, size = '', title = '' } = {}) {
  const cls = `stars ${size}`.trim();
  if (!interactive) return `<span class="${cls}" role="img" aria-label="${ratingText(rating)}">${starFills(rating)}</span>`;
  return `<span class="${cls} stars-input" role="slider" tabindex="0" data-rating="${rating}"
    aria-label="Rate ${esc(title)}" aria-valuemin="0" aria-valuemax="5" aria-valuenow="${rating}"
    aria-valuetext="${ratingText(rating)}" title="Click a star to rate. Click the left half for a half star.">${starFills(rating)}</span>`;
}

// Show a rating on an existing stars element without re-rendering it (used for hover previews).
export function paintStars(el, rating) {
  el.querySelectorAll('.star-fill').forEach((fill, i) => {
    fill.style.width = `${Math.max(0, Math.min(1, rating - i)) * 100}%`;
  });
}

function actButton(action, on, icon, label, cls, title) {
  return `<button type="button" class="act ${cls}${on ? ' is-on' : ''}" data-action="${action}" aria-pressed="${on}" title="${esc(title)}">${icon}<span>${label}</span></button>`;
}

export function statusButtons(book, e) {
  return [
    actButton('toggle-read', e.read, ICON.eye, 'Read', 'act-read', e.read ? 'Read. Click to unmark' : 'Mark as read'),
    actButton('toggle-like', e.liked, ICON.heart, 'Liked', 'act-like', e.liked ? 'Liked. Click to unlike' : 'Like'),
    actButton('toggle-list', e.listed, ICON.clock, 'My List', 'act-list', e.listed ? 'On My List. Click to remove' : 'Add to My List'),
  ].join('');
}

// The dark status panel at the bottom of a card; re-rendered on its own so the cover doesn't flicker.
export function cardPanelInner(book, e) {
  return `
      <div class="card-actions">${statusButtons(book, e)}</div>
      <div class="card-rating"><span class="act-label">Rated</span>${starsHTML(e.rating, { interactive: true, title: book.title })}</div>`;
}

export function cardInner(book, e, { pick = false } = {}) {
  return `
    <a class="card-cover" href="#/book/${encodeURIComponent(book.key)}" title="${esc(book.title)}${book.authors?.length ? ` by ${esc(authorLine(book))}` : ''}">${coverHTML(book, 'L')}</a>
    ${pick ? `<button type="button" class="pick-btn" data-action="pick-top5">+ Top 5</button>` : ''}
    <div class="card-panel">${cardPanelInner(book, e)}</div>`;
}

export function cardHTML(book, e, opts = {}) {
  return `<article class="card" data-key="${esc(book.key)}" data-view="card"${opts.pick ? ' data-pick="1"' : ''}>${cardInner(book, e, opts)}</article>`;
}

export const skeletons = (n) => Array.from({ length: n }, () => '<div class="card skeleton" aria-hidden="true"></div>').join('');
