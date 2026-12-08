-- Likes and comments on shared games (AUTH_AND_URL_PLAN.md, sections 5 and 6), and what a game has earned of them.
-- A shared game itself is kept elsewhere (the store of shared games); these are about it, by its id.

-- A game of somebody signed in, as the community sees it: what it earned its maker, and whether it is shown on the
-- front page. A game shared with a key has no row: nobody earns from it and it is listed nowhere.
CREATE TABLE game_stats (
  game_id       TEXT PRIMARY KEY,
  owner_id      TEXT NOT NULL REFERENCES users(id),
  title         TEXT NOT NULL,
  points        INTEGER NOT NULL DEFAULT 0,
  like_count    INTEGER NOT NULL DEFAULT 0,
  comment_count INTEGER NOT NULL DEFAULT 0,
  hidden        INTEGER NOT NULL DEFAULT 0, -- 1: kept off the front page by the keeper
  published_at  TEXT NOT NULL,
  listed_at     TEXT                        -- when its points first reached what the front page asks
);
CREATE INDEX game_stats_homepage ON game_stats (hidden, points DESC, listed_at DESC);
CREATE INDEX game_stats_owner ON game_stats (owner_id, published_at DESC);

-- One like a user a game.
CREATE TABLE likes (
  game_id    TEXT NOT NULL,
  user_id    TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  PRIMARY KEY (game_id, user_id)
);

-- Plain text, 1 to 500 characters. One that is deleted stays, marked, and is shown to nobody.
CREATE TABLE comments (
  id         TEXT PRIMARY KEY,
  game_id    TEXT NOT NULL,
  user_id    TEXT NOT NULL REFERENCES users(id),
  body       TEXT NOT NULL,
  created_at TEXT NOT NULL,
  deleted_at TEXT
);
CREATE INDEX comments_game ON comments (game_id, created_at DESC);
CREATE INDEX comments_user ON comments (user_id, created_at DESC);
