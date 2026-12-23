-- One shared copy per dictionary entry. No account, deck or study history.
CREATE TABLE pronunciation_clips (
  id INTEGER PRIMARY KEY,
  word TEXT NOT NULL UNIQUE,
  mp3 BLOB NOT NULL CHECK (length(mp3) BETWEEN 1 AND 16384)
);

-- Bound the audio payload to 6,000 short clips (under 94 MiB).
CREATE TRIGGER pronunciation_cache_limit AFTER INSERT ON pronunciation_clips
BEGIN
  DELETE FROM pronunciation_clips WHERE id <= NEW.id - 6000;
END;

CREATE TABLE pronunciation_budget (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  day TEXT NOT NULL,
  characters INTEGER NOT NULL
);

-- Coordinate a cold cache miss even if classmates hit different Workers.
CREATE TABLE pronunciation_pending (
  word TEXT PRIMARY KEY,
  expires_at INTEGER NOT NULL
);
