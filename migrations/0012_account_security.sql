ALTER TABLE users ADD COLUMN email_verified_at INTEGER;

-- The public id is only for managing sessions, never for authentication.
ALTER TABLE sessions ADD COLUMN public_id TEXT;
ALTER TABLE sessions ADD COLUMN device TEXT;
UPDATE sessions SET public_id = lower(hex(randomblob(16)));
CREATE UNIQUE INDEX sessions_public ON sessions(public_id);
CREATE INDEX sessions_user ON sessions(user_id, expires_at);

CREATE TABLE auth_codes (
  key_hash TEXT PRIMARY KEY NOT NULL,
  user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  challenge_hash TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  issued_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5)
);
CREATE INDEX auth_codes_expiry ON auth_codes(expires_at);
CREATE INDEX auth_codes_user ON auth_codes(user_id);

CREATE TABLE auth_mail_quota (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  day INTEGER NOT NULL,
  uses INTEGER NOT NULL
);

-- Revoke sessions and recovery codes in the same transaction as the password update.
CREATE TRIGGER revoke_on_password_change
AFTER UPDATE OF password_hash ON users
WHEN OLD.password_hash IS NOT NEW.password_hash
BEGIN
  DELETE FROM sessions WHERE user_id = NEW.id;
  DELETE FROM auth_codes WHERE user_id = NEW.id;
END;
