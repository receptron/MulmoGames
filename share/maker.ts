// A maker's page, and what is theirs to see and set (PLAY_MAKE_SHARE_PLAN.md, Phase 2).
//
// A work shared by somebody signed in is on its maker's page — the one list a work can be on without a keeper —
// from the start (`game_stats.shown`): its address has its maker's name in it already, and the page a work's
// maker is named on leads there. Its maker takes it off, and puts it back.
import { fromHere, shownHandle, userOf } from "./auth.ts";
import { json, refused, type Env, type Shared, type Store } from "./api.ts";
import { coverKept } from "./assets.ts";
import { kindOf } from "./kind.ts";
import type { Database } from "./leaderboard.ts";

export const WORKS_SHOWN = 200;
export const LIKED_SHOWN = 100;
/** The likes read to find them: a like of a work since taken down is still a like, and is passed over. */
export const LIKED_READ = 500;

/**
 * Writes down what a list says of a work of somebody signed in — whose it is, its kind, whether it has a cover —
 * where that is not written yet, and brings kind and cover in line where it is. Likes and points are `settle`'s.
 */
export async function stand(db: Database | undefined, shared: Shared, store?: Store): Promise<void> {
  if (!db || !shared.owner.startsWith("u:")) return;
  await db
    .prepare(
      `INSERT INTO game_stats (game_id, owner_id, title, published_at, kind, cover, shown) VALUES (?, ?, ?, ?, ?, ?, 1)
         ON CONFLICT (game_id) DO UPDATE SET kind = excluded.kind, cover = excluded.cover
           WHERE game_stats.updated_at IS NULL OR game_stats.updated_at <= ?`,
    )
    // (Documents read a moment after an update may be the ones before it: they say nothing of what the work is now.)
    .bind(shared.id, shared.owner.slice(2), shared.title, shared.created, kindOf(shared.game), coverKept(shared) ? 1 : 0, shared.updated ?? "")
    .run();
  // Written for a work read a moment ago (`store` given): taken down meanwhile, nothing of it is left standing.
  if (store && !(await store.get(`g:${shared.id}`))) await db.prepare("DELETE FROM game_stats WHERE game_id = ?").bind(shared.id).run();
}

/** Whether a keeper picked a work for the site's lists. */
export const isPicked = async (db: Database, id: string): Promise<boolean> =>
  ((await db.prepare("SELECT picked_at FROM game_stats WHERE game_id = ?").bind(id).first<{ picked_at: string | null }>())?.picked_at ?? null) !== null;

/**
 * Writes down that a work's documents are being replaced: its new title, when, and — a keeper chose what it was, not
 * what it is now — its pick taken away, marked as waiting to be looked at again. Done before the documents are
 * kept: a work is never on a list with documents no keeper saw.
 */
export async function replaced(db: Database, shared: Shared, at: string, again = false): Promise<void> {
  if (!again) await stand(db, shared);
  await db
    .prepare("UPDATE game_stats SET title = ?, updated_at = ?, repick = CASE WHEN picked_at IS NULL THEN repick ELSE 1 END, picked_at = NULL WHERE game_id = ?")
    .bind(shared.title, at, shared.id)
    .run();
}

/**
 * Takes back what `replaced` wrote, where the new documents could then not be kept: the work is what it was. (Its
 * pick stays taken away: that it waits for a keeper again is the lesser wrong.)
 */
export async function unreplaced(db: Database, old: Shared): Promise<void> {
  await db
    .prepare("UPDATE game_stats SET title = ?, updated_at = ?, kind = ?, cover = ? WHERE game_id = ?")
    .bind(old.title, old.updated ?? null, kindOf(old.game), coverKept(old) ? 1 : 0, old.id)
    .run();
}

/**
 * The works somebody shared that a work about to be shared may be a newer writing of: those with its title, and the
 * one it was made from if that is theirs. The newest first.
 */
export async function alike(db: Database, userId: string, title: string, from?: string): Promise<{ id: string; title: string; at: string }[]> {
  const rows = await db
    .prepare(
      `SELECT game_id, title, COALESCE(updated_at, published_at) AS at FROM game_stats
         WHERE owner_id = ? AND (LOWER(TRIM(title)) = LOWER(TRIM(?)) OR game_id = ?) ORDER BY at DESC, game_id ASC LIMIT 5`,
    )
    .bind(userId, title, from ?? "")
    .all<{ game_id: string; title: string; at: string }>();
  return rows.results.map((row) => ({ id: row.game_id, title: row.title, at: row.at }));
}

/** Whether a work is on its maker's page. */
export const isShown = async (db: Database, id: string): Promise<boolean> =>
  (await db.prepare("SELECT shown FROM game_stats WHERE game_id = ?").bind(id).first<{ shown: number }>())?.shown === 1;

export type Row = {
  game_id: string;
  updated_at?: string | null;
  title: string;
  kind: string | null;
  cover: number;
  shown: number;
  like_count: number;
  comment_count: number;
  published_at: string;
  handle?: string;
};
export const COLUMNS = "s.game_id, s.title, s.kind, s.cover, s.shown, s.like_count, s.comment_count, s.published_at, s.updated_at";

/** A work as a list shows it, under the handle its maker has now. */
export const workOf = (row: Row, handle: string | null): Record<string, unknown> => ({
  id: row.game_id,
  title: row.title,
  kind: row.kind ?? "game",
  path: handle ? `/games/${handle}/${row.game_id}` : `/p/${row.game_id}`,
  ...(handle ? { author: `@${handle}` } : {}),
  // (A cover is kept a day by whoever fetched it: an updated work's is asked for anew.)
  ...(row.cover === 1 ? { cover: `/api/games/${row.game_id}/cover${row.updated_at ? `?v=${Date.parse(row.updated_at)}` : ""}` } : {}),
  likeCount: row.like_count,
  commentCount: row.comment_count,
  created: row.published_at,
  ...(row.updated_at ? { updated: row.updated_at } : {}),
});

type Found = { id: string; handle: string; display_name: string; blocked: number };
/** Whoever has a handle now (a handle given up is nobody's until its new holder signs in). */
export const makerBy = async (db: Database, handle: string): Promise<Found | null> => {
  if (!/^[A-Za-z0-9_]{1,15}$/.test(handle)) return null;
  const found = await db.prepare("SELECT id, handle, display_name, blocked FROM users WHERE handle_lower = ?").bind(handle.toLowerCase()).first<Found>();
  return found && shownHandle(found.handle) ? found : null;
};

/** What was liked and said of somebody's works by others since they last looked. */
async function newsOf(db: Database, user: string): Promise<{ likes: number; comments: number }> {
  const seen = (await db.prepare("SELECT news_seen_at FROM users WHERE id = ?").bind(user).first<{ news_seen_at: string | null }>())?.news_seen_at ?? "";
  const count = async (sql: string): Promise<number> => (await db.prepare(sql).bind(user, user, seen).first<{ n: number }>())?.n ?? 0;
  return {
    likes: await count(
      "SELECT COUNT(*) AS n FROM likes l JOIN game_stats s ON s.game_id = l.game_id WHERE s.owner_id = ? AND l.user_id <> ? AND l.created_at > ?",
    ),
    comments: await count(
      `SELECT COUNT(*) AS n FROM comments c JOIN game_stats s ON s.game_id = c.game_id
         WHERE s.owner_id = ? AND c.user_id <> ? AND c.created_at > ? AND c.deleted_at IS NULL`,
    ),
  };
}

/**
 * `GET /api/makers/<handle>` (anybody: who it is and the works they put on their page), `POST /api/games/<id>/shown`
 * (its maker: on the page or off), and what is one's own: `GET /api/me/works` (every work, shown or not),
 * `GET /api/me/news` and `POST /api/me/news` (what is new; it has been seen), `GET /api/me/liked`.
 */
export async function maker(request: Request, env: Env, store: Store, parts: string[]): Promise<Response> {
  const db = env.SCORES;
  const method = request.method;
  if (!db) return refused(404, "this site keeps no makers' pages");

  if (parts[0] === "makers" && parts.length === 2 && method === "GET") {
    const found = await makerBy(db, parts[1]!);
    if (!found || found.blocked === 1) return refused(404, "nobody here has that name");
    const rows = await db
      .prepare(`SELECT ${COLUMNS} FROM game_stats s WHERE s.owner_id = ? AND s.shown = 1 ORDER BY s.published_at DESC, s.game_id ASC LIMIT ?`)
      .bind(found.id, WORKS_SHOWN)
      .all<Row>();
    return json({
      handle: found.handle,
      name: found.display_name,
      x: `https://x.com/${found.handle}`,
      works: rows.results.map((row) => workOf(row, found.handle)),
    });
  }

  const user = await userOf(request, env);
  if (!user) return refused(401, "sign in with X: this is about what is yours", { signIn: true });
  const changes = method !== "GET";
  if (changes && !fromHere(request)) return refused(403, "not from this site");

  if (parts[0] === "games" && parts.length === 3 && parts[2] === "shown" && method === "POST") {
    const kept = await store.get(`g:${parts[1]}`);
    if (!kept) return refused(404, "there is no game at this address: it was never made, or it has been taken down");
    const shared = JSON.parse(kept) as Shared;
    if (shared.owner !== `u:${user.id}`) return refused(403, "only its maker puts a work on their page");
    if (user.blocked) return refused(403, "this account cannot show works here");
    const shown = ((await request.json().catch(() => null)) as { shown?: unknown } | null)?.shown;
    if (typeof shown !== "boolean") return refused(400, '"shown" says whether the work is on your page: true or false', { field: "shown" });
    await stand(db, shared);
    await db
      .prepare("UPDATE game_stats SET shown = ? WHERE game_id = ?")
      .bind(shown ? 1 : 0, shared.id)
      .run();
    // (Taken down meanwhile: nothing of it is left standing.)
    if (!(await store.get(`g:${shared.id}`))) await db.prepare("DELETE FROM game_stats WHERE game_id = ?").bind(shared.id).run();
    return json({ shown, page: user.handle ? `/games/${user.handle}` : null });
  }

  if (parts[0] !== "me" || parts.length !== 2) return refused(404, "no such thing here");

  if (parts[1] === "works" && method === "GET") {
    // Every work of theirs, as the store of shared games has them; what a list says of each is written down the
    // first time it is asked for (a work shared before there were makers' pages has nothing written).
    const owner = await store.get(`o:u:${user.id}`);
    const ids = owner ? (JSON.parse(owner) as { games: string[] }).games : [];
    const read = async (): Promise<Map<string, Row>> =>
      new Map((await db.prepare(`SELECT ${COLUMNS} FROM game_stats s WHERE s.owner_id = ?`).bind(user.id).all<Row>()).results.map((row) => [row.game_id, row]));
    let rows = await read();
    let wrote = false;
    for (const id of ids) {
      if (rows.get(id)?.kind) continue;
      const kept = await store.get(`g:${id}`);
      if (!kept) continue;
      await stand(db, JSON.parse(kept) as Shared, store);
      wrote = true;
    }
    if (wrote) rows = await read();
    const works = ids
      .map((id) => rows.get(id))
      .filter((row): row is Row => row !== undefined)
      .map((row) => ({ ...workOf(row, user.handle || null), shown: row.shown === 1 }))
      .reverse();
    // (`at`: the moment the news was counted — what a page hands back to say it was seen, so that what came after
    // the count is news the next time.)
    const at = new Date().toISOString();
    return json({ handle: user.handle, works, news: await newsOf(db, user.id), at });
  }

  if (parts[1] === "news" && method === "GET") return json(await newsOf(db, user.id));
  if (parts[1] === "news" && method === "POST") {
    // Seen up to the moment the page was told of (never later than now, never earlier than was seen before).
    const now = new Date().toISOString();
    const told = ((await request.json().catch(() => null)) as { at?: unknown } | null)?.at;
    const at = typeof told === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(told) && told < now ? told : now;
    await db.prepare("UPDATE users SET news_seen_at = ? WHERE id = ? AND (news_seen_at IS NULL OR news_seen_at < ?)").bind(at, user.id, at).run();
    return json(await newsOf(db, user.id));
  }

  if (parts[1] === "liked" && method === "GET") {
    // The works they liked, shown on a page or not: they have each one's address already. A work shared with a key
    // has nothing written of it in the database (it is nobody's signed in), so it is read from where it is kept.
    const rows = await db
      .prepare(
        `SELECT ${COLUMNS}, l.game_id AS liked_id, s.game_id AS written, u.handle, u.blocked,
                (SELECT COUNT(*) FROM likes o WHERE o.game_id = l.game_id) AS likes,
                (SELECT COUNT(*) FROM comments c WHERE c.game_id = l.game_id AND c.deleted_at IS NULL) AS said
           FROM likes l LEFT JOIN game_stats s ON s.game_id = l.game_id LEFT JOIN users u ON u.id = s.owner_id
           WHERE l.user_id = ? ORDER BY l.created_at DESC, l.game_id ASC LIMIT ?`,
      )
      .bind(user.id, LIKED_READ)
      .all<Row & { liked_id: string; written: string | null; blocked: number | null; likes: number; said: number }>();
    const works = [];
    for (const row of rows.results) {
      // (A like of a work taken down, or of somebody set aside, takes no place among those shown.)
      if (works.length === LIKED_SHOWN) break;
      if (row.blocked === 1) continue;
      if (row.written !== null && row.kind !== null) {
        works.push(workOf(row, shownHandle(row.handle)));
        continue;
      }
      const kept = await store.get(`g:${row.liked_id}`);
      // (Taken down since: the like is of nothing.)
      if (!kept) continue;
      const shared = JSON.parse(kept) as Shared;
      // A work liked before kinds and covers were written down: they are written now, and said as they are.
      if (row.written !== null) {
        await stand(db, shared, store);
        works.push(workOf({ ...row, kind: kindOf(shared.game), cover: coverKept(shared) ? 1 : 0 }, shownHandle(row.handle)));
        continue;
      }
      // (A work of somebody signed in with nothing written of it yet is written down, and listed the next time.)
      if (shared.owner.startsWith("u:")) {
        await stand(db, shared, store);
        continue;
      }
      works.push({
        id: shared.id,
        title: shared.title,
        kind: kindOf(shared.game),
        path: `/p/${shared.id}`,
        ...(shared.author ? { author: shared.author } : {}),
        ...(coverKept(shared) ? { cover: `/api/games/${shared.id}/cover` } : {}),
        likeCount: row.likes,
        commentCount: row.said,
        created: shared.created,
      });
    }
    return json({ works });
  }
  return refused(404, "no such thing here");
}

const escapeHtml = (text: string): string =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/**
 * Serves /games/<handle>: the page of a maker, with their name in its title and on its card. A handle written in
 * other letters' case is sent on to the handle as it is; a handle nobody has is the same page, which says so (404).
 */
export async function renderMakerPage(request: Request, env: Env & { page: () => Promise<string> }, handle: string): Promise<Response> {
  const headers = { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex" };
  const base = await env.page();
  const found = env.SCORES ? await makerBy(env.SCORES, handle).catch(() => null) : null;
  if (!found || found.blocked === 1) return new Response(base, { status: 404, headers });
  const url = new URL(request.url);
  const path = `/games/${found.handle}`;
  if (url.pathname.replace(/\/$/, "") !== path) return new Response(null, { status: 302, headers: { ...headers, location: `${path}${url.search}` } });
  const title = escapeHtml(`@${found.handle} — MulmoGames`);
  const tags = [
    `    <meta property="og:type" content="profile" />`,
    `    <meta property="og:site_name" content="MulmoGames" />`,
    `    <meta property="og:title" content="${title}" />`,
    `    <meta property="og:description" content="${escapeHtml(`Sound novels and games by @${found.handle}, made with MulmoGames.`)}" />`,
    `    <meta property="og:url" content="${escapeHtml(`${url.origin}${path}`)}" />`,
    `    <meta name="twitter:card" content="summary" />`,
  ].join("\n");
  const html = base.replace(/<title>[^<]*<\/title>/, () => `<title>${title}</title>`);
  return new Response(html.includes("</head>") ? html.replace("</head>", () => `${tags}\n  </head>`) : html, { status: 200, headers });
}
