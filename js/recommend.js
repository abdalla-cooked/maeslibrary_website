// "Picked for you": books suggested from what the reader has read, liked, rated, listed and put in their Top 5.
import * as api from './api.js';
import * as store from './store.js';

const CACHE_KEY = 'maeslibrary.picks.v3';
const MAX_AGE = 12 * 60 * 60 * 1000; // refresh at most twice a day unless the profile changes
const MAX_PICKS = 12;

// Subjects too broad (or too technical) to say anything about taste.
const GENERIC = /^(fiction|general|accessible book|protected daisy|in library|large type|lending library|open library|reading level|nyt:|new york times|award|literature|english literature|american literature|novels?|juvenile|ficci|roman|textbooks?|study guides|criticism|history and criticism|classic literature|translations|english fiction|american fiction|readers|long now|internet archive|staff picks|fiction in english|open_syllabus|series:)/i;

// Only suggest titles written in Latin script (skips e.g. a Russian-titled edition of Anna Karenina).
const latinTitle = (t) => /^[\p{Script=Latin}\p{N}\p{P}\p{S}\s]+$/u.test(String(t || ''));

const normTitle = (t) => String(t || '').toLowerCase().replace(/^(the|a|an) /, '').replace(/[^a-z0-9]/g, '');

// Picks should suit a 12-year-old (roughly PG-13). Open Library has no age ratings, so this is
// best effort: only juvenile-fiction books are fetched, then anything tagged or known as adult is dropped.
// Not a plain /sex/ test: that would also catch subjects like "Homosexuality".
const MATURE = /(^|\W)(dating & sex|sexual content|erotica?|rape|pornograph\w*|prostitut\w*|readers \(adult\)|adult fiction|new adult)(?=\W|$)/i;
const ADULT_AUTHORS = new Set(['sarah j. maas', 'colleen hoover', 'michael crichton', 'stephen king', 'gillian flynn', 'jay anson', 'nelson demille']);
const ADULT_TITLES = new Set(['The Catcher in the Rye', 'A Court of Thorns and Roses'].map(normTitle));

const ageAppropriate = (book) =>
  !ADULT_TITLES.has(normTitle(book.title)) &&
  !book.authors.some((a) => ADULT_AUTHORS.has(a.toLowerCase())) &&
  !(book.subjects || []).some((s) => MATURE.test(s));

// Readable for her: skip books with no English edition (Open Library lists every edition's language).
const inEnglish = (book) => !book.languages?.length || book.languages.includes('eng');

// Used to top up the shelf when the reader's own subjects don't give enough picks.
const FALLBACK = { subject: 'Juvenile fiction' };

// The books that best describe the reader, strongest signal first.
function seeds() {
  const scores = new Map();
  const add = (book, points) => {
    const prev = scores.get(book.key);
    scores.set(book.key, { book, score: (prev?.score || 0) + points });
  };
  store.top5().forEach((b) => add(b, 6));
  store.all((e) => e.read || e.liked || e.listed).forEach(({ book, entry: e }) => {
    let points = 0;
    if (e.liked) points += 3;
    if (e.rating >= 4) points += 3;
    else if (e.rating >= 3) points += 1;
    else if (e.rating > 0) points -= 4; // books they didn't enjoy shouldn't drive suggestions
    if (e.read) points += 1;
    if (e.listed) points += 1;
    add(book, points);
  });
  return [...scores.values()].filter((s) => s.score > 0).sort((a, b) => b.score - a.score).slice(0, 6);
}

export const hasTaste = () => seeds().length > 0;

function readCache(sig) {
  try {
    const c = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
    if (c && c.sig === sig && Date.now() - c.at < MAX_AGE) return c;
  } catch { /* ignore a broken cache */ }
  return null;
}

// Returns { books, because } where `because` lists the titles the picks are based on.
export async function picks({ exclude = [] } = {}) {
  const top = seeds();
  if (!top.length) return { books: [], because: [] };
  const sig = top.map((s) => `${s.book.key}:${s.score}`).join('|');
  const cached = readCache(sig);
  if (cached) return cached;

  // Gather each seed's most specific subjects plus its authors.
  const works = await Promise.allSettled(top.map((s) => api.getWork(s.book.key)));
  const queries = [];
  top.forEach((s, i) => {
    const subjects = (works[i].status === 'fulfilled' ? works[i].value.subjects : [])
      .filter((sub) => sub.length < 40 && !GENERIC.test(sub))
      .slice(0, 2);
    subjects.forEach((subject) => queries.push({ params: { subject }, weight: s.score }));
    (s.book.authors || []).slice(0, 1).forEach((author) => queries.push({ params: { author }, weight: s.score / 2 }));
  });

  const fetchAll = (qs) => Promise.allSettled(qs.map((q) => api.discover(q.params, { limit: 20, kidSafe: true })));

  // Skip anything the reader already has, duplicate editions of the same title, and anything not age-appropriate.
  const known = new Set([...exclude, ...store.all().map((x) => x.book.key), ...store.top5().map((b) => b.key)]);
  const knownTitles = new Set([...store.all().map((x) => normTitle(x.book.title)), ...store.top5().map((b) => normTitle(b.title))]);
  const candidates = new Map();
  const collect = (qs, results) =>
    results.forEach((r, qi) => {
      if (r.status !== 'fulfilled') return;
      r.value.forEach((book, rank) => {
        if (known.has(book.key) || knownTitles.has(normTitle(book.title)) || !latinTitle(book.title) || !inEnglish(book) || !ageAppropriate(book)) return;
        const { subjects, languages, ...plain } = book; // only needed for the checks above; keep the cache small
        const c = candidates.get(book.key) || { book: plain, score: 0 };
        c.score += qs[qi].weight * (1 - rank / 40); // higher in a list counts a bit more
        candidates.set(book.key, c);
      });
    });

  // Best first, at most two books per author and one per title, so the shelf stays varied.
  const choose = () => {
    const perAuthor = new Map();
    const titles = new Set();
    const chosen = [];
    for (const { book } of [...candidates.values()].sort((a, b) => b.score - a.score)) {
      const author = (book.authors[0] || '').toLowerCase();
      const title = normTitle(book.title);
      if (titles.has(title) || (perAuthor.get(author) || 0) >= 2) continue;
      titles.add(title);
      perAuthor.set(author, (perAuthor.get(author) || 0) + 1);
      chosen.push(book);
      if (chosen.length >= MAX_PICKS) break;
    }
    return chosen;
  };

  collect(queries, await fetchAll(queries));
  let books = choose();
  if (books.length < MAX_PICKS) {
    // Weight 0.01 keeps these below every personalised pick.
    const extra = [{ params: FALLBACK, weight: 0.01 }];
    collect(extra, await fetchAll(extra));
    books = choose();
  }

  const result = { sig, at: Date.now(), books, because: top.slice(0, 3).map((s) => s.book.title) };
  if (books.length) localStorage.setItem(CACHE_KEY, JSON.stringify(result));
  return result;
}
