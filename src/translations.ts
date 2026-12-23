import { places, wordSets } from './translation-words';
import { normalizeAnswer } from './study-answers';

export const roundSize = 10;
export const roundCount = wordSets.length;

export const grammarTopics = [
  {
    id: 'present', name: 'Я делаю это каждый день', grammar: 'Present Simple',
    pattern: 'I / you / we / they + глагол',
    rule: 'Я — I, ты или вы — you, мы — we, они — they. Для привычек и регулярных занятий берите глагол без to. После listen перед тем, что слушаем, ставьте to.',
    examples: [['Я работаю дома.', 'I work at home.'], ['Мы слушаем музыку.', 'We listen to music.']],
  },
  {
    id: 'third', name: 'Что делает он или она', grammar: 'Present Simple · -s и -es',
    pattern: 'He / she + глагол с -s',
    rule: 'После he (он), she (она) или имени одного человека добавляйте к глаголу -s. После -ch и -sh нужно -es. В study согласная перед y, поэтому получится studies.',
    examples: [['Он работает дома.', 'He works at home.'], ['Моя сестра смотрит фильмы.', 'My sister watches movies.']],
  },
  {
    id: 'negative', name: 'Чего я не делаю', grammar: 'Don’t и doesn’t',
    pattern: 'Кто + do not / does not + глагол',
    rule: 'Для he и she выберите does not, для остальных местоимений в уроке — do not. Окончание уходит к вспомогательному глаголу. Можно сократить до doesn’t или don’t.',
    examples: [['Они не пьют кофе.', 'They don’t drink coffee.'], ['Она не играет в теннис.', 'She doesn’t play tennis.']],
  },
  {
    id: 'questions', name: 'Как задать вопрос', grammar: 'Do и does',
    pattern: 'Do / Does + кто + глагол?',
    rule: 'Поставьте do перед you, we, they или does перед he, she. После подлежащего используйте обычную форму глагола без -s.',
    examples: [['Ты работаешь дома?', 'Do you work at home?'], ['Он читает новости?', 'Does he read the news?']],
  },
  {
    id: 'be', name: 'Кто где находится', grammar: 'Am, is и are',
    pattern: 'I am  ·  he / she is  ·  you / we / they are',
    rule: 'В русском предложении «Мы дома» глагол опущен. В английском нужен be. В отрицании поставьте not после него, а в вопросе перенесите сам глагол в начало.',
    examples: [['Мы не дома.', 'We aren’t at home.'], ['Она на работе?', 'Is she at work?']],
  },
  {
    id: 'now', name: 'Что происходит сейчас', grammar: 'Present Continuous',
    pattern: 'Кто + am / is / are + глагол с -ing',
    rule: 'Для действия в процессе соедините форму be и глагол с -ing. Сейчас — now. В write уберите конечную e, а в swim удвойте m. В вопросе начните с формы be.',
    examples: [['Я сейчас пишу письмо.', 'I’m writing a letter now.'], ['Они сейчас плавают?', 'Are they swimming now?']],
  },
  {
    id: 'can', name: 'Что я могу', grammar: 'Can и can’t',
    pattern: 'Кто + can + глагол',
    rule: 'После can сразу идёт глагол без to и без -s. Для отрицания используйте cannot или can’t. Чтобы спросить о возможности, начните с can.',
    examples: [['Она может помочь.', 'She can help.'], ['Ты можешь позвонить?', 'Can you call?']],
  },
  {
    id: 'plans', name: 'Чего хочется и что нужно', grammar: 'Want to и need to',
    pattern: 'Кто + want / need + to + глагол',
    rule: '«Хочу» передавайте через want to, «мне нужно» — через I need to. В паре глаголов меняется только первый. Для he и she получатся wants или needs.',
    examples: [['Мне нужно работать.', 'I need to work.'], ['Она хочет плавать.', 'She wants to swim.']],
  },
  {
    id: 'past', name: 'Что было вчера', grammar: 'Past Simple',
    pattern: 'Кто + глагол в прошедшем времени',
    rule: 'Для завершённых действий используйте форму с -ed или вторую форму неправильного глагола. Она одинакова для всех лиц. Слово yesterday можно поставить в начале или в конце.',
    examples: [['Вчера мы работали.', 'We worked yesterday.'], ['Вчера она пила чай.', 'She drank tea yesterday.']],
  },
  {
    id: 'did', name: 'Вопросы и отрицания о прошлом', grammar: 'Did и didn’t',
    pattern: 'Did + кто + глагол?  ·  Кто + didn’t + глагол',
    rule: 'Время уже выражено словом did. Поэтому после did и didn’t используйте начальную форму. Вместо didn’t можно написать did not.',
    examples: [['Вчера ты работал?', 'Did you work yesterday?'], ['Вчера он не писал.', 'He didn’t write yesterday.']],
  },
  {
    id: 'future', name: 'Что будет завтра', grammar: 'Will и won’t',
    pattern: 'Кто + will + глагол',
    rule: 'Для будущего с will используйте начальную форму глагола. Завтра — tomorrow. Можно сократить will до ’ll, а will not до won’t. В вопросе поставьте will перед подлежащим.',
    examples: [['Завтра мы будем работать.', 'We’ll work tomorrow.'], ['Завтра ты будешь читать?', 'Will you read tomorrow?']],
  },
  {
    id: 'ask', name: 'Когда, почему и как часто', grammar: 'Специальные вопросы',
    pattern: 'When / Why / How often + do / does + кто + глагол?',
    rule: 'Когда — when, почему — why, как часто — how often. За вопросительным словом идёт уже знакомый вопрос с do или does.',
    examples: [['Когда он работает?', 'When does he work?'], ['Как часто ты плаваешь?', 'How often do you swim?']],
  },
] as const;
const mixed = {
  id: 'mix', name: 'Смешанная практика', grammar: 'Все конструкции',
  pattern: 'Какую форму выбрать?',
  rule: 'Посмотрите на время действия, найдите действующее лицо и определите, нужен ли вопрос или отрицание. В каждой серии встретятся десять разных конструкций из курса.',
  examples: [['Ты читаешь книги?', 'Do you read books?'], ['Ты сейчас читаешь книгу?', 'Are you reading a book now?']],
} as const;
export const topics = [...grammarTopics, mixed];
export type Topic = typeof topics[number];
export type Prompt = {
  ru: string; answers: string[]; explanation: string; hint: string; pattern: string;
  vocabulary: { en: string; ru: string; verb?: string; form?: string };
};

const subjects = [
  ['я', 'I', 'my'], ['ты', 'you', 'your'], ['он', 'he', 'his'],
  ['она', 'she', 'her'], ['мы', 'we', 'our'], ['они', 'they', 'their'],
];
const want = ['хочу', 'хочешь', 'хочет', 'хочет', 'хотим', 'хотят'];
const need = ['мне', 'тебе', 'ему', 'ей', 'нам', 'им'];
const can = ['могу', 'можешь', 'может', 'может', 'можем', 'могут'];
const will = ['буду', 'будешь', 'будет', 'будет', 'будем', 'будут'];
const questions = [['когда', 'when'], ['почему', 'why'], ['как часто', 'how often']];
const capitalize = (value: string) => value[0].toUpperCase() + value.slice(1);

export function roundTitle(topic: Topic, round: number) {
  if (topic.id === 'be') return round % 2 ? 'Дом и учёба' : 'По городу';
  return wordSets[round - 1].title;
}

function person(topic: Topic, index: number) {
  if (topic.id === 'present') return [0, 1, 4, 5][index % 4];
  if (topic.id === 'third') return 2 + index % 2;
  if (topic.id === 'questions' || topic.id === 'ask') return 1 + index % 5;
  return index % 6;
}

function sentence(text: string, question: boolean) {
  return capitalize(text) + (question ? '?' : '.');
}

// Stable order identifies the same ten prompts on the client and Worker.
// Vary the speaker and construction independently of the vocabulary.
export function translationRound(topic: Topic, round: number): Prompt[] {
  return Array.from({ length: roundSize }, (_, index) => {
    if (topic.id !== 'mix') return buildPrompt(topic, round, index);
    const source = grammarTopics[(round + 5 * index) % grammarTopics.length];
    return buildPrompt(source, round, (index * 7 + round) % roundSize);
  });
}

function buildPrompt(topic: typeof grammarTopics[number], round: number, index: number): Prompt {
  const set = round - 1;
  const offset = set + index + topics.indexOf(topic);
  const p = topic.id === 'be' ? (index + Math.floor(set / 2)) % 6 : person(topic, offset);
  const third = p === 2 || p === 3;
  const [subject, pronoun, possessive] = subjects[p];
  const family = topic.id === 'third' && offset % 4 >= 2;
  const ru = family ? (p === 2 ? 'мой брат' : 'моя сестра') : subject;
  const en = family ? (p === 2 ? 'my brother' : 'my sister') : pronoun;
  const be = p === 0 ? 'am' : third ? 'is' : 'are';
  const aux = third ? 'does' : 'do';
  const variant = (set + index + Math.floor(index / 3)) % 3;
  const question = variant === 2;
  const negative = variant === 1;
  const not = negative ? 'not ' : '';
  const ne = negative ? 'не ' : '';

  if (topic.id === 'be') {
    const [place, translations] = places[set % 2 * roundSize + index];
    const prefix = question ? be + ' ' + en : en + ' ' + be;
    return {
      ru: sentence(ru + ' ' + ne + place, question), pattern: topic.pattern,
      answers: translations.split('|').map(t => sentence(prefix + ' ' + not + t, question)),
      hint: 'Для «' + en + '» нужна форма ' + be + '.',
      explanation: question ? 'В вопросе ' + be + ' стоит перед ' + en + '.' :
        capitalize(en) + ' требует форму ' + be + '.' + (negative ? ' Отрицание not идёт после неё.' : ''),
      vocabulary: { en: translations.split('|')[0], ru: place },
    };
  }

  const v = wordSets[set].verbs[index % 5];
  const [tail, options] = v.tails[Math.floor(index / 5)];
  const complements = options.replaceAll('{my}', possessive).split('|');
  const infinitive = v.infinitive + ' ' + tail;
  const action = v.present[p] + ' ' + tail;
  const reflexive = v.past.endsWith('ся');
  const past = reflexive ? v.past.slice(0, -2) : v.past;
  const ending = p === 3 ? 'а' : p >= 4 ? 'и' : '';
  const pastAction = past + ending + (reflexive ? (ending ? 'сь' : 'ся') : '') + ' ' + tail;
  const vocabulary = {
    verb: v.base, ru: infinitive, en: v.base + ' ' + complements[0],
    form: topic.id === 'third' ? v.third : topic.id === 'now' ? v.ing : topic.id === 'past' ? v.simplePast : undefined,
  };
  function make(prompt: string, prefix: string, explanation: string, ask = false, time = ''): Prompt {
    const prefixes = [prefix];
    const alternative = alternatives[infinitive];
    if (alternative) {
      const form = topic.id === 'third' ? 1 : topic.id === 'now' ? 2 : topic.id === 'past' ? 3 : 0;
      prefixes.push(prefix.slice(0, prefix.lastIndexOf(' ') + 1) + alternative[form]);
    }
    const answers = prefixes.flatMap(start => complements.flatMap(t => {
      const base = (start + ' ' + t).replace('can not ', 'cannot ');
      if (!time) return [sentence(base, ask)];
      return [sentence(base + ' ' + time, ask), sentence(time + ' ' + base, ask),
        ...(time === 'now' ? [sentence(base, ask), sentence(base + ' right now', ask)] : [])];
    }));
    return { ru: sentence(prompt, ask), answers, pattern: topic.pattern, hint: v.infinitive + ' — ' + v.base, explanation, vocabulary };
  }
  switch (topic.id) {
    case 'present':
      return make(ru + ' ' + action, en + ' ' + v.base, 'После ' + en + ' используйте ' + v.base + ' без окончания -s.');
    case 'third':
      return make(ru + ' ' + action, en + ' ' + v.third, 'Здесь одно действующее лицо. Форма ' + v.base + ' меняется на ' + v.third + '.');
    case 'negative':
      return make(ru + ' не ' + action, en + ' ' + aux + ' not ' + v.base, 'После ' + aux + ' not нужен глагол ' + v.base + ' в начальной форме.');
    case 'questions':
      return make(ru + ' ' + action, aux + ' ' + en + ' ' + v.base, 'Перед ' + en + ' поставьте ' + aux + ', затем используйте ' + v.base + ' без -s.', true);
    case 'now':
      return make(ru + ' сейчас ' + ne + action, (question ? be + ' ' + en : en + ' ' + be) + ' ' + not + v.ing,
        'Сейчас действие в процессе. Нужны ' + be + ' и форма ' + v.ing + '.', question, 'now');
    case 'can':
      return make(ru + ' ' + ne + can[p] + ' ' + infinitive, (question ? 'can ' + en : en + ' can') + ' ' + not + v.base,
        'После can используйте ' + v.base + ' без to.' + (negative ? ' Отрицание можно написать как cannot или can’t.' : ''), question);
    case 'plans': {
      const needs = offset % 4 < 2;
      const modal = (needs ? 'need' : 'want') + (third ? 's' : '');
      return make((needs ? need[p] + ' нужно' : ru + ' ' + want[p]) + ' ' + infinitive, en + ' ' + modal + ' to ' + v.base,
        'После ' + modal + ' поставьте to и начальную форму ' + v.base + '.');
    }
    case 'past':
      return make('вчера ' + ru + ' ' + pastAction, en + ' ' + v.simplePast, 'Прошедшая форма ' + v.base + ' — ' + v.simplePast + '.', false, 'yesterday');
    case 'did': {
      const ask = offset % 4 < 2;
      return make('вчера ' + ru + (ask ? ' ' : ' не ') + pastAction, (ask ? 'did ' + en : en + ' did not') + ' ' + v.base,
        'Прошедшее время выражено через did. Основной глагол остаётся в форме ' + v.base + '.', ask, 'yesterday');
    }
    case 'future':
      return make('завтра ' + ru + ' ' + ne + will[p] + ' ' + infinitive, (question ? 'will ' + en : en + ' will') + ' ' + not + v.base,
        'После will не меняйте форму ' + v.base + '.' + (negative ? ' Will not сокращается до won’t.' : ''), question, 'tomorrow');
    case 'ask': {
      const [word, questionWord] = questions[variant];
      return make(word + ' ' + ru + ' ' + action, questionWord + ' ' + aux + ' ' + en + ' ' + v.base,
        'Сначала ' + questionWord + ', затем ' + aux + ' перед ' + en + '.', true);
    }
  }
}

// Match a synonym only in the expression where it has the same meaning.
const alternatives: Record<string, [string, string, string, string]> = {
  'готовить ужин': ['make', 'makes', 'making', 'made'],
  'учить французский язык': ['study', 'studies', 'studying', 'studied'],
  'звонить родителям': ['phone', 'phones', 'phoning', 'phoned'],
  'звонить друзьям': ['phone', 'phones', 'phoning', 'phoned'],
  'чинить велосипед': ['repair', 'repairs', 'repairing', 'repaired'],
  'чинить часы': ['repair', 'repairs', 'repairing', 'repaired'],
  'бронировать номер в отеле': ['reserve', 'reserves', 'reserving', 'reserved'],
  'бронировать столик на двоих': ['reserve', 'reserves', 'reserving', 'reserved'],
};

function normalizeTranslation(input: string, expanded = '') {
  return normalizeAnswer(input).replace(/[.!?,…:;"“”()–—]+/g, ' ')
    .replace(/\bwon't\b/g, 'will not').replace(/\b(can't|cannot)\b/g, 'can not')
    .replace(/\b(do|does|did|is|are|was|were|should|would|could|has|have|had|must|need|might)n't\b/g, '$1 not')
    .replace(/\bi'm\b/g, 'i am').replace(/\b(he|she|it|who|what|that|there)'s\b/g,
      (_, word) => word + (expanded.includes(word + ' has ') ? ' has' : ' is'))
    .replace(/\b(i|you|he|she|it|we|they)'d\b/g, (_, word) => word + (expanded.includes(word + ' had ') ? ' had' : ' would'))
    .replace(/\b(i|you|we|they|could|would|should|might|must)'ve\b/g, '$1 have')
    .replace(/\b(you|we|they)'re\b/g, '$1 are').replace(/\b(i|you|he|she|we|they)'ll\b/g, '$1 will')
    .replace(/\b(neighb|col|fav|lab|behavi|hon)our/g, '$1or').replace(/\blearnt\b/g, 'learned')
    .replace(/\b(organ|real|recogn|apolog|special|author|critic|priorit|emphas|memor|summar|patron|visual|familiar)is(e[ds]?|ing|ation)\b/g, '$1iz$2')
    .replace(/\bcent(re|er)(s?)\b/g, 'center$2').replace(/\btravell(ed|ing|er|ers)\b/g, 'travel$1')
    .replace(/\b(theat|met|lit|kilomet)re(s?)\b/g, '$1er$2').replace(/\bfocuss(ed|ing)\b/g, 'focus$1')
    .replace(/\bjudgement(s?)\b/g, 'judgment$1').replace(/\blicence(s?)\b/g, 'license$1')
    .replace(/\bper cent\b/g, 'percent').replace(/\benquir/g, 'inquir')
    .replace(/café/g, 'cafe').replace(/fiancé/g, 'fiance').replace(/cliché/g, 'cliche')
    .replace(/\s+/g, ' ').trim();
}

export function matchesTranslation(prompt: Prompt, input: string) {
  return prompt.answers.some(candidate => {
    const expected = normalizeTranslation(candidate);
    return expected !== '' && normalizeTranslation(input, expected) === expected;
  });
}

export function feedbackFor(prompt: Prompt, input: string) {
  const answer = normalizeTranslation(input);
  if (/[а-яё]/i.test(answer)) return 'Переключите раскладку на английскую и напишите перевод латиницей.';
  if (!answer) return prompt.explanation;
  const expected = normalizeTranslation(prompt.answers[0]);
  const words = answer.split(' ');
  const target = expected.split(' ');
  const mismatch = target.findIndex((word, i) => words[i] !== word);
  if (mismatch > 0 && target.length === words.length + 1 &&
      target.filter((_, i) => i !== mismatch).join(' ') === answer) {
    return 'После «' + target[mismatch - 1] + '» пропущено «' + target[mismatch] + '».';
  }
  if (words.length === target.length && [...words].sort().join(' ') === [...target].sort().join(' ')) {
    return 'Все слова на месте. Проверьте их порядок. ' + prompt.explanation;
  }
  if (mismatch >= 0 && words.length === target.length && target.every((word, i) => i === mismatch || word === words[i])) {
    return 'В образце вместо «' + words[mismatch] + '» стоит «' + target[mismatch] + '». ' + prompt.explanation;
  }
  return prompt.explanation;
}

export type Turn = { index: number; retry: boolean };
export type Practice = { queue: Turn[]; first: (string | null)[]; corrected: number[] };

export function startPractice(size = roundSize): Practice {
  return {
    queue: Array.from({ length: size }, (_, index) => ({ index, retry: false })),
    first: [], corrected: [],
  };
}

// One delayed recall per missed or assisted prompt. A round always ends,
// even if the learner needs to reveal every answer twice.
export function recordTurn(state: Practice, accepted: string | null): Practice {
  const [turn, ...queue] = state.queue;
  if (turn.retry) return {
    ...state, queue, corrected: accepted ? [...state.corrected, turn.index] : state.corrected,
  };
  if (!accepted) queue.splice(3, 0, { ...turn, retry: true });
  return { ...state, queue, first: [...state.first, accepted] };
}
