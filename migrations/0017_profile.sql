-- Keep the chosen name separate from the name supplied by Google at login.
ALTER TABLE users ADD COLUMN display_name TEXT;
ALTER TABLE users ADD COLUMN avatar TEXT NOT NULL DEFAULT 'fox';
ALTER TABLE users ADD COLUMN daily_goal INTEGER NOT NULL DEFAULT 10
  CHECK (daily_goal IN (5, 10, 20, 30, 50));

-- Deleting a shared deck must not take away the days or XP its learners
-- earned. Retain totals only, with no deck, run, word or card identifiers.
CREATE TABLE archived_study_totals (
  learner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  completed_at INTEGER NOT NULL,
  sessions INTEGER NOT NULL,
  total INTEGER NOT NULL,
  known INTEGER NOT NULL,
  perfect INTEGER NOT NULL,
  PRIMARY KEY (learner_id, completed_at)
);

CREATE TRIGGER retain_study_totals BEFORE DELETE ON decks
BEGIN
  INSERT INTO archived_study_totals (learner_id, completed_at, sessions, total, known, perfect)
  SELECT s.learner_id, s.completed_at / 900000 * 900000, COUNT(*), SUM(s.total), SUM(s.known),
    SUM(s.total >= 5 AND s.total = s.known)
  FROM study_runs s JOIN users u ON u.id = s.learner_id
  WHERE s.deck_id = OLD.id
  GROUP BY 1, 2
  ON CONFLICT (learner_id, completed_at) DO UPDATE SET
    sessions = sessions + excluded.sessions,
    total = total + excluded.total,
    known = known + excluded.known,
    perfect = perfect + excluded.perfect;
END;

-- The weekly chart and the lifetime profile share the same source of truth.
CREATE VIEW learner_activity AS
  SELECT learner_id, completed_at, 1 AS sessions, total, known, total >= 5 AND known = total AS perfect,
    CASE WHEN id GLOB 'review:*' THEN total ELSE 0 END AS reviews
  FROM study_activity
  UNION ALL
  SELECT learner_id, completed_at, 1, total, known, total >= 5 AND known = total, 0 FROM study_runs
  UNION ALL
  SELECT learner_id, completed_at, sessions, total, known, perfect, 0 FROM archived_study_totals;
