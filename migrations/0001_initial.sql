CREATE TABLE users (
  id TEXT PRIMARY KEY NOT NULL,
  email TEXT NOT NULL,
  name TEXT NOT NULL
);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE INDEX sessions_expiry ON sessions(expires_at);

CREATE TABLE decks (
  id TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  cards_json TEXT NOT NULL,
  card_count INTEGER NOT NULL CHECK (card_count BETWEEN 1 AND 100),
  revision INTEGER NOT NULL DEFAULT 1,
  updated_at INTEGER NOT NULL
);
CREATE INDEX decks_owner_updated ON decks(owner_id, updated_at DESC, id DESC);

CREATE TABLE study_runs (
  id TEXT PRIMARY KEY NOT NULL,
  deck_id TEXT NOT NULL REFERENCES decks(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL,
  known INTEGER NOT NULL,
  total INTEGER NOT NULL,
  completed_at INTEGER NOT NULL
);
CREATE INDEX study_deck_revision ON study_runs(deck_id, revision, completed_at DESC);
