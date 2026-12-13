CREATE TABLE study_groups (
  id TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  invite_token TEXT NOT NULL UNIQUE
);
CREATE INDEX study_groups_owner ON study_groups(owner_id);

CREATE TABLE group_members (
  group_id TEXT NOT NULL REFERENCES study_groups(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (group_id, user_id)
);
CREATE INDEX group_members_user ON group_members(user_id, group_id);

CREATE TABLE group_decks (
  group_id TEXT NOT NULL REFERENCES study_groups(id) ON DELETE CASCADE,
  deck_id TEXT NOT NULL REFERENCES decks(id) ON DELETE CASCADE,
  PRIMARY KEY (group_id, deck_id)
);
CREATE INDEX group_decks_deck ON group_decks(deck_id, group_id);

ALTER TABLE study_runs ADD COLUMN learner_id TEXT REFERENCES users(id) ON DELETE CASCADE;
UPDATE study_runs SET learner_id = (SELECT owner_id FROM decks WHERE decks.id = study_runs.deck_id);
CREATE INDEX study_runs_learner ON study_runs(learner_id, deck_id, revision, completed_at DESC, id DESC);
