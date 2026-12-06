// "Books for this season": five seasonal books for ages 12–16, changing with the months.
// Open Library's season subjects are too noisy to search (Percy Jackson is tagged "camps", Sherlock
// Holmes "winter"), so each season has a short hand-picked list.

// Month (0 = January) to season. December and January are winter, February to April spring,
// May to July summer, and August to November autumn.
const SEASON_BY_MONTH = ['winter', 'spring', 'spring', 'spring', 'summer', 'summer', 'summer', 'autumn', 'autumn', 'autumn', 'autumn', 'winter'];

export const SEASONS = {
  winter: { label: 'Winter' },
  spring: { label: 'Spring' },
  summer: { label: 'Summer' },
  autumn: { label: 'Autumn' },
};

// Every list is for ages 12–16, whatever age is set on the profile.
export const SEASON_AGES = '12–16';

// `coverId` (optional) picks a better Open Library cover than the one the search returns.
const b = (title, author, coverId) => (coverId ? { title, author, coverId } : { title, author });
const BOOKS = {
  winter: [b('A Christmas Carol', 'Charles Dickens', 11119995), b('Let It Snow', 'John Green'), b("Dash & Lily's Book of Dares", 'Rachel Cohn'), b('The Dark Is Rising', 'Susan Cooper'), b('Wintersmith', 'Terry Pratchett')],
  spring: [b('I Capture the Castle', 'Dodie Smith'), b('The Enchanted April', 'Elizabeth von Arnim'), b('A Room with a View', 'E. M. Forster', 107854), b('Anne of Avonlea', 'L. M. Montgomery'), b('The Penderwicks in Spring', 'Jeanne Birdsall')],
  summer: [b('The Summer I Turned Pretty', 'Jenny Han'), b('The Sisterhood of the Traveling Pants', 'Ann Brashares'), b('Love & Gelato', 'Jenna Evans Welch'), b('Aristotle and Dante Discover the Secrets of the Universe', 'Benjamin Alire Sáenz'), b('We Were Liars', 'E. Lockhart')],
  autumn: [b('Pumpkinheads', 'Rainbow Rowell'), b('Something Wicked This Way Comes', 'Ray Bradbury'), b('The Scorpio Races', 'Maggie Stiefvater'), b('The Raven Boys', 'Maggie Stiefvater'), b('The Legend of Sleepy Hollow', 'Washington Irving', 14207320)],
};

export const seasonFor = (date = new Date()) => SEASON_BY_MONTH[date.getMonth()];

// Returns { season, label, list, storageKey } for today.
export function seasonalList(date = new Date()) {
  const season = seasonFor(date);
  return { season, label: SEASONS[season].label, list: BOOKS[season], storageKey: `maeslibrary.season.v2.${season}` };
}

