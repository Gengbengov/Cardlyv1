import type { OxfordWord } from './oxford-data';

const dictionaryBase = 'https://www.oxfordlearnersdictionaries.com/definition/english/';
const partLabels: Record<string, string> = {
  noun: 'существительное',
  verb: 'глагол',
  adjective: 'прилагательное',
  adverb: 'наречие',
  pronoun: 'местоимение',
  preposition: 'предлог',
  determiner: 'определитель',
  number: 'числительное',
  'ordinal number': 'порядковое числительное',
  conjunction: 'союз',
  exclamation: 'междометие',
  'modal verb': 'модальный глагол',
  'auxiliary verb': 'вспомогательный глагол',
  'indefinite article': 'неопределённый артикль',
  'definite article': 'определённый артикль',
  'linking verb': 'глагол-связка',
  'infinitive marker': 'частица инфинитива',
};

export function OxfordEntries({ term, entries }: { term: string; entries: OxfordWord['entries'] }) {
  return <div className="word-entries">
    <span>Oxford</span>
    {entries.map(({ part, path, headword }) => <a key={path + '/' + part} href={dictionaryBase + path} target="_blank" rel="noreferrer"
      aria-label={(headword ?? term) + ', ' + (partLabels[part] ?? part) + ', в словаре Oxford'}>
      {partLabels[part] ?? part}{headword && <> (<span lang="en">{headword}</span>)</>}
    </a>)}
  </div>;
}
