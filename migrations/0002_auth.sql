-- Signing in with X (share/auth.ts; AUTH_AND_URL_PLAN.md, Phase 1). Applied with `wrangler d1 migrations apply`; the
-- tests run this file as it is in SQLite. Only what signing in needs is here: the tables of likes, comments and
-- points come with the changes that use them.

-- Somebody who signed in. Theirs is whatever is kept under `id`, never under the handle: a handle changes.
CREATE TABLE users (
  id           TEXT PRIMARY KEY,     -- 16 letters drawn at random
  handle       TEXT NOT NULL,        -- their X username as X writes it, as of their last sign-in
  handle_lower TEXT NOT NULL UNIQUE, -- the handle as it is looked up
  display_name TEXT NOT NULL,
  avatar_url   TEXT,
  blocked      INTEGER NOT NULL DEFAULT 0, -- 1: set aside by whoever runs the site
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL
);

-- Which account elsewhere a user is. X today; another provider is another row, with no change to the tables.
CREATE TABLE identities (
  provider            TEXT NOT NULL, -- 'x'
  provider_sub        TEXT NOT NULL, -- X's own number for the account: it never changes
  provider_created_at TEXT,          -- when the account was made there
  user_id             TEXT NOT NULL REFERENCES users(id),
  created_at          TEXT NOT NULL,
  PRIMARY KEY (provider, provider_sub)
);

-- A browser that is signed in. The cookie holds a token; only its SHA-256 is kept.
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id),
  expires_at INTEGER NOT NULL, -- seconds since 1970
  created_at TEXT NOT NULL
);
CREATE INDEX sessions_user ON sessions (user_id);
