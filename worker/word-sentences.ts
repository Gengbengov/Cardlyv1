import type { Prompt } from '../src/translations';
import { partSize, sentenceCount, sentenceLevel } from '../src/word-practice';
import type { SentenceLevel } from '../src/word-practice';
import { courses } from '../src/learning-path-data';
import { b1Frames } from './sentence-patterns';
import type { Frame } from './sentence-patterns';
import { a2Frame } from './a2-grammar';
import a2 from './word-scenes/a2.json';
import b1 from './word-scenes/b1.json';

// Each short bilingual situation belongs to one level. Related words can
// occur in the same situation, but have independent practice and scores.
type Bank = { scenes: string[][]; words: Record<string, number[]> };
const banks: Record<SentenceLevel, Bank> = { a2, b1 };

// Keep the same series for repeat attempts and for server-side grading.
// Do not depend on the order of other words or on a user's locale.
function rotation(key: string) {
  let value = 0;
  for (const char of key) value = (Math.imul(value, 31) + char.charCodeAt(0)) >>> 0;
  return value;
}

function direct(kind: string, english: string): Frame {
  if (/\bunless\b/.test(english)) {
    return ['f', '~.', '~.', 'Условие с unless', 'Unless значит «если не». После unless используйте Present Simple без дополнительного not. В главной части поставьте will и начальную форму глагола.'];
  }
  if (/\bprovid(?:ed|ing)\b/.test(english)) {
    return ['sf', '~.', '~.', 'Условие с provided или providing', 'Оба союза означают «при условии, что». Для реального условия после союза нужен Present Simple, даже если результат относится к будущему.'];
  }
  if (kind === 'f' && /\bif\b/.test(english)) {
    return ['f', '~.', '~.', 'Первое условное', 'В главной части поставьте will и глагол без to. После if используйте Present Simple, даже когда речь о будущем.'];
  }
  if (/\bought to\b/.test(english)) {
    return ['s', '~.', '~.', 'Совет или ожидание с ought to', 'Ought to передаёт совет или ожидание. Форма ought одинакова для всех лиц. После to поставьте глагол в начальной форме.'];
  }
  if (/\bneither\b.*\bnor\b/.test(english)) {
    return ['ps', '~.', '~.', 'Neither … nor', 'Объедините два варианта с помощью neither … nor («ни … ни»). Дополнительное отрицание not здесь не нужно.'];
  }
  if (/\bwhether\b/.test(english)) {
    return ['ps', '~.', '~.', 'Выбор с whether', 'Whether передаёт «ли». После него используйте прямой порядок слов или whether to и глагол, если речь о выборе действия.'];
  }
  if (/\bno [\w-]+ whatever\b/.test(english)) {
    return ['s', '~.', '~.', 'Усиление отрицания', 'В этой фразе whatever подчёркивает полное отсутствие чего-либо. Поставьте его после сочетания no и существительного.'];
  }
  if (/\b(whatever|whichever|whenever)\b/.test(english)) {
    return ['psf', '~.', '~.', 'Слова с -ever', 'Whatever значит «что бы ни», whichever — «какой бы ни» из нескольких вариантов, whenever — «всякий раз когда». В придаточной части сохраните прямой порядок слов.'];
  }
  if (/\bdespite\b/.test(english)) {
    return ['ps', '~.', '~.', 'Уступка с despite', 'После despite («несмотря на») можно поставить существительное, форму на -ing или оборот с what. Предлог of не нужен.'];
  }
  if (kind === 'p' && /\bused to (?!the |a |an )/.test(english)) {
    return ['p', '~.', '~.', 'Привычки в прошлом', 'Для прежней привычки или состояния используйте used to и начальную форму глагола.'];
  }
  if (/\b(is|are|was|were) used to\b/.test(english)) {
    return ['ps', '~.', '~.', 'Назначение предмета', 'Чтобы объяснить, для чего используют предмет, после формы be поставьте used to и начальную форму глагола.'];
  }
  if (/\b(ours|theirs)\b/.test(english)) {
    return ['ps', '~.', '~.', 'Притяжательные местоимения', 'Замените повторяющееся существительное словом ours («наш») или theirs («их»). После такого местоимения существительное не ставят.'];
  }
  if (/\b(without|before|after|by) (?!warning\b|opening time)\w+ing\b/.test(english)) {
    return ['ps', '~.', '~.', 'Действие после предлога', 'После предлога действие можно передать глаголом с окончанием -ing. Например, without waiting означает «не дожидаясь».'];
  }
  if (/\b(too \w+ to|\w+ enough to)\b/.test(english)) {
    return ['ps', '~.', '~.', 'Too и enough', 'Ставьте too перед прилагательным, а enough после него. Следующее действие передайте инфинитивом с to.'];
  }
  if (/\b(have|has|had) to \w+/.test(english)) {
    return ['ps', '~.', '~.', 'Необходимость с have to', 'Для «нужно» или «приходится» используйте have to или has to. В прошлом для всех лиц подойдёт had to. Дальше нужен глагол в начальной форме.'];
  }
  if (/\b(there is|there are|there was|there were)\b/i.test(english)) {
    return ['ps', '~.', '~.', 'Оборот there + be', 'Для описания того, что где-то есть или было, используйте there и подходящую форму be.'];
  }
  if (/\b(can|cannot|could|should|must|may|might|would)\b/.test(english)) {
    return ['ps', '~.', '~.', 'Модальный глагол', 'За модальным глаголом следует начальная форма без to. Для отрицания добавьте not к модальному глаголу.'];
  }
  if (/\b(has|have|had) (?:just |already |always |recently |never |not )?(?:been|become|had|gone|lost|left|grown|taken|seen|made|written|kept|cut|got|gotten|brought|found|let|met|set|spent|stuck|(?!unlimited)\w+ed)\b/.test(english)) {
    return ['ps', '~.', '~.', 'Времена Perfect', 'Свяжите действие с другим моментом времени. Используйте have или has для связи с настоящим, had для более раннего действия в прошлом. Далее нужна третья форма глагола.'];
  }
  if (/\b(is|are|was|were) (missing|interesting|demanding|exciting|boring|tiring|surprising|exhausting|fascinating|irritating|puzzling|satisfying|tempting|terrifying|thrilling|worrying)\b/.test(english)) {
    return ['ps', '~.', '~.', 'Прилагательное на -ing', 'Здесь слово на -ing описывает свойство или впечатление. Для «есть» или «было» выберите подходящую форму be и добавьте прилагательное.'];
  }
  if (/\b(is|are|was|were) (?!unwilling|lacking|finding|something|nothing)\w+ing\b/.test(english)) {
    return ['ps', '~.', '~.', 'Действие в процессе', 'Поставьте be в нужную форму и добавьте глагол с окончанием -ing.'];
  }
  if (/\b(is|are|was|were) (?:made|given|sold|built|known|shown|grown|held|kept|found|hidden|covered|called|offered|served|used|designed|replaced|considered|allowed|asked|cancelled|controlled|created|discovered|divided|expected|filled|included|listed|organized|painted|printed|produced|protected|punished|scheduled|surrounded|updated|written)\b/.test(english)) {
    return ['ps', '~.', '~.', 'Пассивный залог', 'Покажите, что происходит с предметом или человеком. После формы be поставьте третью форму глагола.'];
  }
  if (/\b(who|which|that) (?:is|are|has|have|lives|works|helps|contains|needs|makes|keeps)\b/.test(english)) {
    return ['ps', '~.', '~.', 'Придаточное определительное', 'Для уточнения о человеке подойдёт who, о предмете — which. Часто вместо них можно поставить that. Сохраните порядок слов утверждения.'];
  }
  if (kind === 'p') return ['p', '~.', '~.', 'Рассказ о прошлом', 'Передайте событие в прошлом. Для состояния выберите was или were, для завершённого действия подойдёт Past Simple.'];
  if (kind === 'f') return ['f', '~.', '~.', 'Будущее время', 'После will ставьте глагол в начальной форме. В придаточном времени после when не нужно will.'];
  return ['s', '~.', '~.', 'Описание ситуации', 'Начните с подлежащего. В Present Simple у глагола после he, she или it есть окончание -s или -es.'];
}
const sentence = (line: string, chunk: string) => {
  const text = line.replace('~', () => chunk);
  return text.charAt(0).toUpperCase() + text.slice(1);
};

function makePrompt(row: string[], frame: Frame, term: string, definition: string): Prompt {
  const [, english, russian] = row;
  const [, en, ru, pattern, explanation, alternate] = frame;
  const sample = sentence(en, english);
  const answers = [sample];
  if (alternate) answers.push(sentence(alternate, english));
  // A reporting verb often allows omission of that. Keep the conjunction
  // where it starts a subject clause or is part of a fixed expression.
  for (const template of [en, alternate]) {
    if (!template) continue;
    const shorter = template.replace(/\b(say|tell you|told you|heard|believe|sure|know|think|admit|point out|surprised|add) that ~/i, '$1 ~');
    if (template !== shorter) answers.push(sentence(shorter, english));
  }
  return {
    ru: sentence(ru, russian), answers, pattern, explanation,
    hint: 'Начните так — ' + sample.split(/\s+/).slice(0, Math.min(3, Math.floor(sample.split(/\s+/).length / 2))).join(' ') + '…',
    vocabulary: { en: term, ru: definition },
  };
}

// Only use a tag when the subject and auxiliary are unambiguous. A full
// noun phrase might denote a person, an object, a group or a place.
function questionTag(kind: string, english: string): Frame | undefined {
  const [subject, verb] = english.split(' ');
  if (!/^(he|she|we|you|they|it|there)$/.test(subject)) return;
  if (/\b(no|not|neither|never|rarely|hardly|nothing|cannot|ought|would|might|must|unless|if|had|has|have|but|so)\b/.test(english)) return;
  let auxiliary: string;
  if (/^(is|are|was|were|can|could|will|should)$/.test(verb)) auxiliary = verb;
  else if (subject === 'there' || kind === 'f') return;
  else if (kind === 'p') auxiliary = 'did';
  else auxiliary = /^(he|she|it)$/.test(subject) ? 'does' : 'do';
  const negative = auxiliary === 'will' ? "won't" : auxiliary === 'can' ? "can't" : auxiliary + "n't";
  return [kind, '~, ' + negative + ' ' + subject + '?', '~, правда?', 'Разделительный вопрос',
    'После утвердительной части добавьте короткий отрицательный вопрос. Здесь нужен оборот «' + negative + ' ' + subject + '?».'];
}

function fits(frame: Frame, english: string) {
  const [, template] = frame;
  // Avoid hearing news about one's own actions, nested indirect questions
  // and double negatives that make the Russian cue ambiguous.
  if (english.startsWith('we ') &&
    /^(Has anyone|I have just heard|They say|How do you know|Is it true|I had no idea|When did you|We have known|Do you know|I wonder|Can you explain)/.test(template)) return false;
  if (/\b(if|whether|unless|whichever|whatever|provided|providing|neither|nor|not|cannot|never)\b/.test(english) &&
    /\b(whether|wonder if|not sure|cannot believe|explain why|If I|must admit)\b/.test(template)) return false;
  if (/\b(should|ought|must|would|could|might|may)\b/.test(english) &&
    /^(We have known|I have just heard|I am surprised|I cannot believe|When did you|I had no idea)/.test(template)) return false;
  return true;
}

function selectFrame(level: SentenceLevel, term: string, row: string[], used: Set<string>, step: number) {
  const [kind, english] = row;
  if (level === 'a2') return a2Frame(kind);
  if (step < partSize && kind !== 'v') return direct(kind, english);
  if (kind !== 'v' && !used.has('Разделительный вопрос')) {
    const question = questionTag(kind, english);
    if (question) return question;
  }
  const group = english.startsWith('I ') ? 'i' : kind;
  const pool = b1Frames.filter(f => f[0].includes(group));
  const offset = rotation(term + '/' + english + '/' + step) % pool.length;
  for (let i = 0; i < pool.length; i++) {
    const frame = pool[(offset + i) % pool.length];
    if (!used.has(frame[3]) && (group === 'v' || group === 'i' || fits(frame, english))) return frame;
  }
}

export function practiceForWord(level: string, term: string) {
  if (!sentenceLevel(level) || !Object.hasOwn(banks[level].words, term)) return;
  const card = courses.find(course => course.id === level)?.cards.get(term);
  if (!card) return;
  const { words, scenes } = banks[level];
  const ids = words[term];
  const prompts: Prompt[] = [];
  const used = new Set<string>();
  // A2 has ten complete bilingual sentences. B1 can revisit an earlier
  // situation in a new construction after the first five translations.
  if (ids.length < (level === 'a2' ? sentenceCount : partSize)) return;
  for (let step = 0; step < sentenceCount; step++) {
    const row = scenes[ids[step % ids.length]];
    const frame = selectFrame(level, term, row, used, step);
    if (!frame) continue;
    const prompt = makePrompt(row, frame, term, card.definition);
    if (prompts.some(other => other.ru === prompt.ru || other.answers[0] === prompt.answers[0])) continue;
    used.add(frame[3]);
    prompts.push(prompt);
  }
  if (prompts.length !== sentenceCount) return;
  return { level, term, definition: card.definition, prompts };
}
