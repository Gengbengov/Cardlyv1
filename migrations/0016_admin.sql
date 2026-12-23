-- An old session remains valid for study, but cannot prove a recent login.
ALTER TABLE sessions ADD COLUMN authenticated_at INTEGER;
ALTER TABLE users ADD COLUMN registered_at INTEGER;
CREATE INDEX users_registered ON users(registered_at DESC, id);
CREATE INDEX study_runs_recent ON study_runs(completed_at, learner_id);
CREATE INDEX study_activity_recent ON study_activity(completed_at, learner_id);
