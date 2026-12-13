ALTER TABLE uploaded_photos ADD COLUMN unused_since INTEGER;

-- Old uploads have no history of when their last card was edited.
-- Give them a full grace period before the first cleanup.
UPDATE uploaded_photos SET unused_since = CAST(unixepoch('subsec') * 1000 AS INTEGER);
CREATE INDEX photos_unused ON uploaded_photos(unused_since, id) WHERE unused_since IS NOT NULL;

CREATE TABLE deck_photos (
  deck_id TEXT NOT NULL REFERENCES decks(id) ON DELETE CASCADE,
  photo_id TEXT NOT NULL REFERENCES uploaded_photos(id),
  PRIMARY KEY (deck_id, photo_id)
);
CREATE INDEX deck_photos_by_photo ON deck_photos(photo_id, deck_id);

-- Keep one link per deck, even when a photo appears on several cards or sides.
CREATE VIEW card_photo_links AS
SELECT DISTINCT d.id AS deck_id, substr(field.value, length('/api/images/photos/') + 1) AS photo_id
FROM decks d, json_each(d.cards_json) card, json_each(card.value) field
WHERE field.key IN ('termImageUrl', 'imageUrl') AND field.value GLOB '/api/images/photos/*';

CREATE TRIGGER photo_uploaded AFTER INSERT ON uploaded_photos
BEGIN
  UPDATE uploaded_photos SET unused_since = NEW.created_at WHERE id = NEW.id;
END;

-- Validate and attach in the same write as the deck, including during cleanup.
CREATE TRIGGER photo_attached AFTER INSERT ON deck_photos
BEGIN
  SELECT RAISE(ABORT, 'cardly_photo_unavailable') WHERE NOT EXISTS (
    SELECT 1 FROM uploaded_photos p JOIN decks d ON d.owner_id = p.owner_id
    WHERE d.id = NEW.deck_id AND p.id = NEW.photo_id AND p.stored = 1
  );
  UPDATE uploaded_photos SET unused_since = NULL WHERE id = NEW.photo_id;
END;

CREATE TRIGGER photo_detached AFTER DELETE ON deck_photos
WHEN NOT EXISTS (SELECT 1 FROM deck_photos WHERE photo_id = OLD.photo_id)
BEGIN
  UPDATE uploaded_photos SET unused_since = CAST(unixepoch('subsec') * 1000 AS INTEGER)
    WHERE id = OLD.photo_id;
END;

INSERT INTO deck_photos (deck_id, photo_id) SELECT deck_id, photo_id FROM card_photo_links;

CREATE TRIGGER deck_created_photos AFTER INSERT ON decks
BEGIN
  INSERT INTO deck_photos (deck_id, photo_id)
    SELECT deck_id, photo_id FROM card_photo_links WHERE deck_id = NEW.id;
END;

CREATE TRIGGER deck_updated_photos AFTER UPDATE OF cards_json ON decks
WHEN NEW.cards_json <> OLD.cards_json
BEGIN
  DELETE FROM deck_photos WHERE deck_id = NEW.id
    AND photo_id NOT IN (SELECT photo_id FROM card_photo_links WHERE deck_id = NEW.id);
  INSERT INTO deck_photos (deck_id, photo_id)
    SELECT deck_id, photo_id FROM card_photo_links WHERE deck_id = NEW.id
    ON CONFLICT DO NOTHING;
END;

-- An id is retired permanently before R2 deletion. Keep it until R2 confirms.
CREATE TABLE pending_photo_deletions (id TEXT PRIMARY KEY NOT NULL);
CREATE TRIGGER photo_retired AFTER DELETE ON uploaded_photos
BEGIN
  INSERT INTO pending_photo_deletions (id) VALUES (OLD.id);
END;
