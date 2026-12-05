# Mae's library

A place to keep track of the books you read. Search for any book, log it as read, rate it out of 5 stars (half stars too), write a review, save books to My List, and pick your Top 5 for your profile.

## How it works

- Plain HTML, CSS and JavaScript. No build step.
- Book search, covers and descriptions come from [Open Library](https://openlibrary.org/developers/api), which is free and needs no API key.
- Your reads, ratings, reviews, lists and profile are saved in your own browser (localStorage). Use **Download backup** on the profile page to keep a copy or move it to another device.

## Run it locally

ES modules need a web server, so open it through one rather than double-clicking `index.html`:

```bash
python3 -m http.server 5200
```

Then visit http://localhost:5200.

## Files

- `index.html`: page shell
- `css/styles.css`: all styling
- `js/app.js`: pages (home, search, book, profile) and button handling
- `js/store.js`: saved data
- `js/api.js`: Open Library requests
- `js/ui.js`: shared pieces (book cards, stars, icons)
- `assets/`: rose border and icon
