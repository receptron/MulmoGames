// Likes and comments on a shared game, and the points they earn its maker (AUTH_AND_URL_PLAN.md, section 6). All of
// it is somebody signed in's: a like and a comment are a user's, and so are the points — a game shared with a key
// can be liked and talked about, and earns nobody anything.
//
// Points are rows in the ledger (migrations/0003_points.sql), never a number changed in place: a like taken back
// and a comment deleted add a row that takes the points back. What a maker has is the ledger added up.
import { fromHere, shownHandle, userOf } from "./auth.ts";
import { drawn, isAdmin, json, refused, type Env, type Shared, type Store } from "./api.ts";
import type { Database, Statement } from "./leaderboard.ts";
import { isShown, stand } from "./maker.ts";
import { NOT_MUCH_REPORTED, resolved } from "./moderation.ts";

export const LIKE_POINTS = 1;
export const COMMENT_POINTS = 2;
export const MOST_COMMENT = 500;
export const MOST_COMMENTS_A_DAY = 20;
export const COMMENT_EVERY_SECONDS = 10;
export const COMMENTS_SHOWN = 50;
/** An account at X younger than this earns nobody points: its rows are written, and count for nothing. */
export const YOUNG_DAYS = 30;
/** What a game's points must reach to be shown on the front page. */
export const HOMEPAGE_MIN_POINTS = 10;

const DAY = 86_400_000;

/**
 * A statement that names its values by number (`?3`), so that one can be said in several places: written out with
 * plain `?`s and the values in the order they are met, which is all that every database the service runs on takes
 * (D1 takes numbers; the SQLite of the oldest Node the tests run on does not).
 */
function named(db: Database, sql: string, values: unknown[]): Statement {
  const met: unknown[] = [];
  const plain = sql.replace(/\?(\d+)/g, (_, number: string) => {
    met.push(values[Number(number) - 1]);
    return "?";
  });
  return db.prepare(plain).bind(...met);
}

/** The maker of a game, when it is somebody signed in's. */
const makerOf = (shared: Shared): string | null => (shared.owner.startsWith("u:") ? shared.owner.slice(2) : null);

/** Whether an account's points count: its account at X is old enough (one whose age X did not say is not). */
async function trusted(db: Database, userId: string, now: number): Promise<boolean> {
  const made = (
    await db
      .prepare("SELECT provider_created_at FROM identities WHERE user_id = ? AND provider = 'x'")
      .bind(userId)
      .first<{ provider_created_at: string | null }>()
  )?.provider_created_at;
  const at = made ? Date.parse(made) : NaN;
  return Number.isFinite(at) && now - at >= YOUNG_DAYS * DAY;
}

/**
 * Brings what is kept of a game's standing, and its maker's balance, in line with the likes, the comments and the
 * ledger as they are: every number here is counted from them, so none can drift.
 */
async function settle(db: Database, shared: Shared, at: string): Promise<void> {
  const maker = makerOf(shared);
  if (!maker) return;
  await stand(db, shared);
  await named(
    db,
    `UPDATE game_stats SET
         like_count = (SELECT COUNT(*) FROM likes WHERE game_id = ?1),
         comment_count = (SELECT COUNT(*) FROM comments WHERE game_id = ?1 AND deleted_at IS NULL),
         points = (SELECT COALESCE(SUM(delta), 0) FROM point_ledger WHERE game_id = ?1 AND bucket = 'creator' AND status <> 'void')
       WHERE game_id = ?1`,
    [shared.id],
  ).run();
  // The first time its points reach what the front page asks is remembered; it is not forgotten if they fall.
  await named(db, "UPDATE game_stats SET listed_at = ?2 WHERE game_id = ?1 AND listed_at IS NULL AND points >= ?3", [shared.id, at, HOMEPAGE_MIN_POINTS]).run();
  await named(
    db,
    `UPDATE users SET creator_points = (SELECT COALESCE(SUM(delta), 0) FROM point_ledger WHERE user_id = ?1 AND bucket = 'creator' AND status <> 'void')
       WHERE id = ?1`,
    [maker],
  ).run();
}

/**
 * Brings the maker's ledger in line with what somebody has standing on their game — a like, or at least one comment
 * — by adding a row for the difference, if there is one. It is one statement: what stands and what the ledger holds
 * are read and the row written in the same moment, so however requests cross, the ledger ends agreeing with the
 * likes and comments as they are, and a row is never written twice or left out.
 *
 * Nothing for one's own game, or a game that is nobody's. An earning by an account too young to be trusted is
 * written `void` (it counts for nothing); other earnings wait (`pending`) before they can be spent; taking one back
 * is written as the earning it takes back was.
 */
async function reconcile(db: Database, shared: Shared, actor: string, what: "like" | "comment", now: number): Promise<void> {
  const maker = makerOf(shared);
  if (!maker || maker === actor) return;
  const stands =
    what === "like"
      ? "EXISTS (SELECT 1 FROM likes WHERE game_id = ?4 AND user_id = ?3)"
      : "EXISTS (SELECT 1 FROM comments WHERE game_id = ?4 AND user_id = ?3 AND deleted_at IS NULL)";
  await named(
    db,
    `INSERT INTO point_ledger (id, user_id, bucket, actor_id, game_id, kind, source_key, delta, status, created_at)
       SELECT ?1, ?2, 'creator', ?3, ?4, CASE WHEN d.want > d.have THEN ?5 ELSE ?6 END, ?7, d.want - d.have,
              CASE WHEN d.want > d.have THEN ?8
                   ELSE COALESCE((SELECT status FROM point_ledger WHERE source_key = ?7 AND delta > 0 ORDER BY rowid DESC LIMIT 1), 'void') END,
              ?9
       FROM (SELECT (SELECT COALESCE(SUM(delta), 0) FROM point_ledger WHERE source_key = ?7) AS have,
                    CASE WHEN ${stands} THEN ?10 ELSE 0 END AS want) d
       WHERE d.want <> d.have`,
    [
      drawn(16),
      maker,
      actor,
      shared.id,
      `earn_${what}`,
      `revoke_${what}`,
      `${what}:${shared.id}:${actor}`,
      (await trusted(db, actor, now)) ? "pending" : "void",
      new Date(now).toISOString(),
      what === "like" ? LIKE_POINTS : COMMENT_POINTS,
    ],
  ).run();
}

/**
 * A game was taken down: nobody can take a like or a comment back from it any more, so what it earned and has not
 * yet been let spend counts for nothing from now on (the rows stay, marked `void`), and it has no standing.
 */
export async function forget(db: Database | undefined, shared: Shared): Promise<void> {
  const maker = makerOf(shared);
  if (!db || !maker) return;
  await db.prepare("UPDATE point_ledger SET status = 'void' WHERE game_id = ? AND bucket = 'creator' AND status = 'pending'").bind(shared.id).run();
  await db.prepare("DELETE FROM game_stats WHERE game_id = ?").bind(shared.id).run();
  await named(
    db,
    `UPDATE users SET creator_points = (SELECT COALESCE(SUM(delta), 0) FROM point_ledger WHERE user_id = ?1 AND bucket = 'creator' AND status <> 'void')
       WHERE id = ?1`,
    [maker],
  ).run();
}

/**
 * A game taken down while something was being done to it: what was just written would stand for ever, with no game
 * left to take it back from. Looked for after the writing, so that either this sees the game gone, or the taking
 * down (which forgets after it removes) sees what was written.
 */
async function stillThere(db: Database, store: Store, shared: Shared): Promise<void> {
  if (!(await store.get(`g:${shared.id}`))) await forget(db, shared);
}

type Row = { id: string; user_id: string; body: string; created_at: string; handle: string; display_name: string; avatar_url: string | null };

/** A game's likes and its latest comments, as anybody may read them; `mine` is who is asking, if signed in. */
async function read(db: Database, shared: Shared, mine: string | null, admin: boolean): Promise<Record<string, unknown>> {
  const likes = (await db.prepare("SELECT COUNT(*) AS n FROM likes WHERE game_id = ?").bind(shared.id).first<{ n: number }>())?.n ?? 0;
  const liked = mine ? Boolean(await db.prepare("SELECT 1 AS n FROM likes WHERE game_id = ? AND user_id = ?").bind(shared.id, mine).first()) : false;
  const rows = await db
    .prepare(
      `SELECT c.id, c.user_id, c.body, c.created_at, u.handle, u.display_name, u.avatar_url FROM comments c JOIN users u ON u.id = c.user_id
       WHERE c.game_id = ? AND c.deleted_at IS NULL ORDER BY c.created_at DESC, c.rowid DESC LIMIT ?`,
    )
    .bind(shared.id, COMMENTS_SHOWN)
    .all<Row>();
  const maker = makerOf(shared);
  // How many there are in all: more than are shown, on a game much talked about.
  const said = (await db.prepare("SELECT COUNT(*) AS n FROM comments WHERE game_id = ? AND deleted_at IS NULL").bind(shared.id).first<{ n: number }>())?.n ?? 0;
  return {
    // To its maker: that it is theirs, and whether they put it on their page.
    ...(mine !== null && mine === maker ? { mine: true, shown: await isShown(db, shared.id) } : {}),
    // Whether whoever asks may like it and speak of it: they played it, or it is theirs (section 3.2 of the plan).
    played: mine !== null && (mine === maker || (await hasPlayed(db, shared.id, mine))),
    likeCount: likes,
    likedByMe: liked,
    commentCount: said,
    comments: rows.results.map((row) => ({
      id: row.id,
      // Somebody whose handle went to another account is nobody by handle until they sign in again.
      handle: shownHandle(row.handle),
      displayName: row.display_name,
      avatarUrl: row.avatar_url,
      body: row.body,
      createdAt: row.created_at,
      canDelete: admin || (mine !== null && (mine === row.user_id || mine === maker)),
    })),
  };
}

/** Whether somebody's play of a game was told to the site. */
const hasPlayed = async (db: Database, game: string, user: string): Promise<boolean> =>
  Boolean(await db.prepare("SELECT 1 AS n FROM plays WHERE game_id = ? AND user_id = ?").bind(game, user).first());

/** What a page counts on the way from a play to a game of one's own (section 3.9): opened, ended, shared on, left to make. */
export const COUNTED = ["open", "end", "share", "make"] as const;
const NOT_PLAYED = "play it first: a like and a comment are for somebody who read it to an end, or played it";

const hiddenAt = (code: number): boolean =>
  (code < 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d) ||
  (code >= 0x7f && code <= 0x9f) ||
  (code >= 0x200b && code <= 0x200f) ||
  (code >= 0x202a && code <= 0x202e) ||
  (code >= 0x2066 && code <= 0x2069) ||
  code === 0xfeff;

/** A comment's words as they are kept, or what is wrong with them. */
function wordsOf(body: unknown): { words: string } | { problem: string } {
  if (typeof body !== "string") return { problem: 'a comment is words: "body"' };
  const words = body.normalize("NFC").trim();
  if (!words) return { problem: "a comment says something" };
  if ([...words].length > MOST_COMMENT) return { problem: `a comment is at most ${MOST_COMMENT} characters` };
  // Lines and tabs are a comment's own; nothing else that cannot be seen, and nothing that turns the writing round.
  if ([...words].some((letter) => hiddenAt(letter.codePointAt(0)!))) return { problem: "a comment is plain words: no control characters" };
  return { words };
}

/** `/api/games/<id>/like`, `/api/games/<id>/comments` and `/api/games/<id>/comments/<comment>`. */
export async function community(request: Request, env: Env, store: Store, parts: string[]): Promise<Response> {
  const db = env.SCORES;
  // A site with nowhere to keep them says so to a page that asks (which then shows none), and refuses the rest.
  if (!db) return request.method === "GET" ? json({ kept: false }) : refused(503, "likes and comments are not set up on this site yet");
  const kept = await store.get(`g:${parts[1]}`);
  if (!kept) return refused(404, "there is no game at this address: it was never made, or it has been taken down");
  const shared = JSON.parse(kept) as Shared;
  const method = request.method;
  const user = await userOf(request, env);
  const admin = isAdmin(request, env);
  const now = Date.now();
  const at = new Date(now).toISOString();

  // (`signIn`: whether there is a way in here at all — a page offers one, and reports that need one, only then.)
  if (parts[2] === "comments" && parts.length === 3 && method === "GET")
    return json({ ...(await read(db, shared, user?.id ?? null, admin)), signIn: Boolean(env.X_CLIENT_ID) });

  // A count of the way people take, and nothing of who: asked of nobody signed in, so only for a game that is there
  // (found above) and from a page of this site.
  if (parts[2] === "seen" && parts.length === 3 && method === "POST") {
    if (!fromHere(request)) return refused(403, "not from this site");
    const what = ((await request.json().catch(() => null)) as { what?: unknown } | null)?.what;
    if (!COUNTED.some((one) => one === what)) return refused(400, `"what" is one of: ${COUNTED.join(", ")}`, { field: "what" });
    await db
      .prepare("INSERT INTO path_counts (day, game_id, what, n) VALUES (?, ?, ?, 1) ON CONFLICT (day, game_id, what) DO UPDATE SET n = n + 1")
      .bind(at.slice(0, 10), shared.id, what)
      .run();
    return json({ ok: true });
  }

  // Everything else changes something: by somebody signed in, from a page of this site (or by the keeper).
  if (!user && !admin) return refused(401, "sign in with X to like and comment", { signIn: true });
  if (user && !admin && !fromHere(request)) return refused(403, "not from this site");
  if (user?.blocked && !admin) return refused(403, "this account cannot like or comment here");

  // The page that played it says so: the word of a page, which keeps out a like from somebody who only opened the
  // address, and is no proof. One that ended stays ended.
  if (parts[2] === "played" && parts.length === 3 && method === "POST" && user) {
    const ended = ((await request.json().catch(() => null)) as { ended?: unknown } | null)?.ended === true ? 1 : 0;
    await db
      .prepare(
        "INSERT INTO plays (game_id, user_id, ended, created_at) VALUES (?, ?, ?, ?) ON CONFLICT (game_id, user_id) DO UPDATE SET ended = MAX(ended, excluded.ended)",
      )
      .bind(shared.id, user.id, ended, at)
      .run();
    return json({ played: true });
  }
  const mayTalk = async (): Promise<boolean> => !user || user.id === makerOf(shared) || (await hasPlayed(db, shared.id, user.id));

  if (parts[2] === "like" && parts.length === 3 && method === "POST" && user) {
    // A page says what it wants — liked, or not — and never "the other way": a press sent twice, or two that cross,
    // end where they were meant to.
    const wanted = ((await request.json().catch(() => null)) as { liked?: unknown } | null)?.liked;
    if (typeof wanted !== "boolean") return refused(400, '"liked" says whether the game is to be liked: true or false', { field: "liked" });
    // (A like is taken back by anybody who gave one.)
    if (wanted && !(await mayTalk())) return refused(403, NOT_PLAYED, { played: false });
    if (wanted) await db.prepare("INSERT INTO likes (game_id, user_id, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING").bind(shared.id, user.id, at).run();
    else await db.prepare("DELETE FROM likes WHERE game_id = ? AND user_id = ?").bind(shared.id, user.id).run();
    await reconcile(db, shared, user.id, "like", now);
    await settle(db, shared, at);
    await stillThere(db, store, shared);
    const state = await read(db, shared, user.id, false);
    return json({ likeCount: state.likeCount, likedByMe: state.likedByMe });
  }

  if (parts[2] === "comments" && parts.length === 3 && method === "POST" && user) {
    const said = wordsOf(((await request.json().catch(() => null)) as { body?: unknown } | null)?.body);
    if ("problem" in said) return refused(400, said.problem, { field: "body" });
    if (!(await mayTalk())) return refused(403, NOT_PLAYED, { played: false });
    // Let in and written in one statement, so that comments sent together cannot each find the way clear: one every
    // so often, and so many a day.
    const id = drawn(12);
    const soon = new Date(now - COMMENT_EVERY_SECONDS * 1000).toISOString();
    const written = await named(
      db,
      `INSERT INTO comments (id, game_id, user_id, body, created_at)
         SELECT ?1, ?2, ?3, ?4, ?5
         WHERE NOT EXISTS (SELECT 1 FROM comments WHERE user_id = ?3 AND created_at > ?6)
           AND (SELECT COUNT(*) FROM comments WHERE user_id = ?3 AND created_at >= ?7) < ?8
         RETURNING id`,
      [id, shared.id, user.id, said.words, at, soon, new Date(now - DAY).toISOString(), MOST_COMMENTS_A_DAY],
    ).first();
    if (!written) {
      const recent = await db.prepare("SELECT 1 AS n FROM comments WHERE user_id = ? AND created_at > ?").bind(user.id, soon).first();
      return refused(
        429,
        recent ? `one comment every ${COMMENT_EVERY_SECONDS} seconds: wait a moment` : `at most ${MOST_COMMENTS_A_DAY} comments a day: try tomorrow`,
      );
    }
    // The first comment somebody has standing on a game earns its maker points; more of them earn no more.
    await reconcile(db, shared, user.id, "comment", now);
    await settle(db, shared, at);
    await stillThere(db, store, shared);
    return json({ id, ...(await read(db, shared, user.id, false)) }, 201);
  }

  if (parts[2] === "comments" && parts.length === 4 && method === "DELETE") {
    const comment = await db
      .prepare("SELECT user_id FROM comments WHERE id = ? AND game_id = ? AND deleted_at IS NULL")
      .bind(parts[3], shared.id)
      .first<{ user_id: string }>();
    if (!comment) return refused(404, "there is no such comment");
    // Whoever wrote it, whoever made the game, and the keeper.
    if (!admin && user?.id !== comment.user_id && user?.id !== makerOf(shared)) return refused(403, "not yours to delete");
    await db.prepare("UPDATE comments SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL").bind(at, parts[3]).run();
    await resolved(db, "comment", parts[3]!);
    // The points go when its writer has none left standing on the game.
    await reconcile(db, shared, comment.user_id, "comment", now);
    await settle(db, shared, at);
    await stillThere(db, store, shared);
    return json({ ok: true, ...(await read(db, shared, user?.id ?? null, admin)) });
  }
  return refused(404, "no such thing here");
}

export const SHELF_SHOWN = 24;
type Listed = {
  game_id: string;
  title: string;
  points: number;
  like_count: number;
  comment_count: number;
  hidden: number;
  listed_at: string;
  handle: string | null;
};

/**
 * The shelf of the front page: games people shared that others liked enough. A shared game is on it only when its
 * maker put it on their own page (a work is on no list its maker did not ask for) and its points reach what the
 * shelf asks; from then on it is here while they stay there, unless the keeper took it off. `GET /api/community/games` reads it (the keeper, with `?all`, sees what is kept off too), and
 * `POST /api/community/games/<id>/hidden` with `{ hidden }` is the keeper's way to take one off and put it back.
 */
export async function shelf(request: Request, env: Env, parts: string[]): Promise<Response> {
  const db = env.SCORES;
  const method = request.method;
  if (parts.length === 2 && method === "GET") {
    // A site with nowhere to keep it has an empty shelf.
    if (!db) return json({ games: [] });
    const all = isAdmin(request, env) && new URL(request.url).searchParams.has("all");
    const rows = await named(
      db,
      `SELECT s.game_id, s.title, s.points, s.like_count, s.comment_count, s.hidden, s.listed_at, u.handle
         FROM game_stats s JOIN users u ON u.id = s.owner_id
         WHERE s.listed_at IS NOT NULL AND s.shown = 1 AND s.points >= ?1 AND u.blocked = 0 AND ((s.hidden = 0 AND ${NOT_MUCH_REPORTED}) OR ?2 = 1)
         ORDER BY s.points DESC, s.listed_at DESC, s.game_id ASC LIMIT ?3`,
      [HOMEPAGE_MIN_POINTS, all ? 1 : 0, SHELF_SHOWN],
    ).all<Listed>();
    return json({
      games: rows.results.map((row) => {
        // Under the handle its maker has now; without one for the moment, by nobody in particular.
        const handle = shownHandle(row.handle);
        return {
          id: row.game_id,
          title: row.title,
          ...(handle ? { author: `@${handle}` } : {}),
          path: handle ? `/games/${handle}/${row.game_id}` : `/p/${row.game_id}`,
          points: row.points,
          likeCount: row.like_count,
          commentCount: row.comment_count,
          ...(all ? { hidden: row.hidden === 1 } : {}),
        };
      }),
    });
  }
  if (parts.length === 4 && parts[3] === "hidden" && method === "POST") {
    if (!isAdmin(request, env)) return refused(403, "not allowed");
    if (!db) return refused(503, "the shelf is not set up on this site yet");
    const hidden = ((await request.json().catch(() => null)) as { hidden?: unknown } | null)?.hidden;
    if (typeof hidden !== "boolean") return refused(400, '"hidden" says whether the game is kept off the shelf: true or false', { field: "hidden" });
    const changed = await db
      .prepare("UPDATE game_stats SET hidden = ? WHERE game_id = ? RETURNING game_id")
      .bind(hidden ? 1 : 0, parts[2])
      .first();
    return changed ? json({ ok: true, hidden }) : refused(404, "no such game has any standing");
  }
  return refused(404, "no such thing here");
}
