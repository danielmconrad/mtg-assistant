-- Decks name binders by id, so a binder can be renamed without touching any deck. collection_id is a built
-- deck's own binder (it was the doc's collection_destination path); source_collection_ids is the JSON array of
-- binders a deck reads its cards from (it was the doc's collection_source path patterns), null for every
-- binder. The doc fields stay until the next migration, so code still reading them keeps working meanwhile.
ALTER TABLE decks ADD COLUMN collection_id TEXT;
ALTER TABLE decks ADD COLUMN source_collection_ids TEXT;

-- The binder at the deck's path, or, when a rename left the path behind, the person's deck binder named
-- like the deck.
UPDATE decks SET collection_id = COALESCE(
  (SELECT c.id FROM collections c
   WHERE c.user_id = decks.user_id AND c.path = json_extract(decks.doc, '$.collection_destination')),
  (SELECT c.id FROM collections c
   WHERE c.user_id = decks.user_id AND c.kind = 'deck' AND c.name = decks.name
     AND (SELECT COUNT(*) FROM collections n
          WHERE n.user_id = decks.user_id AND n.kind = 'deck' AND n.name = decks.name) = 1)
)
WHERE json_extract(doc, '$.collection_destination') IS NOT NULL;

-- The binders whose paths a pattern matches. GLOB's * also spans folders, so it keeps at least what
-- mtg-manager's globs matched.
UPDATE decks SET source_collection_ids = (
  SELECT json_group_array(c.id) FROM collections c
  WHERE c.user_id = decks.user_id
    AND EXISTS (SELECT 1 FROM json_each(decks.doc, '$.collection_source') p WHERE c.path GLOB p.value)
)
WHERE json_type(doc, '$.collection_source') = 'array';

-- Patterns that match every binder mean every binder, including ones made later. Patterns that match none
-- (their binders were renamed or deleted) fall back to every binder too, rather than leaving the deck no cards.
UPDATE decks SET source_collection_ids = NULL
WHERE source_collection_ids IS NOT NULL
  AND (json_array_length(source_collection_ids) = 0
       OR json_array_length(source_collection_ids) =
          (SELECT COUNT(*) FROM collections c WHERE c.user_id = decks.user_id));
