import { imageQuery } from './commons-images';

const concepts = [
  { words: ['jealous', 'jelaus', 'jealousy', 'ревность', 'ревнивый', 'ревнивая', 'ревнивость'], scenes: ['jealous couple argument', 'person watching a couple'] },
  { words: ['lonely', 'loneliness', 'одинокий', 'одиночество'], scenes: ['person sitting alone on a bench', 'person alone in a crowd'] },
  { words: ['embarrassed', 'embarrassment', 'смущённый', 'смущенный', 'смущение'], scenes: ['person hiding face in embarrassment', 'embarrassed person blushing'] },
  { words: ['proud', 'pride', 'гордый', 'гордость'], scenes: ['athlete holding medal proudly', 'graduate showing diploma'] },
];

export function sceneSuggestions(term: string) {
  const query = imageQuery(term);
  return concepts.find(({ words }) => words.includes(query))?.scenes ?? [];
}
