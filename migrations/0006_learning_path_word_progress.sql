CREATE TABLE learning_path_word_progress (
  learner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  course_id TEXT NOT NULL,
  term TEXT NOT NULL,
  correct INTEGER NOT NULL CHECK (correct IN (0, 1)),
  due_at INTEGER NOT NULL,
  PRIMARY KEY (learner_id, course_id, term)
);

CREATE TABLE learning_path_test_submissions (
  learner_id TEXT NOT NULL,
  course_id TEXT NOT NULL,
  lesson_id TEXT NOT NULL,
  id TEXT NOT NULL,
  PRIMARY KEY (learner_id, course_id, lesson_id, id),
  FOREIGN KEY (learner_id, course_id, lesson_id)
    REFERENCES learning_path_progress (learner_id, course_id, lesson_id) ON DELETE CASCADE
);
