export type OxfordWord = {
  term: string;
  entries: { part: string; path: string; headword?: string }[];
  translation: string;
};

export type OxfordTopic = { id: string; title: string; words: OxfordWord[] };

// The original topic UI used these spellings as D1 keys.
const displayTerms = new Map(Object.entries({ i: 'I', aids: 'AIDS', cd: 'CD', dvd: 'DVD', tv: 'TV' }));

export function displayOxfordTerm(term: string) {
  return displayTerms.get(term) ?? term;
}

// Keep the existing modal "may" in its original lesson. The calendar sense
// shares that card. Other month names and weekdays are Oxford-only words.
const calendar = new Set([
  'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday',
  'january', 'february', 'march', 'april', 'june', 'july', 'august', 'september', 'october', 'november', 'december',
]);
export function courseOxfordTerm(term: string) {
  return calendar.has(term) || term === 't-shirt' ? term[0].toUpperCase() + term.slice(1) : displayOxfordTerm(term);
}

export function a1Topics(topics: OxfordTopic[], ungraded: OxfordTopic[]): OxfordTopic[] {
  return [...topics, {
    id: 'ungraded',
    title: 'Без указанного уровня',
    words: ungraded.flatMap((topic) => topic.words),
  }];
}
