CREATE TABLE google_image_search_quota (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  day INTEGER NOT NULL,
  uses INTEGER NOT NULL
);
