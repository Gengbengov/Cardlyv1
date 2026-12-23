import type { Card } from './model';

export const dayMs = 86_400_000;
// Stage zero is a lapse. Only a successful recall when due advances a stage.
export const intervals = [1, 3, 7, 14, 30, 60] as const;
export const masteredStage = 3;
export const reviewLimit = 20;

export function nextInterval(stage: number) {
  return intervals[Math.min(stage + 1, intervals.length - 1)];
}

export function deckSource(id: string) {
  return 'deck:' + id;
}

export function oxfordSource(level: string, topic: string) {
  return 'oxford:' + level + ':' + topic;
}

// This key selects a subset of a level. The level itself owns the schedule.
export function topicSource(level: string, topic: string) {
  return 'topic:' + level + ':' + topic;
}

export type Schedule = {
  dueAt: number;
  stage: number;
  attempts: number;
  successes: number;
};

export type ScheduledCard = Schedule & {
  source: string;
  key: string;
  correct: boolean;
  revision: number | null;
  title: string;
  card: Card;
};

export type ReviewAnswer = Pick<ScheduledCard, 'source' | 'key' | 'revision' | 'dueAt'> & { correct: boolean };
export type StudyReceipt = { ok: true; now?: number; nextDueAt?: number };
export type ReviewPage = { cards: ScheduledCard[]; hasMore: boolean; now: number };

export type SourceProgress = {
  source: string;
  title: string;
  size: number;
  seen: number;
  mastered: number;
  missed: number;
  due: number;
  nextDueAt: number | null;
};

export type CardFilter = 'all' | 'due' | 'missed' | 'learning' | 'mastered';

export type Progress = {
  now: number;
  sources: SourceProgress[];
  activity: { at: number; known: number; total: number }[];
  upcoming: { at: number; count: number }[];
};

export type ReviewSummary = { now: number; due: number; byDeck: Record<string, number>; nextDueAt: number | null };

export function reviewHref(source?: string) {
  return source ? '#/review?source=' + encodeURIComponent(source) : '#/review';
}
