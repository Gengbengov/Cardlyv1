-- A membership can be revoked without exposing anyone's email or provider id.
ALTER TABLE group_members ADD COLUMN membership_id TEXT;
UPDATE group_members SET membership_id = lower(hex(randomblob(16)));
CREATE UNIQUE INDEX membership_public ON group_members(membership_id);
