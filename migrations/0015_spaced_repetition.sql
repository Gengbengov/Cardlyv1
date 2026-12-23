-- Keep the exact dates of existing course cards. Only their most recent
-- answer is known, so it can account for at most one successful interval.
ALTER TABLE learning_path_word_progress ADD COLUMN stage INTEGER NOT NULL DEFAULT 0;
ALTER TABLE learning_path_word_progress ADD COLUMN attempts INTEGER NOT NULL DEFAULT 1;
ALTER TABLE learning_path_word_progress ADD COLUMN successes INTEGER NOT NULL DEFAULT 0;
ALTER TABLE learning_path_word_progress ADD COLUMN deck_id TEXT REFERENCES decks(id) ON DELETE CASCADE;
UPDATE learning_path_word_progress SET stage = 1, successes = 1 WHERE correct = 1;

-- course_id is a source key (a1, oxford:a1:people, deck:<id>). For a deck,
-- term is the position of the original card, even in a reversed dictation.
CREATE INDEX word_progress_due ON learning_path_word_progress(learner_id, due_at, course_id, term);
CREATE INDEX word_progress_deck ON learning_path_word_progress(deck_id, learner_id, due_at)
  WHERE deck_id IS NOT NULL;

-- Deck runs already store their totals and timestamp. A receipt ties each
-- schedule update to a newly inserted run inside the same D1 batch.
ALTER TABLE study_runs ADD COLUMN receipt TEXT;
ALTER TABLE study_runs ADD COLUMN answer_hash TEXT;
CREATE INDEX study_runs_activity ON study_runs(learner_id, completed_at);

CREATE TABLE study_activity (
  learner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  receipt TEXT NOT NULL,
  answer_hash TEXT NOT NULL,
  completed_at INTEGER NOT NULL,
  known INTEGER NOT NULL,
  total INTEGER NOT NULL CHECK (total > 0 AND known BETWEEN 0 AND total),
  PRIMARY KEY (learner_id, id)
);
CREATE INDEX study_activity_time ON study_activity(learner_id, completed_at);

-- Match identical cards by occurrence so a reorder or a single edit does
-- not reset the rest of the deck. A temporary prefix makes swaps safe
-- under the unique key. Only changed positions need writes.
CREATE TRIGGER move_card_progress AFTER UPDATE OF cards_json ON decks
WHEN OLD.cards_json <> NEW.cards_json
  AND EXISTS (SELECT 1 FROM learning_path_word_progress WHERE deck_id = OLD.id)
BEGIN
  UPDATE learning_path_word_progress
  SET term = CASE WHEN moved.new_key IS NULL THEN 'drop:' || term ELSE 'move:' || moved.new_key END
  FROM (
    SELECT before_card.key AS old_key, after_card.key AS new_key
    FROM (SELECT key, value, row_number() OVER (PARTITION BY value ORDER BY key) AS occurrence
          FROM json_each(OLD.cards_json)) before_card
    LEFT JOIN (SELECT key, value, row_number() OVER (PARTITION BY value ORDER BY key) AS occurrence
          FROM json_each(NEW.cards_json)) after_card
      ON before_card.value = after_card.value AND before_card.occurrence = after_card.occurrence
    WHERE before_card.key IS NOT after_card.key
  ) moved
  WHERE deck_id = OLD.id AND term = CAST(moved.old_key AS TEXT);
  DELETE FROM learning_path_word_progress WHERE deck_id = OLD.id AND term LIKE 'drop:%';
  UPDATE learning_path_word_progress SET term = substr(term, 6) WHERE deck_id = OLD.id AND term LIKE 'move:%';
END;
