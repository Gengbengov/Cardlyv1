ALTER TABLE users ADD COLUMN password_hash TEXT;

CREATE UNIQUE INDEX users_password_email ON users(email COLLATE NOCASE)
  WHERE password_hash IS NOT NULL;

CREATE TABLE auth_attempts (
  key_hash TEXT PRIMARY KEY NOT NULL,
  window INTEGER NOT NULL,
  uses INTEGER NOT NULL CHECK (uses > 0)
);

CREATE INDEX auth_attempts_window ON auth_attempts(window);
