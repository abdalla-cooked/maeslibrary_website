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

// Content limits. Open Library has no age ratings, so this is best effort: each age band fetches
// books meant for that age, then anything tagged or known as too old for the reader is dropped.
// The READER's band always sets the limit, even for books borrowed from the band above.
// Not a plain /sex/ test: that would also catch subjects like "Homosexuality".
const MATURE = /(^|\W)(dating & sex|sexual content|erotica?|rape|pornograph\w*|prostitut\w*|readers \(adult\)|adult fiction|new adult)(?=\W|$)/i;
const ADULT_AUTHORS = new Set(['sarah j. maas', 'colleen hoover', 'michael crichton', 'stephen king', 'gillian flynn', 'jay anson', 'nelson demille']);
const ADULT_TITLES = new Set(['The Catcher in the Rye', 'A Court of Thorns and Roses'].map(normTitle));
// Teen themes that don't belong in picks for under-12s.
const TEEN_THEMES = /(^|\W)(young adult|teen\w*|dating|romance|love stories|first loves?|suicide|self-harm|drugs?|drug abuse|alcohol\w*)(?=\W|$)/i;
// Explicit content, still left out for 16–20.
const EXPLICIT = /(^|\W)(sexual content|erotica?|erotic\w*|rape|pornograph\w*|dark romance)(?=\W|$)/i;
// Frightening or violent themes kept away from the youngest bands (0–8), on top of their limit.
// Short books such as Poe's "The Tell-Tale Heart" otherwise slip into the picture-book page range.
// Ghosts stay allowed so the "Spooky" genre isn't empty for them.
const YOUNG_AVOID = /(^|\W)(horror\w*|terror\w*|murder\w*|homicide|crimes?|criminals?|vampires?|violence|violent|wars?|killings?|serial killers?)(?=\W|$)/i;

const tagged = (book, re) => (book.subjects || []).some((s) => re.test(s));
const pg13 = (book) =>
  !ADULT_TITLES.has(normTitle(book.title)) &&
  !book.authors.some((a) => ADULT_AUTHORS.has(a.toLowerCase())) &&
  !tagged(book, MATURE);
const LIMITS = {
  child: (book) => pg13(book) && !tagged(book, TEEN_THEMES),
  teen: pg13,
  older: (book) => !tagged(book, EXPLICIT),
  adult: () => true,
};
// The full content check for a reader's band: its limit, plus YOUNG_AVOID for the young bands.
const allowedFor = (age) => (book) => LIMITS[age.limit](book) && !(age.young && tagged(book, YOUNG_AVOID));

// Readable for her: skip books with no English edition (Open Library lists every edition's language).
const inEnglish = (book) => !book.languages?.length || book.languages.includes('eng');

// Age bands, four years each, set on the profile. Open Library has no age field and its age
// subjects are unreliable (Harry Potter is tagged "Board books"), so the younger bands go by the
// median page count of a book's editions: picture books are short, early readers a little longer,
// middle grade longer still. `fallback` tops up the shelf when the reader's own subjects run dry.
const KIDS_FALLBACK = { subject: 'Juvenile fiction' };
export const AGES = [
  { id: '0-4', label: '0–4', limit: 'child', young: true, fallback: KIDS_FALLBACK, q: 'subject_key:juvenile_fiction number_of_pages_median:[1 TO 36]' },
  { id: '4-8', label: '4–8', limit: 'child', young: true, fallback: KIDS_FALLBACK, q: 'subject_key:juvenile_fiction number_of_pages_median:[37 TO 128]' },
  { id: '8-12', label: '8–12', limit: 'child', fallback: KIDS_FALLBACK, q: 'subject_key:juvenile_fiction number_of_pages_median:[100 TO 400] -subject_key:young_adult_fiction' },
  // `topQ` narrows the top-rated "Suggested" search: rated lists of all juvenile fiction are led by picture books.
  { id: '12-16', label: '12–16', limit: 'teen', fallback: KIDS_FALLBACK, q: 'subject_key:juvenile_fiction', topQ: 'subject_key:juvenile_fiction number_of_pages_median:[150 TO *]' },
  { id: '16-20', label: '16–20', limit: 'older', fallback: { subject: 'Young adult fiction' }, q: 'subject_key:young_adult_fiction' },
  { id: '20+', label: '20+', limit: 'adult', fallback: { subject: 'Fiction' }, q: 'subject_key:fiction -subject_key:juvenile_fiction' },
];
// Readers who haven't set an age get 12–16, which is how the shelf worked before ages existed.
export const DEFAULT_AGE = '12-16';
export const ageById = (id) => AGES.find((a) => a.id === id) || AGES.find((a) => a.id === DEFAULT_AGE);
export const readerAge = () => ageById(store.profile().ageBand);
// The bands just below and above, which lend a few picks so each band shades into the next.
const neighbours = (age) => {
  const i = AGES.indexOf(age);
  return [AGES[i - 1], AGES[i + 1]].filter(Boolean);
};
const NEAR_PICKS = 3; // of the 12, how many come from the neighbouring bands

// Genres for the chip row. Open Library subjects are noisy, so each genre maps to a few
// hand-picked subjects that return sensible books.
export const GENRES = [
  { id: 'fantasy', label: 'Fantasy', subjects: ['Fantasy', 'Magic'] },
  { id: 'adventure', label: 'Adventure', subjects: ['Adventure and adventurers', 'Survival'] },
  { id: 'mystery', label: 'Mystery', subjects: ['Mystery and detective stories'] },
  { id: 'scifi', label: 'Science fiction', subjects: ['Science fiction', 'Dystopias'] },
  { id: 'historical', label: 'Historical', subjects: ['Historical fiction'] },
  { id: 'romance', label: 'Romance', subjects: ['Romance', 'Love'], notFor: 'child' },
  { id: 'funny', label: 'Funny', subjects: ['Humorous stories'] },
  { id: 'spooky', label: 'Spooky', subjects: ['Ghosts', 'Horror'] },
  { id: 'graphic', label: 'Graphic novels', subjects: ['Graphic novels'] },
  { id: 'animals', label: 'Animals', subjects: ['Animals'] },
];
const GENRE_KEY = 'maeslibrary.genre';
export const genreById = (id) => GENRES.find((g) => g.id === id) || null;
// The genres offered to this reader (no romance under 12).
export const genresFor = (age = readerAge()) => GENRES.filter((g) => g.notFor !== age.limit);
export const savedGenre = () => {
  const id = localStorage.getItem(GENRE_KEY);
  return genresFor().some((g) => g.id === id) ? id : '';
};
export const saveGenre = (id) => (id ? localStorage.setItem(GENRE_KEY, id) : localStorage.removeItem(GENRE_KEY));
const inGenre = (genre, book) => {
  const wanted = new Set(genre.subjects.map((s) => s.toLowerCase()));
  return (book.subjects || []).some((s) => wanted.has(s.toLowerCase()));
};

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

// Each age and genre keeps its own cache, so switching chips back and forth is instant.
// The default (ages 12–16, all genres) keeps the original key.
const cacheKey = (age, genre) =>
  age.id === DEFAULT_AGE && !genre ? CACHE_KEY : `${CACHE_KEY}.${age.id}.${genre?.id || 'all'}`;

function readCache(key, sig) {
  try {
    const c = JSON.parse(localStorage.getItem(key) || 'null');
    if (c && c.sig === sig && Date.now() - c.at < MAX_AGE) return c;
  } catch { /* ignore a broken cache */ }
  return null;
}

// Catalog answers already fetched on this page, so refreshing the shelf doesn't refetch them.
const fetched = new Map();
function discoverOnce(params, limit, q) {
  const id = JSON.stringify([params, limit, q]);
  if (!fetched.has(id)) {
    const p = api.discover(params, { limit, kidSafe: true, q });
    p.catch(() => fetched.delete(id)); // let a failed request be retried next time
    fetched.set(id, p);
  }
  return fetched.get(id);
}
const works = new Map();
function getWorkOnce(key) {
  if (!works.has(key)) {
    const p = api.getWork(key);
    p.catch(() => works.delete(key));
    works.set(key, p);
  }
  return works.get(key);
}
const MAX_SHOWN = 150; // how many past picks a refresh remembers to avoid repeating

// Returns { books, because, age } where `because` lists the titles the picks are based on.
// With `refresh`, the cache is skipped and a different set is chosen, avoiding books already shown.
// With `genre` (an id from GENRES), only books in that genre are picked, still leaning on the reader's taste.
// Most picks come from the reader's age band; a few come from the bands either side.
export async function picks({ exclude = [], refresh = false, genre: genreId = '' } = {}) {
  const top = seeds();
  const age = readerAge();
  if (!top.length) return { books: [], because: [], age };
  const genre = genresFor(age).find((g) => g.id === genreId) || null;
  const key = cacheKey(age, genre);
  const sig = top.map((s) => `${s.book.key}:${s.score}`).join('|');
  if (!refresh) {
    const cached = readCache(key, sig);
    if (cached) return { ...cached, age };
  }
  let shown = [];
  if (refresh) {
    try {
      const prev = JSON.parse(localStorage.getItem(key) || 'null');
      if (prev?.sig === sig) shown = [...(prev.shown || []), ...prev.books.map((b) => b.key)].slice(-MAX_SHOWN);
    } catch { /* ignore a broken cache */ }
  }

  // Gather each seed's most specific subjects plus its authors.
  const works = await Promise.allSettled(top.map((s) => getWorkOnce(s.book.key)));
  const personal = [];
  const taste = new Set(); // the reader's specific subjects, used to rank genre books
  top.forEach((s, i) => {
    const all = (works[i].status === 'fulfilled' ? works[i].value.subjects : [])
      .filter((sub) => sub.length < 40 && !GENERIC.test(sub));
    all.slice(0, 12).forEach((sub) => taste.add(sub.toLowerCase()));
    all.slice(0, 2).forEach((subject) => personal.push({ params: { subject }, weight: s.score }));
    (s.book.authors || []).slice(0, 1).forEach((author) => personal.push({ params: { author }, weight: s.score / 2 }));
  });
  const overlap = (b) => Math.min(6, (b.subjects || []).filter((s) => taste.has(s.toLowerCase())).length) * 0.3;
  const genreQueries = (pages) => genre.subjects.flatMap((subject) =>
    pages.map((page) => ({ params: { subject, page }, weight: 1, limit: 40 })));

  // Skip anything the reader already has, duplicate editions of the same title, and anything over the reader's limit.
  const known = new Set([...exclude, ...store.all().map((x) => x.book.key), ...store.top5().map((b) => b.key)]);
  const knownTitles = new Set([...store.all().map((x) => normTitle(x.book.title)), ...store.top5().map((b) => normTitle(b.title))]);
  const allowed = allowedFor(age);

  // Fetches queries for one band and scores the results into `pool`.
  let reached = false; // stays false if every lookup failed (catalog down or offline)
  const gather = async (band, pool, qs, { keep = () => true, bonus = () => 0 } = {}) => {
    const results = await Promise.allSettled(qs.map((q) => discoverOnce(q.params, q.limit || 20, band.q)));
    results.forEach((r, qi) => {
      if (r.status !== 'fulfilled') return;
      reached = true;
      r.value.forEach((book, rank) => {
        if (known.has(book.key) || knownTitles.has(normTitle(book.title)) || !latinTitle(book.title) || !inEnglish(book) || !allowed(book) || !keep(book)) return;
        const extra = bonus(book);
        const { subjects, languages, ...plain } = book; // only needed for the checks above; keep the cache small
        const c = pool.get(book.key) || { book: plain, score: 0 };
        c.score += qs[qi].weight * (1 - rank / (qs[qi].limit || 40)) + extra; // higher in a list counts a bit more
        pool.set(book.key, c);
      });
    });
  };

  const own = new Map();
  const near = new Map();
  const nearBands = neighbours(age);
  // Weight 0.01 keeps fallback books below every personalised pick.
  const fallback = (band) => [{ params: band.fallback, weight: 0.01 }];
  if (genre) {
    // The reader's own searches, kept only where they fit the genre, rank first;
    // then the genre's own subjects (two pages each, for variety on "New picks"), nudged up by shared taste.
    await Promise.all([
      gather(age, own, personal, { keep: (b) => inGenre(genre, b) }),
      gather(age, own, genreQueries([1, 2]), { bonus: overlap }),
      ...nearBands.map((band) => gather(band, near, genreQueries([1]), { bonus: overlap })),
    ]);
  } else {
    await Promise.all([
      gather(age, own, personal),
      ...nearBands.map((band) => gather(band, near, [...personal.slice(0, 4), ...fallback(band)])),
    ]);
  }

  // A refresh shuffles the order a little so the next-best books don't always come in the same order.
  const jitter = new Map();
  const rankScore = (c) => {
    if (!refresh) return c.score;
    if (!jitter.has(c.book.key)) jitter.set(c.book.key, 0.6 + Math.random() * 0.8);
    return c.score * jitter.get(c.book.key);
  };

  // Best first, at most two books per author and one per title, so the shelf stays varied.
  // The own band fills most of the shelf; the neighbours' best are slotted in every fourth place.
  const choose = (skip) => {
    const perAuthor = new Map();
    const titles = new Set();
    const take = (pool, limit) => {
      const chosen = [];
      for (const { book } of [...pool.values()].sort((a, b) => rankScore(b) - rankScore(a))) {
        if (chosen.length >= limit) break;
        if (skip.has(book.key)) continue;
        const author = (book.authors[0] || '').toLowerCase();
        const title = normTitle(book.title);
        if (titles.has(title) || (perAuthor.get(author) || 0) >= 2) continue;
        titles.add(title);
        perAuthor.set(author, (perAuthor.get(author) || 0) + 1);
        chosen.push(book);
      }
      return chosen;
    };
    const ownBooks = take(own, MAX_PICKS - NEAR_PICKS);
    const nearBooks = take(near, MAX_PICKS - ownBooks.length);
    ownBooks.push(...take(own, MAX_PICKS - ownBooks.length - nearBooks.length)); // neighbours ran short
    const books = [...ownBooks];
    nearBooks.forEach((b, i) => books.splice(Math.min(books.length, 3 + i * 4), 0, b));
    return books;
  };

  // Every lookup failed: say so (the shelf shows "Couldn't load") rather than "no new suggestions".
  if (!reached) throw new Error("Couldn't reach the library catalog");

  const skip = new Set(shown);
  let books = choose(skip);
  if (!genre && books.length < MAX_PICKS) {
    await gather(age, own, fallback(age));
    books = choose(skip);
  }
  if (refresh && books.length < MAX_PICKS / 2) {
    // Nearly everything has been shown already: start over from the full list.
    shown = [];
    books = choose(new Set());
  }

  const result = { sig, at: Date.now(), books, shown, because: top.slice(0, 3).map((s) => s.book.title) };
  if (books.length) localStorage.setItem(key, JSON.stringify(result));
  return { ...result, age };
}

// ---------- "Suggested": this week's top-rated books for the reader's age band ----------
// "Top rated" means Open Library's reader ratings (Goodreads has no public API). The best-rated
// books in the band form a pool; each week shows the next six, so the shelf changes every Monday.
const SUGGESTED_PREFIX = 'maeslibrary.suggested.v2';
// Open Library sometimes files a book under its original-language title ("Le petit prince",
// "Der Regenbogenfisch") even when it has English editions; leave those off this shelf.
// A title with any of these common French/German/Italian/Spanish/Dutch words is taken as foreign.
const FOREIGN_TITLE = /(^|[\s'’])(le|la|les|des|du|une|et|est|der|das|ein|eine|und|mit|il|di|del|della|nella|nel|gli|che|è|giù|el|los|las|het|een)(?=[\s,!?.]|$)|^l['’]/i;
const SUGGESTED_COUNT = 6;
const TOP_POOL = 60; // how many of the band's best-rated books to rotate through
const MIN_RATINGS = 20; // ignore books rated by only a handful of readers
const FIRST_MONDAY = Date.UTC(2024, 0, 1); // 1 Jan 2024 was a Monday; weeks are counted from it

// Whole weeks since FIRST_MONDAY, in local time, so the shelf turns over at midnight on Monday.
// Counting calendar days (via UTC) keeps clock changes from shifting the boundary by an hour.
export function weekIndex(now = new Date()) {
  const days = Math.round((Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) - FIRST_MONDAY) / 86400000);
  return Math.floor(days / 7);
}

// Returns { books, age, week }. Books are this week's six from the band's top-rated pool,
// skipping anything already in the reader's library (or in `exclude`).
export async function topRated({ exclude = [] } = {}) {
  const age = readerAge();
  const week = weekIndex();
  const bandPrefix = `${SUGGESTED_PREFIX}.${age.id}.`;
  const key = `${bandPrefix}${week}`;
  const read = (k) => {
    try {
      const cached = JSON.parse(localStorage.getItem(k) || 'null');
      return Array.isArray(cached) && cached.length ? cached : null;
    } catch { return null; }
  };
  const cached = read(key);
  if (cached) return { books: cached, age, week };
  // This band's previous week, kept until the new week loads: if the catalog can't be reached,
  // last week's books (still right for the age) are better than the fixed fallback list.
  const lastWeek = Object.keys(localStorage).filter((k) => k.startsWith(bandPrefix) && k !== key);

  let docs;
  try {
    docs = await api.discover({}, {
      limit: TOP_POOL,
      kidSafe: true,
      q: `${age.topQ || age.q} ratings_count:[${MIN_RATINGS} TO *]`,
      sort: 'rating',
      ratings: true,
    });
  } catch (err) {
    const stale = lastWeek.map(read).find(Boolean);
    if (stale) return { books: stale, age, week };
    throw err;
  }
  const known = new Set([...exclude, ...store.all().map((x) => x.book.key), ...store.top5().map((b) => b.key)]);
  const knownTitles = new Set([...store.all().map((x) => normTitle(x.book.title)), ...store.top5().map((b) => normTitle(b.title))]);
  const allowed = allowedFor(age);
  const titles = new Set();
  const pool = [];
  docs.forEach((book) => {
    const title = normTitle(book.title);
    if (known.has(book.key) || knownTitles.has(title) || titles.has(title)) return;
    if (!latinTitle(book.title) || FOREIGN_TITLE.test(book.title) || !inEnglish(book) || !allowed(book)) return;
    titles.add(title);
    const { subjects, languages, ...plain } = book; // only needed for the checks above
    pool.push(plain);
  });

  // This week's slice, wrapping round to the top of the pool when it runs out.
  const start = pool.length ? (week * SUGGESTED_COUNT) % pool.length : 0;
  const books = [];
  for (let i = 0; i < Math.min(SUGGESTED_COUNT, pool.length); i++) books.push(pool[(start + i) % pool.length]);

  if (books.length) {
    // Each band keeps only its newest week. Other bands' entries are left alone,
    // so switching the profile age back and forth doesn't refetch.
    lastWeek.forEach((k) => localStorage.removeItem(k));
    localStorage.setItem(key, JSON.stringify(books));
  }
  return { books, age, week };
}
