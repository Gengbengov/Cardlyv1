import type { Card, TestWordAnswer } from './model';

export type ActivityCard = Card & { isNew?: boolean; acceptedTerms?: string[]; index?: number; review?: { label: string; days: number } };
export type Attempt = { card: ActivityCard; correct: boolean; response?: string };
export type ActivityResult = {
  wordAnswers: TestWordAnswer[];
  missedCards: ActivityCard[];
  mistakes: { card: ActivityCard; response: string }[];
  summary?: string;
};

export function normalizeAnswer(value: string) {
  return value.normalize('NFC').trim().replace(/\s+/g, ' ').replace(/[‘’]/g, "'").replace(/[‐‑]/g, '-').toLowerCase();
}

export function isCorrectAnswer(card: ActivityCard, value: string) {
  const answer = normalizeAnswer(value);
  return Boolean(answer) && (answer === normalizeAnswer(card.term) ||
    (card.acceptedTerms?.some((term) => answer === normalizeAnswer(term)) ?? false));
}

// Two identical prompts must accept either translation, even in a short round
// in which only one of the two cards was selected.
export function withAlternativeTerms(cards: ActivityCard[]) {
  const promptKey = (card: ActivityCard) => JSON.stringify([normalizeAnswer(card.definition), card.imageUrl]);
  const termsByPrompt = new Map<string, Set<string>>();
  for (const card of cards) {
    const prompt = promptKey(card);
    const terms = termsByPrompt.get(prompt) ?? new Set<string>();
    terms.add(card.term);
    for (const term of card.acceptedTerms ?? []) terms.add(term);
    termsByPrompt.set(prompt, terms);
  }
  return cards.map((card) => {
    const terms = termsByPrompt.get(promptKey(card))!;
    return terms.size === 1 ? card : { ...card, acceptedTerms: [...terms].filter((term) => term !== card.term) };
  });
}

export function summarize(responses: (Attempt | null)[]): ActivityResult {
  // Only a skipped, unavailable recording is null. "I don't know" is an attempt.
  const attempts = responses.filter(response => response !== null);
  const wordAnswers = attempts.map(({ card, correct }) => ({
    term: card.term, correct, ...(card.index !== undefined && { index: card.index }),
  }));
  const missed = attempts.filter(({ correct }) => !correct);
  return {
    wordAnswers,
    missedCards: missed.map(({ card }) => card),
    mistakes: missed.flatMap(({ card, response }) => response === undefined ? [] : [{ card, response }]),
  };
}

export function evaluateTest(questions: { card: ActivityCard }[], answers: string[]) {
  return summarize(questions.map(({ card }, index) => {
    const response = answers[index]?.trim() ?? '';
    return { card, response, correct: isCorrectAnswer(card, response) };
  }));
}
