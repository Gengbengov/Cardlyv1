CREATE TABLE learning_path_daily_submissions (
  learner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  course_id TEXT NOT NULL,
  id TEXT NOT NULL,
  PRIMARY KEY (learner_id, course_id, id)
);
