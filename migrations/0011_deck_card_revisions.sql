-- Editing the title or description still advances the optimistic lock, but
-- exercises and scores belong to the last revision that changed the cards.
ALTER TABLE decks ADD COLUMN cards_revision INTEGER NOT NULL DEFAULT 1;
UPDATE decks SET cards_revision = revision WHERE revision <> 1;
