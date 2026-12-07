-- The boards of scores (share/leaderboard.ts). Applied with `wrangler d1 migrations apply`; the tests run this file
-- as it is in SQLite.

-- Who plays: the hash of the key they hold, and the name they chose with their first score.
CREATE TABLE players (
  owner_id   TEXT PRIMARY KEY,
  name       TEXT NOT NULL,
  plain      TEXT NOT NULL UNIQUE, -- the name as it is compared: 'Ｓａｔｏ' and 'sato' are one
  created_at TEXT NOT NULL
);

-- A play that was played again by the service and stands: each player's best on each board, with its inputs.
CREATE TABLE runs (
  id         TEXT PRIMARY KEY,         -- 12 letters drawn at random
  game_id    TEXT NOT NULL,
  level_idx  INTEGER NOT NULL,         -- counted from 0
  daily_key  TEXT NOT NULL DEFAULT '', -- '' is the board of all time; '2026-12-06' a day's
  owner_id   TEXT NOT NULL,
  metric     REAL NOT NULL,            -- the score the play ended with, worked out by the service
  seed       INTEGER,                  -- what the board was dealt from, where a game deals one
  inputs     INTEGER NOT NULL,
  replay     TEXT NOT NULL,            -- the inputs as they were sent (JSON; runs of one input written once)
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX runs_owner ON runs (game_id, level_idx, daily_key, owner_id);
CREATE INDEX runs_board ON runs (game_id, level_idx, daily_key, metric, created_at);

-- How many plays one address sent in a day (the hash of the address with the day, never the address).
CREATE TABLE sent (
  key   TEXT PRIMARY KEY,
  day   TEXT NOT NULL,
  count INTEGER NOT NULL
);
