import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadModule } from './load-module.mjs';

const { withAlternativeTerms, isCorrectAnswer, evaluateTest, summarize } = await loadModule('src/study-answers.ts');
const cards = [
  { term: 'flat', definition: 'квартира' },
  { term: 'apartment', definition: 'Квартира ' },
  { term: 'house', definition: 'дом' },
];

test('typed answers accept synonyms from identical prompts and normalize punctuation', () => {
  const prepared = withAlternativeTerms(cards);
  assert.ok(isCorrectAnswer(prepared[0], ' Apartment '));
  assert.ok(isCorrectAnswer(prepared[1], 'FLAT'));
  assert.ok(!isCorrectAnswer(prepared[2], 'flat'));
  assert.ok(!isCorrectAnswer(prepared[1], '   '));
  assert.ok(isCorrectAnswer({ term: "don't give up" }, 'Don’t   give up '));
  assert.ok(isCorrectAnswer({ term: 'ice-cream' }, 'ice‑cream'));
  assert.ok(isCorrectAnswer({ term: 'café' }, 'cafe\u0301'));
  assert.equal(cards[0].acceptedTerms, undefined);
  const [single] = withAlternativeTerms([{ ...cards[0], acceptedTerms: ['apartment'] }]);
  assert.ok(isCorrectAnswer(single, 'apartment'));
});

test('review uses the precise missed card, preserving duplicate terms and skipped questions', () => {
  const left = { term: 'bank', definition: 'берег' };
  const right = { term: 'bank', definition: 'банк' };
  const result = evaluateTest([{ card: left }, { card: right }, { card: cards[2] }], ['bank', '', 'wrong']);
  assert.deepEqual(result.wordAnswers, [
    { term: 'bank', correct: true }, { term: 'bank', correct: false }, { term: 'house', correct: false },
  ]);
  assert.deepEqual(result.missedCards, [right, cards[2]]);
  assert.deepEqual(result.mistakes.map(({ response }) => response), ['', 'wrong']);
  const grade = summarize([{ card: left, correct: false }, { card: right, correct: true }]);
  assert.deepEqual(grade.missedCards, [left]);
  assert.deepEqual(grade.mistakes, []);
});

test('skipping an unavailable dictation recording does not create a score or a mistake', () => {
  const result = summarize([null, { card: cards[0], correct: true }, { card: cards[1], correct: false, response: '' }]);
  assert.deepEqual(result.wordAnswers, [{ term: 'flat', correct: true }, { term: 'apartment', correct: false }]);
  assert.deepEqual(result.missedCards, [cards[1]]);
  assert.deepEqual(result.mistakes, [{ card: cards[1], response: '' }]);
  assert.deepEqual(summarize([null, null]), { wordAnswers: [], mistakes: [], missedCards: [] });
});

test('different picture prompts with the same text still require different answers', () => {
  const [red, blue] = withAlternativeTerms([
    { term: 'red', definition: 'цвет', imageUrl: '/card-colors/red.png' },
    { term: 'blue', definition: 'цвет', imageUrl: '/card-colors/blue.png' },
  ]);
  assert.ok(!isCorrectAnswer(red, 'blue'));
  assert.ok(!isCorrectAnswer(blue, 'red'));
});
