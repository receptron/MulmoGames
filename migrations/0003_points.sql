-- Points (AUTH_AND_URL_PLAN.md, section 5): a ledger that is only ever added to, in two purses kept apart —
-- 'player' (what a play that was played again here earned) and 'creator' (what a shared game earned its maker).
-- A balance is the sum of its rows; the two columns on users hold those sums so a page need not add them up.
ALTER TABLE users ADD COLUMN creator_points INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN player_points INTEGER NOT NULL DEFAULT 0;

CREATE TABLE point_ledger (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id),
  bucket     TEXT NOT NULL,               -- 'creator' | 'player'
  actor_id   TEXT REFERENCES users(id),   -- whose like or comment it was; NULL for an achievement
  game_id    TEXT,
  kind       TEXT NOT NULL,               -- 'earn_achievement' | 'earn_like' | 'revoke_like' | …
  source_key TEXT,                        -- what it was for: 'achieve:<game>:<milestone>:<user>'
  delta      INTEGER NOT NULL,
  status     TEXT NOT NULL DEFAULT 'pending', -- 'pending' | 'confirmed' | 'void'
  created_at TEXT NOT NULL
);
CREATE INDEX point_ledger_user ON point_ledger (user_id, bucket, created_at DESC);
CREATE INDEX point_ledger_source ON point_ledger (source_key);
-- An achievement is earned once, whatever is sent how often or how close together.
CREATE UNIQUE INDEX point_ledger_achieved ON point_ledger (source_key) WHERE kind = 'earn_achievement';
