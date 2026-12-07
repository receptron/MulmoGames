# MulmoGames Auth, URL & Community Plan (`mulmogames.com`)

## 1. Goals & Permission Matrix

Move published games to **`https://mulmogames.com/games/{user_id}/{game_id}`** and introduce **X (Twitter) Login** as the single, zero-friction identity provider.

| Action | Login Required? | Notes |
| --- | --- | --- |
| Play any game (`/games/{user_id}/{game_id}`, `/p/{id}`, front page) | **No** | Anyone can play immediately |
| Preview / check a game in ChatGPT (`check_game`, `play_game`, `show_game`) | **No** | Try before signing in |
| **Publish / delete a game** (`share_game` or `/make`) | **Yes (X Login)** | Published at `mulmogames.com/games/{x_username}/{game_id}` |
| **Submit a high score** (Leaderboard) | **Yes (X Login)** | Displayed as `@username` linked to `https://x.com/{username}` |
| **Post / delete a comment or Like** on a game page | **Yes (X Login)** | Likes & comments earn **Creator Points** for the game's author; comments deletable by commenter, game author, or admin |

### Why X-only Login (for now)?
- **`{user_id}` is decided automatically**: X's `@username` becomes `{user_id}` on first login — no extra handle-picker screen.
- **Natural social attribution**: `mulmogames.com/games/snakajima/foghorn-night` immediately identifies the creator and links to `https://x.com/snakajima`.
- **Simple operations**: Single OAuth 2.0 PKCE provider (no Apple Developer key rotation or Google OAuth review).
- **Future-proof schema**: Storing `users` separately from `identities(provider, provider_sub, user_id)` allows adding Google/Apple later with zero schema migration.

---

## 2. URL & Routing Design (`mulmogames.com`)

| Route | Purpose |
| --- | --- |
| `GET /games/{username}/{game_id}` | Canonical game page (dynamic OGP + game player + creator badge + comments). |
| `GET /games/{username}` | Creator's profile / list of published games (optional follow-up). |
| `GET /p/{game_id}` | Legacy URL. Continues to work for older anonymous games; **301 redirects** to `/games/{current_username}/{game_id}` if the game belongs to an X user. |

### Handling X `@username` Changes Safely
- **Ownership is NEVER keyed by `username`.** It is always keyed by our internal `users.id` (linked to X's immutable numeric `user.id` in `identities`).
- When a user logs in again after changing `@old` → `@new`, `users.handle` is updated to `new`.
- Because `game_id` is globally unique, `GET /games/{any_username}/{game_id}` looks up the game by `game_id`:
  - If `{any_username}` (case-insensitive) does not match the owner's current `users.handle`, it responds with **301 Redirect** to `/games/{current_handle}/{game_id}`.
  - Even if someone else later claims `@old` on X, they can never edit or delete the original author's games.

---

## 3. X OAuth 2.0 (PKCE) Web Login

### Endpoints (`functions/api/[[path]].ts` → `share/auth.ts`)
- `GET /api/auth/x/start?next=/games/...`
  - Generates cryptographic `state` and PKCE `code_verifier` / `code_challenge` (S256).
  - Stores `{ state, code_verifier, next }` in a short-lived `HttpOnly; Secure; SameSite=Lax` cookie (`__Host-mg_oauth`, 10 min TTL).
  - Redirects to `https://x.com/i/oauth2/authorize` with `scope=users.read` (minimum scope needed; works on X Free tier).
- `GET /api/auth/x/callback?code=...&state=...`
  - Verifies `state` against `__Host-mg_oauth` cookie and clears it.
  - Exchanges `code` + `code_verifier` at `https://api.x.com/2/oauth2/token`.
  - Calls `GET https://api.x.com/2/users/me?user.fields=profile_image_url` to retrieve `{ id, username, name, profile_image_url }`.
  - **Discards the X access token immediately** (we never store X tokens or post on the user's behalf).
  - Upserts `users` + `identities` in D1.
  - Issues our own session cookie (`__Host-mg_session`, `HttpOnly; Secure; SameSite=Lax`, 30-day rolling TTL, stored hashed in D1 `sessions`).
  - Redirects to validated same-origin `next` path (default `/`).
- `GET /api/auth/me`
  - Returns `{ user: { id, handle, displayName, avatarUrl } }` or `{ user: null }`.
- `POST /api/auth/logout`
  - Deletes session row from D1 and clears `__Host-mg_session`.

### Required Cloudflare Secrets
- `X_CLIENT_ID`
- `X_CLIENT_SECRET` (if confidential client in X Developer Portal)
- `AUTH_SECRET` (HMAC key for signing state/tokens)

---

## 4. ChatGPT MCP OAuth 2.1 Integration

So users can publish directly from ChatGPT to `mulmogames.com/games/{username}/{game_id}` without managing manual keys:

- **Discovery endpoints**:
  - `GET /.well-known/oauth-protected-resource` (RFC 9728): points to `https://mulmogames.com` as the authorization server.
  - `GET /.well-known/oauth-authorization-server` (RFC 8414): advertises `/oauth/register`, `/oauth/authorize`, `/oauth/token` with `code_challenge_methods_supported: ["S256"]`.
- **OAuth 2.1 endpoints**:
  - `POST /oauth/register`: Dynamic Client Registration (for ChatGPT / Claude MCP clients).
  - `GET /oauth/authorize`: If the user already has a valid `__Host-mg_session`, shows a simple consent button ("Connect MulmoGames as `@username`"); otherwise redirects through `/api/auth/x/start` and returns here. Issues a 5-minute single-use `code`.
  - `POST /oauth/token`: Validates PKCE `code_verifier` and returns a Bearer `access_token` (hashed in D1 `oauth_tokens`, 30-day TTL).
- **Tool behavior**:
  - `check_game`, `play_game`, `show_game`, `upload_image`: work with or without a Bearer token.
  - `share_game`: requires a valid Bearer token. If unauthenticated, returns an MCP `401` / tool error prompting the user to sign in with X via `https://mulmogames.com`. When authenticated, publishes directly under `mulmogames.com/games/{username}/{game_id}` with no manual `key` required.

---

## 5. D1 Database Schema (`migrations/0002_auth_and_comments.sql`)

Uses the existing Cloudflare D1 binding (or a dedicated `DB` / `SCORES` D1 database):

```sql
-- Canonical MulmoGames user (handle syncs from X @username on login)
CREATE TABLE users (
  id             TEXT PRIMARY KEY,          -- random 16-char ID
  handle         TEXT NOT NULL,             -- current X username (case-preserved)
  handle_lower   TEXT NOT NULL UNIQUE,      -- lowercase handle for lookup
  display_name   TEXT NOT NULL,
  avatar_url     TEXT,
  creator_points INTEGER NOT NULL DEFAULT 0,-- earned from likes & comments on published games (redeemable for gift cards first)
  player_points  INTEGER NOT NULL DEFAULT 0,-- earned from replay-verified achievements in official/featured games
  blocked        INTEGER NOT NULL DEFAULT 0,-- 1 = suspended by admin (cannot publish, comment, like, or redeem)
  created_at     TEXT NOT NULL,
  updated_at     TEXT NOT NULL
);

-- External login provider link (X now; Google/Apple can be added later)
CREATE TABLE identities (
  provider     TEXT NOT NULL,             -- 'x'
  provider_sub TEXT NOT NULL,             -- immutable numeric X user.id
  user_id      TEXT NOT NULL REFERENCES users(id),
  created_at   TEXT NOT NULL,
  PRIMARY KEY (provider, provider_sub)
);

-- Web login sessions (token stored as SHA-256 hex)
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id),
  expires_at INTEGER NOT NULL,            -- unix seconds
  created_at TEXT NOT NULL
);
CREATE INDEX sessions_user ON sessions (user_id);

-- MCP OAuth 2.1 tables
CREATE TABLE oauth_clients (
  client_id     TEXT PRIMARY KEY,
  client_name   TEXT,
  redirect_uris TEXT NOT NULL,            -- JSON array of allowed redirect URIs
  created_at    TEXT NOT NULL
);

CREATE TABLE oauth_codes (
  code_hash      TEXT PRIMARY KEY,
  client_id      TEXT NOT NULL,
  user_id        TEXT NOT NULL REFERENCES users(id),
  redirect_uri   TEXT NOT NULL,
  code_challenge TEXT NOT NULL,
  expires_at     INTEGER NOT NULL
);

CREATE TABLE oauth_tokens (
  token_hash TEXT PRIMARY KEY,
  client_id  TEXT NOT NULL,
  user_id    TEXT NOT NULL REFERENCES users(id),
  expires_at INTEGER NOT NULL,
  created_at TEXT NOT NULL
);

-- Published game metadata & community stats (powers homepage discovery once points >= threshold)
CREATE TABLE game_stats (
  game_id       TEXT PRIMARY KEY,
  owner_id      TEXT NOT NULL REFERENCES users(id),
  title         TEXT NOT NULL,
  points        INTEGER NOT NULL DEFAULT 0, -- confirmed + pending points earned by this game
  like_count    INTEGER NOT NULL DEFAULT 0,
  comment_count INTEGER NOT NULL DEFAULT 0,
  hidden        INTEGER NOT NULL DEFAULT 0, -- 1 = unlisted from homepage by admin moderation
  published_at  TEXT NOT NULL,
  listed_at     TEXT                        -- first timestamp when points crossed homepage threshold
);
CREATE INDEX game_stats_homepage ON game_stats (hidden, points DESC, listed_at DESC);
CREATE INDEX game_stats_owner ON game_stats (owner_id, published_at DESC);

-- Likes on published games (1 per user per game; awards creator points)
CREATE TABLE likes (
  game_id    TEXT NOT NULL,
  user_id    TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  PRIMARY KEY (game_id, user_id)
);
CREATE INDEX likes_game ON likes (game_id);

-- Comments on published games
CREATE TABLE comments (
  id         TEXT PRIMARY KEY,            -- 12-char random ID
  game_id    TEXT NOT NULL,
  user_id    TEXT NOT NULL REFERENCES users(id),
  body       TEXT NOT NULL,               -- plain text, 1..500 chars
  created_at TEXT NOT NULL,
  deleted_at TEXT
);
CREATE INDEX comments_game ON comments (game_id, created_at DESC);

-- Unified append-only point ledger with separate 'creator' and 'player' buckets
-- (fully auditable; gift card redemptions launch on the 'creator' bucket first)
CREATE TABLE point_ledger (
  id         TEXT PRIMARY KEY,            -- random 16-char ID
  user_id    TEXT NOT NULL REFERENCES users(id),
  bucket     TEXT NOT NULL,               -- 'creator' | 'player'
  actor_id   TEXT REFERENCES users(id),   -- NULL for achievements / redemptions / admin adjustments
  game_id    TEXT,
  kind       TEXT NOT NULL,               -- 'earn_like' | 'revoke_like' | 'earn_comment' | 'revoke_comment' | 'earn_achievement' | 'redeem_hold' | 'redeem_refund' | 'admin_adjust'
  source_key TEXT,                        -- e.g. 'like:<game_id>:<actor_id>' or 'achieve:<game_id>:<milestone>:<user_id>' for audit & idempotency
  delta      INTEGER NOT NULL,            -- positive for earn/refund, negative for revoke/redeem
  status     TEXT NOT NULL DEFAULT 'pending', -- 'pending' (vesting) | 'confirmed' (redeemable) | 'void'
  created_at TEXT NOT NULL
);
CREATE INDEX point_ledger_user ON point_ledger (user_id, bucket, created_at DESC);
CREATE INDEX point_ledger_source ON point_ledger (source_key);

-- User reports for inappropriate games or comments (1 report per user per target)
CREATE TABLE reports (
  id               TEXT PRIMARY KEY,      -- 12-char random ID
  target_type      TEXT NOT NULL,         -- 'game' | 'comment'
  target_id        TEXT NOT NULL,
  reporter_user_id TEXT NOT NULL REFERENCES users(id),
  reason           TEXT NOT NULL,         -- 'inappropriate' | 'spam' | 'harassment' | 'copyright' | 'other'
  detail           TEXT,                  -- optional short note (<= 300 chars)
  status           TEXT NOT NULL DEFAULT 'open', -- 'open' | 'dismissed' | 'actioned'
  created_at       TEXT NOT NULL,
  UNIQUE (target_type, target_id, reporter_user_id)
);
CREATE INDEX reports_open ON reports (status, target_type, target_id);

-- Future gift card redemption requests (launches on bucket = 'creator' first; atomic balance hold on request)
CREATE TABLE redemptions (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id),
  bucket     TEXT NOT NULL DEFAULT 'creator', -- 'creator' (initially creator points only)
  points     INTEGER NOT NULL,            -- points deducted
  reward     TEXT NOT NULL,               -- e.g. 'amazon_jp_500'
  status     TEXT NOT NULL DEFAULT 'requested', -- 'requested' | 'approved' | 'fulfilled' | 'rejected'
  note       TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX redemptions_user ON redemptions (user_id, created_at DESC);
```

---

## 6. Leaderboard & Comments Integration

### Leaderboard & Replay-Verified Achievement Bonus Points (`share/leaderboard.ts`)
- `GET /api/scores/...`: Public, no login required. Returns `@handle` and `xUrl` (`https://x.com/{handle}`) for X-authenticated runs.
- `POST /api/scores`: Requires valid `__Host-mg_session` (X login). Uses `owner_id = "u:" + user.id` and syncs `players.name = "@" + user.handle`.
- **Cheat-proof Achievement Bonuses**:
  - Because `POST /api/scores` already replays every submitted run deterministically on the server (`share/replay.ts`), official/featured games can define server-side milestones:
    - **Score / milestone games (e.g. 2048)**: One-time bonus per user on first achievement (`achieve:2048:tile2048:<user_id>` when first creating a 2048 tile).
    - **Daily 24-hour games (SameGame, Sokoban / 倉庫番, Vexd)**:
      - **One new board/level every 24 hours** (`daily_key = YYYY-MM-DD`, using MulmoGames's existing `src/daily.ts` schedule).
      - **Today's clear = `+1 pt`** (one-time per game per day: `achieve:<game_id>:daily:<YYYY-MM-DD>:<user_id>`). For classic SameGame, clearing today's server-computed target score awards `+1 pt` while `#1 High Score` is recognized on the daily leaderboard for honor.
      - **Archive play**: Past days remain playable anytime for fun, but award **0 points** (only clearing while `daily_key === today` awards points).
      - **Level-pack bonus** (optional for curated Sokoban / Vexd packs): Extra bonus points one-time when all levels in a package are cleared (`achieve:<game_id>:pack:<pack_id>:<user_id>`).
    - **Daily Wordle (1 puzzle/day, single attempt — no second chance)**:
      - **Server-judged guesses**: To prevent peeking at the answer or retrying via reload/another browser, the daily secret word is kept server-side (`HMAC(SECRET, daily_key)`).
      - Logged-in X users submit each guess to the server, which persists the attempt state in D1 (`daily_attempts(game_id, daily_key, user_id, state_json, status)` with `PRIMARY KEY (game_id, daily_key, user_id)`) and returns only per-letter feedback.
      - Solving within the guess limit on `daily_key === today` awards `+1 pt` (`achieve:wordle:daily:<YYYY-MM-DD>:<user_id>`); failing locks today's attempt with **no second chance**.
      - **Guest practice isolation**: Unauthenticated guests play a **separate practice word** (never today's official daily word), so playing logged-out gives zero hints for the daily challenge.
  - When a verified replay satisfies a milestone, the server atomically appends an `earn_achievement` row to `point_ledger` (`bucket = 'player'`) using the deterministic `source_key` so each reward is granted strictly once.
  - **Separate from Creator Points**: Player achievements accrue to `users.player_points` (`bucket = 'player'`), completely separate from `users.creator_points` (`bucket = 'creator'`). Gift card redemptions launch on **Creator Points** first, insulating monetary payouts from game-solver risk while keeping player progression fun.

### Likes, Comments & Creator Points (`share/community.ts`)
- **Post-play UX**: Every game page shows a Like button (with count) and Comment section; when a player finishes/wins a game, a subtle prompt invites them to leave a Like or Comment for `@author`.
- **Likes**:
  - `POST /api/games/{game_id}/like` (X Login required): toggles Like for the current user (`likes` table).
  - Awards creator points (`+1 pt`) on like and revokes it on unlike.
- **Comments**:
  - `GET /api/games/{game_id}/comments`: Public, returns latest 50 non-deleted comments with `{ id, handle, displayName, avatarUrl, body, createdAt, canDelete }`, plus `{ likeCount, likedByMe }`.
  - `POST /api/games/{game_id}/comments` (X Login required):
    - Validates `body`: trimmed, 1–500 characters, no control characters.
    - Rate limit: max 20 comments/day/user, 1 comment per 10 seconds.
    - Rendered strictly via `textContent` (zero HTML/Markdown injection risk).
    - Awards creator points (`+2 pt`) on the user's **first** non-deleted comment for that game.
  - `DELETE /api/games/{game_id}/comments/{comment_id}`: Allowed for comment author, game owner (`game.ownerUserId === user.id`), or `ADMIN_TOKEN`. Soft-deletes via `deleted_at` (and revokes the comment point if the user has no remaining non-deleted comments on that game).
- **Anti-farming & Gift Card Redemption Readiness**:
  - **Append-only ledger (`point_ledger`)**: Never delete point rows; unlikes/deletes append a negative `revoke_*` entry so every balance is 100% auditable.
  - **No self-points**: Liking or commenting on your own game (`actor_id === creator_id`) awards `0` points.
  - **X trust signals (zero extra API calls)**: Fetch `created_at` from `/2/users/me` at login and store it on `identities` so newly created bot/sockpuppet X accounts (e.g. < 30 days old) can be excluded from generating redeemable points.
  - **Play-gated points**: Require a real play interaction (e.g. finished a level or made moves in the session) before Like/Comment awards points, blocking headless farming scripts.
  - **Vesting window (`pending` → `confirmed`)**: Newly earned points wait e.g. 7–14 days before becoming redeemable, allowing spam/fraud clusters to be voided before payout.
  - **Atomic redemptions (`redemptions`)**: Redemption requests atomically insert a negative `redeem_hold` entry (checking `available_points >= points` in one D1 batch/transaction) to prevent concurrent double-spending, followed by manual/automated gift card fulfillment.
- **Homepage Discovery (Self-Curating Community Shelf)**:
  - Newly shared games start **unlisted** (accessible only by their `/games/{username}/{game_id}` link, preventing homepage spam).
  - Once a game's points reach a configurable threshold (e.g. `HOMEPAGE_MIN_POINTS = 10` confirmed points) and `hidden = 0`, it automatically appears in a **"Community" shelf on `mulmogames.com`** via `GET /api/community/games` (ordered by points / recent listing).
  - Admin moderation (`ADMIN_TOKEN`) can set `hidden = 1` to delist a game from the homepage without necessarily deleting its direct URL (or `DELETE` to take it down completely).
  - Also powers `GET /games/{username}` (creator's public game list) using `game_stats_owner` index.

- **User Reporting & Admin Moderation (`/admin`)**:
  - `POST /api/reports` (X Login required — prevents anonymous report-bombing): report a `game` or `comment` with `reason` (`inappropriate` | `spam` | `harassment` | `copyright` | `other`) and optional `detail` (≤ 300 chars). Unique per `(target_type, target_id, reporter_user_id)`.
  - **Multi-report alert & auto-safety**:
    - Once a game or comment receives **multiple unique reports** (e.g. `>= 2` unique X users), it is surfaced prominently in the `/admin` moderation queue (`GET /api/admin/reports`, sorted by open report count descending).
    - Optionally, games reaching `>= 3` unique reports are temporarily hidden from the homepage shelf (`game_stats.hidden = 1`) pending admin review.
  - **Admin actions (`/admin`, `ADMIN_TOKEN`)**:
    - **Dismiss**: mark reports `dismissed` and restore homepage visibility if auto-hidden.
    - **Delist**: keep `game_stats.hidden = 1` (removed from homepage).
    - **Block / Take Down**: take down the game (deletes KV entry + R2 image assets + voids pending points) or soft-delete the comment.
    - **Block User**: set `users.blocked = 1` (blocks future publishing, commenting, liking, and redemptions).

---

## 7. Security Checklist

- **CSRF**: All cookie-authenticated mutations (`POST`/`DELETE`) check `Origin === siteOrigin` in addition to `SameSite=Lax`.
- **Open Redirect**: `/api/auth/x/start?next=...` only accepts relative paths starting with `/` (and not `//`).
- **Handle Collision**: If a user's new X `@username` temporarily collides with a stale `handle_lower` in `users` (from an inactive user who previously renamed away), clear/rename the stale row's handle before updating, since `provider_sub` (`x_id`) is authoritative.
- **Minimal Privilege**: Only `users.read` scope requested from X; X access token discarded immediately after fetching `/2/users/me`.

---

## 8. Phased Rollout

1. **Phase 1 — X Web Login & `/games/{username}/{game_id}`**:
   - `migrations/0002_auth_and_comments.sql`, `share/auth.ts`, `functions/games/[user]/[id].ts` (with OGP + 301 handle redirect), login/logout UI in playground header, require X login on `POST /api/games` (`/make`).
2. **Phase 2 — Leaderboard X Login Requirement**:
   - Update `share/leaderboard.ts` & playground score submission UI to require X login and show `@handle` links.
3. **Phase 3 — Likes, Comments & Creator Points**:
   - `share/community.ts` API + post-play Like/Comment UI & creator points ledger (`likes`, `comments`, `point_events`, `users.points`) on `/games/{username}/{game_id}`.
4. **Phase 4 — ChatGPT MCP OAuth 2.1**:
   - `/.well-known/*`, `/oauth/*`, and Bearer auth on `share_game` so ChatGPT publishes straight to `mulmogames.com/games/{username}/{game_id}`.
