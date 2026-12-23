import { courses, legacyTopics } from '../src/learning-path-data';
import { topicSource } from '../src/review';

// Legacy links and clients can still identify a topic. Only canonical course
// levels own schedules and supply translations to new reviews.
export function oxfordTopic(source: string) {
  return legacyTopics.get(source);
}

const topics = new Map(courses.flatMap(course => course.topics.map(topic =>
  [topicSource(course.id, topic.id), { level: course.id, terms: topic.terms }] as const)));

export function courseTopic(source: string) {
  return topics.get(source);
}

const sources = new Map(courses.map(course => [course.id as string, {
  title: 'Английский ' + course.id.toUpperCase(),
  size: course.wordCount,
  find: (term: string) => course.cards.get(term),
}]));

export function studySource(source: string) {
  return sources.get(source);
}
