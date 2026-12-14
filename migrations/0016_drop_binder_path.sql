-- Binders are named by id everywhere (0015), so their paths go. First, 0015's backfill once more for any deck
-- the code before it saved while 0015 was deploying: a built deck without its binder's id, or sources still
-- held only as paths. Then the doc fields 0015 replaced, and the path column itself.
UPDATE decks SET collection_id = COALESCE(
  (SELECT c.id FROM collections c
   WHERE c.user_id = decks.user_id AND c.path = json_extract(decks.doc, '$.collection_destination')),
  (SELECT c.id FROM collections c
   WHERE c.user_id = decks.user_id AND c.kind = 'deck' AND c.name = decks.name
     AND (SELECT COUNT(*) FROM collections n
          WHERE n.user_id = decks.user_id AND n.kind = 'deck' AND n.name = decks.name) = 1)
)
WHERE collection_id IS NULL AND json_extract(doc, '$.collection_destination') IS NOT NULL;

UPDATE decks SET source_collection_ids = (
  SELECT json_group_array(c.id) FROM collections c
  WHERE c.user_id = decks.user_id
    AND EXISTS (SELECT 1 FROM json_each(decks.doc, '$.collection_source') p WHERE c.path GLOB p.value)
)
WHERE source_collection_ids IS NULL AND json_type(doc, '$.collection_source') = 'array';

UPDATE decks SET source_collection_ids = NULL
WHERE source_collection_ids IS NOT NULL
  AND (json_array_length(source_collection_ids) = 0
       OR json_array_length(source_collection_ids) =
          (SELECT COUNT(*) FROM collections c WHERE c.user_id = decks.user_id));

UPDATE decks SET doc = json_remove(doc, '$.collection_destination', '$.collection_source')
WHERE json_extract(doc, '$.collection_destination') IS NOT NULL OR json_type(doc, '$.collection_source') IS NOT NULL;

ALTER TABLE collections DROP COLUMN path;
