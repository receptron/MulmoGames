-- A maker's page and what is on it (PLAY_MAKE_SHARE_PLAN.md, Phase 2).

-- A work is on its maker's page, and on any list, only when its maker put it there: 0 from the start.
ALTER TABLE game_stats ADD COLUMN shown INTEGER NOT NULL DEFAULT 0;
-- What kind of work it is ('novel', 'rpg', 'game'), worked out from its documents; NULL until it has been.
ALTER TABLE game_stats ADD COLUMN kind TEXT;
-- 1: it has a cover picture (at /api/games/<id>/cover).
ALTER TABLE game_stats ADD COLUMN cover INTEGER NOT NULL DEFAULT 0;
CREATE INDEX game_stats_shown ON game_stats (owner_id, shown, published_at DESC);

-- When somebody last looked at what was liked and said of their works: what came after is news to them.
ALTER TABLE users ADD COLUMN news_seen_at TEXT;
