-- Reports by somebody signed in (AUTH_AND_URL_PLAN.md, section 6): of a shared game or of a comment, one a person a
-- thing. The keeper looks at them, most reported first.
CREATE TABLE reports (
  id               TEXT PRIMARY KEY,
  target_type      TEXT NOT NULL,         -- 'game' | 'comment'
  target_id        TEXT NOT NULL,
  reporter_user_id TEXT NOT NULL REFERENCES users(id),
  reason           TEXT NOT NULL,         -- 'inappropriate' | 'spam' | 'harassment' | 'copyright' | 'other'
  detail           TEXT,                  -- a few words more, at most 300 characters
  status           TEXT NOT NULL DEFAULT 'open', -- 'open' | 'dismissed' | 'actioned'
  created_at       TEXT NOT NULL,
  UNIQUE (target_type, target_id, reporter_user_id)
);
CREATE INDEX reports_open ON reports (status, target_type, target_id);
