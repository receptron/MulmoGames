# Staging environment (`staging.mulmogames.com`)

A separate Cloudflare Pages project (`mulmogames-staging`) with its own D1, KV, and R2 resources so unmerged PRs, D1 migrations, X login, OGP cards, and ChatGPT MCP connectors can be tested safely before merging and deploying to production (`mulmogames.com`).

Why a fixed staging domain instead of Cloudflare Pages preview URLs:
- **X OAuth** requires exact Callback URLs (no wildcards).
- **ChatGPT MCP connectors** require fixed URLs (`https://staging.mulmogames.com/mcp/novel`, `/mcp/rpg`, `/mcp`).
- **D1 migrations** can be tested against `mulmogames-scores-staging` without risking production tables.

All responses on staging carry `X-Robots-Tag: noindex, nofollow` via `staging/functions/_middleware.ts`, while keeping X OGP crawlers and ChatGPT MCP requests working.

## 1. One-time setup

### 1.1 Create isolated Cloudflare resources

```bash
# 1. D1 database for staging
wrangler d1 create mulmogames-scores-staging

# 2. KV namespace for staging
wrangler kv namespace create mulmogames-games-staging

# 3. R2 bucket for staging (add a 24h lifecycle rule on the `draft/` prefix in Cloudflare Dashboard)
wrangler r2 bucket create mulmogames-assets-staging

# 4. Cloudflare Pages project for staging
wrangler pages project create mulmogames-staging --production-branch main
```

Put the printed D1 `database_id` and KV `id` into `staging/wrangler.toml` (replacing `REPLACE_WITH_STAGING_D1_ID` and `REPLACE_WITH_STAGING_KV_ID`).

### 1.2 Attach custom domain

In Cloudflare Dashboard → **Workers & Pages** → `mulmogames-staging` → **Custom domains** → add `staging.mulmogames.com`.

### 1.3 Configure X OAuth callback & secrets

In X Developer Portal (same app as production, or a separate staging app), add:
- `https://staging.mulmogames.com/api/auth/x/callback`

Then set secrets on `mulmogames-staging`:

```bash
wrangler pages secret put X_CLIENT_ID --project-name mulmogames-staging
wrangler pages secret put X_CLIENT_SECRET --project-name mulmogames-staging
wrangler pages secret put ASSET_SECRET --project-name mulmogames-staging
wrangler pages secret put DAILY_SECRET --project-name mulmogames-staging
wrangler pages secret put ADMIN_X_IDS --project-name mulmogames-staging
```

(`ASSET_SECRET` and `DAILY_SECRET` can be fresh random strings, e.g. `openssl rand -hex 32`.)

### 1.4 Apply initial migrations & deploy

```bash
yarn migrate:staging
yarn deploy:staging
```

### 1.5 (Optional) Register staging MCP connectors in ChatGPT

Add staging connectors in ChatGPT pointing to:
- `https://staging.mulmogames.com/mcp/novel` (Sound Novel Maker — Staging)
- `https://staging.mulmogames.com/mcp/rpg` (RPG Maker — Staging)

## 2. Release workflow (for every PR)

1. Open the PR and confirm CI passes.
2. If the PR adds a file under `migrations/`, apply it to staging first:
   ```bash
   yarn migrate:staging
   ```
3. Deploy the PR branch to staging:
   ```bash
   yarn deploy:staging
   ```
4. Test on `https://staging.mulmogames.com` (mobile layout, X login, OGP card, ChatGPT MCP).
5. Merge the PR to `main`.
6. Apply any new D1 migration to production (`mulmogames-scores`) and deploy `featured/` to `mulmogames.com`.
