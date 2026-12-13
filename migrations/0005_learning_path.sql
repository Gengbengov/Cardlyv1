CREATE TABLE learning_path_progress (
  learner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  course_id TEXT NOT NULL,
  lesson_id TEXT NOT NULL,
  best_score INTEGER NOT NULL CHECK (best_score >= 0),
  PRIMARY KEY (learner_id, course_id, lesson_id)
);
