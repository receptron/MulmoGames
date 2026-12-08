-- Points asked to be turned into something (share/redeem.ts; AUTH_AND_URL_PLAN.md, section 5): creator points
-- alone. A request stands only with its hold in the ledger (kind 'redeem_hold', source_key 'redeem:<id>'): the hold
-- is what takes the points, written by one statement that checks there are enough; a request refused is given them
-- back by a row of its own ('redeem_refund', source_key 'refund:<id>').
CREATE TABLE redemptions (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users (id),
  bucket     TEXT NOT NULL DEFAULT 'creator',
  points     INTEGER NOT NULL,
  reward     TEXT NOT NULL,               -- the reward's id as the site named it then
  label      TEXT NOT NULL,               -- and its words then: what was asked for stays readable
  status     TEXT NOT NULL DEFAULT 'requested', -- 'requested' | 'approved' | 'fulfilled' | 'rejected'
  note       TEXT,                        -- the keeper's word to whoever asked
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX redemptions_user ON redemptions (user_id, created_at DESC);
CREATE INDEX redemptions_open ON redemptions (status, created_at);
-- A request is given back once, however often the keeper says so.
CREATE UNIQUE INDEX point_ledger_refunded ON point_ledger (source_key) WHERE kind = 'redeem_refund';
CREATE UNIQUE INDEX point_ledger_held ON point_ledger (source_key) WHERE kind = 'redeem_hold';
