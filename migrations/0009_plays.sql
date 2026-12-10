-- Who played a shared game, and how far people get on the way from playing one to making one
-- (PLAY_MAKE_SHARE_PLAN.md, sections 3.2 and 3.9).

-- Somebody signed in played a game: a like and a comment are theirs only then. Said by the page that played it
-- (a novel read to an end, a game ended or played a while) — the page's word, not proof.
CREATE TABLE plays (
  game_id    TEXT NOT NULL,
  user_id    TEXT NOT NULL REFERENCES users(id),
  ended      INTEGER NOT NULL DEFAULT 0, -- 1: the play reached an end
  created_at TEXT NOT NULL,
  PRIMARY KEY (game_id, user_id)
);

-- How many times a day a game's page was opened, played to an end, shared on, and left for making one's own.
-- A count and nothing else: no person, no address.
CREATE TABLE path_counts (
  day     TEXT NOT NULL,    -- UTC, 2026-12-09
  game_id TEXT NOT NULL,
  what    TEXT NOT NULL,    -- open | end | share | make
  n       INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, game_id, what)
);
