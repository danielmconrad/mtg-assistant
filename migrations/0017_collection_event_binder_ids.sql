-- A change names its binder by id, so a binder's history survives a rename. collection_name stays as the
-- name the binder had when the change was made, for binders since deleted. Changes made before this are
-- linked to a binder that still has the name they were made under; changes to binders renamed or deleted
-- since keep only their name.
ALTER TABLE collection_events ADD COLUMN collection_id TEXT;

UPDATE collection_events SET collection_id = (
  SELECT c.id FROM collections c
  WHERE c.user_id = collection_events.user_id AND c.name = collection_events.collection_name
)
WHERE collection_id IS NULL;
