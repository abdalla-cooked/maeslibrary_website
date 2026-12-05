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

async function getJSON(url, signal) {
  const res = await fetch(url, { signal, headers: { Accept: 'application/json' } });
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
    description: cleanDescription(work.description),
    subjects: (work.subjects || []).slice(0, 10),
  };
}
