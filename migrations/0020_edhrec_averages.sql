-- The average deck's card counts by type from a commander's EDHREC page, as JSON, for deck_stats to
-- compare with. Additive: pages cached before this have it null until refresh_edhrec fetches them again.
ALTER TABLE edhrec_pages ADD COLUMN averages TEXT;
