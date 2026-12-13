CREATE TABLE photo_upload_quota (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  day INTEGER NOT NULL,
  uses INTEGER NOT NULL
);

CREATE TABLE uploaded_photos (
  id TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  content_hash TEXT NOT NULL,
  byte_size INTEGER NOT NULL CHECK (byte_size BETWEEN 1 AND 204800),
  stored INTEGER NOT NULL DEFAULT 0 CHECK (stored IN (0, 1)),
  created_at INTEGER NOT NULL,
  UNIQUE (owner_id, content_hash)
);
