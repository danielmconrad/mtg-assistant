-- Shared report pages: a frozen snapshot of a page in R2 (r2_key), opened by anyone holding its link
-- (/share?key=...). Only the key's SHA-256 is kept, so the table can't give a working link back; id is
-- the public handle the owner lists and revokes it by. Revoking or expiry deletes the row and the object.
CREATE TABLE report_shares (
  id TEXT PRIMARY KEY,
  key_hash TEXT NOT NULL UNIQUE,
  user_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  deck_slug TEXT NOT NULL,
  title TEXT NOT NULL,
  pricing TEXT NOT NULL,
  size INTEGER NOT NULL,
  r2_key TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  views INTEGER NOT NULL DEFAULT 0,
  last_viewed_at INTEGER
);

CREATE INDEX report_shares_user ON report_shares (user_id, expires_at);
