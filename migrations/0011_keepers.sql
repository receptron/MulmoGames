-- The keepers' picks and what they set (PLAY_MAKE_SHARE_PLAN.md, Phase 3).

-- When a keeper chose a work for the site's lists; NULL for one not chosen. A work is on a list only while its
-- maker shows it (`shown`), so a pick of a work taken off its maker's page lists nothing.
ALTER TABLE game_stats ADD COLUMN picked_at TEXT;
CREATE INDEX game_stats_lists ON game_stats (shown, kind, picked_at DESC);

-- What the keepers set for the whole site, by name: `listByPoints` ('off', 'auto', 'approve'), `minPoints`.
CREATE TABLE site_settings (
  name       TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
