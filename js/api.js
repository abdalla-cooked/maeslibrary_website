// Book data comes from Open Library (https://openlibrary.org/developers/api).
// It's free and needs no API key.

const OL = 'https://openlibrary.org';
const SEARCH_FIELDS = 'key,title,author_name,first_publish_year,cover_i';

export function coverUrl(coverId, size = 'M') {
  return coverId ? `https://covers.openlibrary.org/b/id/${coverId}-${size}.jpg?default=false` : null;
}

function workKey(key) {
  return String(key || '').replace(/^\/works\//, '');
}

function toBook(doc) {
  return {
    key: workKey(doc.key),
    title: doc.title || 'Untitled',
    authors: (doc.author_name || []).slice(0, 3),
    year: doc.first_publish_year || null,
    coverId: doc.cover_i || null,
  };
}

const TIMEOUT_MS = 20000; // give up on a stalled request so the page never waits forever

function withTimeout(signal) {
  if (typeof AbortSignal.timeout !== 'function') return signal;
  const timeout = AbortSignal.timeout(TIMEOUT_MS);
  if (!signal) return timeout;
  return typeof AbortSignal.any === 'function' ? AbortSignal.any([signal, timeout]) : signal;
}

async function getJSON(url, signal) {
  const res = await fetch(url, { signal: withTimeout(signal), headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`The library catalog answered ${res.status}`);
  return res.json();
}

export async function searchBooks(query, { limit = 30, signal } = {}) {
  const url = `${OL}/search.json?q=${encodeURIComponent(query)}&fields=${SEARCH_FIELDS}&limit=${limit}`;
  const data = await getJSON(url, signal);
  const seen = new Set();
  return (data.docs || [])
    .filter((d) => d.key && d.key.startsWith('/works/'))
    .map(toBook)
    .filter((b) => (seen.has(b.key) ? false : seen.add(b.key)));
}

// Title guesses for the search bar while someone types. Every word must appear in the title,
// and the last word may be unfinished ("harry pott" finds Harry Potter). Most-read books come first.
export async function suggestTitles(text, { limit = 8, signal } = {}) {
  const words = String(text).toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
  if (!words.length) return [];
  const last = words.length - 1;
  const q = words.map((w, i) => `title:${w}${i === last ? '*' : ''}`).join(' AND ');
  const qs = new URLSearchParams({ q, fields: SEARCH_FIELDS, limit: String(limit), sort: 'readinglog' });
  const data = await getJSON(`${OL}/search.json?${qs}`, signal);
  return (data.docs || []).filter((d) => d.key?.startsWith('/works/')).map(toBook);
}

// Popular books matching a subject or author, for the "Picked for you" shelf.
// With `kidSafe`, only books Open Library files under juvenile fiction are returned,
// and each book carries its `subjects` (to screen out mature content) and `languages`.
// `q` narrows a kid-safe search further, e.g. to an age band (defaults to all juvenile fiction).
// `sort` is Open Library's sort order: 'readinglog' (most shelved) or 'rating' (highest rated).
// With `ratings`, each book also carries its reader rating (`rating`, out of 5) and `ratingCount`.
export async function discover(params, { limit = 20, kidSafe = false, q = 'subject_key:juvenile_fiction', sort = 'readinglog', ratings = false } = {}) {
  let fields = kidSafe ? `${SEARCH_FIELDS},subject,language` : SEARCH_FIELDS;
  if (ratings) fields += ',ratings_average,ratings_count';
  const qs = new URLSearchParams({ ...params, fields, limit: String(limit), sort });
  if (kidSafe) qs.set('q', q);
  const data = await getJSON(`${OL}/search.json?${qs}`);
  return (data.docs || [])
    .filter((d) => d.key?.startsWith('/works/') && d.cover_i)
    .map((d) => {
      const book = kidSafe ? { ...toBook(d), subjects: d.subject || [], languages: d.language || [] } : toBook(d);
      if (ratings) Object.assign(book, { rating: d.ratings_average || 0, ratingCount: d.ratings_count || 0 });
      return book;
    });
}

// Find one specific book by title and author, preferring an edition with a cover.
export async function findBook(title, author) {
  const url = `${OL}/search.json?title=${encodeURIComponent(title)}&author=${encodeURIComponent(author)}&fields=${SEARCH_FIELDS}&limit=5`;
  const data = await getJSON(url);
  const docs = (data.docs || []).filter((d) => d.key);
  const best = docs.find((d) => d.cover_i) || docs[0];
  if (!best) throw new Error(`No match for ${title}`);
  return toBook(best);
}

function cleanDescription(raw) {
  let text = typeof raw === 'string' ? raw : raw?.value || '';
  text = text.split(/\r?\n-{4,}/)[0]; // drop the "----- Also contained in:" footer
  text = text.replace(/\[([^\]]+)\]\[\d+\]/g, '$1'); // [label][1] -> label
  text = text.replace(/\[([^\]]+)\]\((https?:[^)]+)\)/g, '$1'); // [label](url) -> label
  text = text.replace(/^\s*\[\d+\]:\s*\S+\s*$/gm, ''); // link reference lines
  text = text.replace(/\(\s*\[?source\]?\s*\)/gi, '');
  return text.trim();
}

// Cover ids from the book's editions, for the cover picker.
export async function getEditionCovers(key, { limit = 150 } = {}) {
  const data = await getJSON(`${OL}/works/${encodeURIComponent(key)}/editions.json?limit=${limit}`);
  return (data.entries || []).flatMap((e) => (e.covers || []).filter((c) => c > 0).slice(0, 1));
}

export async function getWork(key, { signal } = {}) {
  const work = await getJSON(`${OL}/works/${encodeURIComponent(key)}.json`, signal);
  const authorKeys = (work.authors || [])
    .map((a) => a?.author?.key)
    .filter(Boolean)
    .slice(0, 3);
  const authors = (
    await Promise.all(
      authorKeys.map((k) =>
        getJSON(`${OL}${k}.json`, signal)
          .then((a) => a.name)
          .catch(() => null)
      )
    )
  ).filter(Boolean);
  const year = String(work.first_publish_date || '').match(/\d{4}/)?.[0];
  return {
    key: workKey(work.key) || key,
    title: work.title || 'Untitled',
    authors,
    year: year ? Number(year) : null,
    coverId: (work.covers || []).find((c) => c > 0) || null,
    covers: (work.covers || []).filter((c) => c > 0),
    description: cleanDescription(work.description),
    subjects: (work.subjects || []).slice(0, 10),
  };
}
