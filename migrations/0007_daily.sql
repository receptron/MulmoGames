-- A day's play the site holds itself (share/held.ts; AUTH_AND_URL_PLAN.md, section 6): a game whose day has a secret
-- — the word of a word game — is played here, an input at a time, so the secret is never on a page. One play a
-- person a day: there is no second.
CREATE TABLE daily_attempts (
  game_id    TEXT NOT NULL,
  daily_key  TEXT NOT NULL,               -- the day, UTC: 2026-12-08
  user_id    TEXT NOT NULL REFERENCES users (id),
  state_json TEXT NOT NULL,               -- the play as it stands: the engine's state, the secret in it
  inputs     INTEGER NOT NULL DEFAULT 0,  -- how many inputs made it: two sent at once cannot both be the next
  status     TEXT NOT NULL DEFAULT 'playing', -- playing | win | lose | end
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (game_id, daily_key, user_id)
);
