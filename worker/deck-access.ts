// The learner is always parameter ?1 and the deck is aliased as d.
export const deckAccess = `(d.owner_id = ?1 OR EXISTS (
  SELECT 1 FROM group_decks gd JOIN group_members gm ON gm.group_id = gd.group_id
  WHERE gd.deck_id = d.id AND gm.user_id = ?1
))`;
