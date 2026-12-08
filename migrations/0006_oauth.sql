-- An assistant signed in for somebody (share/oauth.ts; AUTH_AND_URL_PLAN.md, section 4): this site is the
-- authorization server for its own MCP server. Nothing here is a secret as it is kept: a code and a token are kept
-- as their SHA-256.

-- An assistant's host that registered itself (RFC 7591). It holds no secret: what it proves is PKCE's.
CREATE TABLE oauth_clients (
  client_id     TEXT PRIMARY KEY,
  client_name   TEXT,
  redirect_uris TEXT NOT NULL,            -- JSON array of the addresses a code may be sent to, each matched exactly
  created_at    TEXT NOT NULL
);

-- What a host asked for, while somebody signs in and says yes or no: ten minutes.
CREATE TABLE oauth_requests (
  id             TEXT PRIMARY KEY,
  client_id      TEXT NOT NULL,
  redirect_uri   TEXT NOT NULL,
  code_challenge TEXT NOT NULL,
  state          TEXT,
  expires_at     INTEGER NOT NULL         -- seconds since 1970
);

-- A code, given once and good for five minutes.
CREATE TABLE oauth_codes (
  code_hash      TEXT PRIMARY KEY,
  client_id      TEXT NOT NULL,
  user_id        TEXT NOT NULL REFERENCES users(id),
  redirect_uri   TEXT NOT NULL,
  code_challenge TEXT NOT NULL,
  resource       TEXT NOT NULL,           -- the MCP server it is for: the site's own, as the site was reached
  expires_at     INTEGER NOT NULL
);

-- What the host then sends with each call: thirty days.
CREATE TABLE oauth_tokens (
  token_hash TEXT PRIMARY KEY,
  client_id  TEXT NOT NULL,
  user_id    TEXT NOT NULL REFERENCES users(id),
  resource   TEXT NOT NULL,               -- good at this MCP server alone, though another site keeps the same tables
  expires_at INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX oauth_tokens_user ON oauth_tokens (user_id);
