-- Changes recorded under a binder's old folder-style name (binders/Sorted) belong to the binder renamed to its
-- last part (Sorted), when exactly one of the person's binders has that name.
UPDATE collection_events SET collection_id = (
  SELECT c.id FROM collections c
  WHERE c.user_id = collection_events.user_id
    AND c.name = replace(collection_events.collection_name,
                         rtrim(collection_events.collection_name, replace(collection_events.collection_name, '/', '')),
                         '')
)
WHERE collection_id IS NULL
  AND instr(collection_name, '/') > 0
  AND (SELECT COUNT(*) FROM collections c
       WHERE c.user_id = collection_events.user_id
         AND c.name = replace(collection_events.collection_name,
                              rtrim(collection_events.collection_name, replace(collection_events.collection_name, '/', '')),
                              '')) = 1;

-- What nothing reads any more (#59): deck sources, the ManaBox deck-row flag (a binder's kind says it),
-- reserved accounts, and migration 0010's bookkeeping.
ALTER TABLE decks DROP COLUMN source_collection_ids;
ALTER TABLE collection_entries DROP COLUMN in_deck_binder;
ALTER TABLE users DROP COLUMN pending;
DROP TABLE manabox_binder_splits;
