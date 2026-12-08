// Reports and what the keeper does about them (AUTH_AND_URL_PLAN.md, section 6). A report is somebody signed in's —
// so nobody can send a hundred — of a shared game or of a comment, one a person a thing. The keeper sees them
// gathered by what they are about, the most reported first, and dismisses them, takes the thing down, or sets its
// maker aside. A game several people have reported is kept off the front page's shelf until the keeper has looked.
import { fromHere, shownHandle, userOf } from "./auth.ts";
import { drawn, isAdmin, json, refused, type Env, type Shared } from "./api.ts";
import type { Database } from "./leaderboard.ts";

export const REASONS = ["inappropriate", "spam", "harassment", "copyright", "other"] as const;
export const MOST_DETAIL = 300;
export const MOST_REPORTS_A_DAY_EACH = 20;
/** So many people's open reports keep a game off the shelf until the keeper has looked. */
export const REPORTS_THAT_HIDE = 3;
/** How much of the queue the keeper is shown at once: so many things, and so many of the reports of each. */
export const QUEUE_SHOWN = 100;
export const SAID_SHOWN = 20;
/** Whether a game is kept off the shelf by the reports open against it: a condition on `game_stats s`, for a query. */
export const NOT_MUCH_REPORTED = `(SELECT COUNT(*) FROM reports r WHERE r.target_type = 'game' AND r.target_id = s.game_id AND r.status = 'open') < ${REPORTS_THAT_HIDE}`;

const DAY = 86_400_000;

/** The thing reports were about has been dealt with (taken down, deleted): they are closed as acted on. */
export async function resolved(db: Database | undefined, type: "game" | "comment", id: string): Promise<void> {
  await db?.prepare("UPDATE reports SET status = 'actioned' WHERE target_type = ? AND target_id = ? AND status = 'open'").bind(type, id).run();
  // A game that is gone takes what was said on it along: nothing is left there for the keeper to delete.
  if (type === "game")
    await db
      ?.prepare(
        "UPDATE reports SET status = 'actioned' WHERE target_type = 'comment' AND status = 'open' AND target_id IN (SELECT id FROM comments WHERE game_id = ?)",
      )
      .bind(id)
      .run();
}

async function report(request: Request, env: Env, db: Database): Promise<Response> {
  const user = await userOf(request, env);
  if (!user) return refused(401, "sign in with X to report something", { signIn: true });
  if (!fromHere(request)) return refused(403, "not from this site");
  if (user.blocked) return refused(403, "this account cannot report here");
  const said = ((await request.json().catch(() => null)) ?? {}) as { targetType?: unknown; targetId?: unknown; reason?: unknown; detail?: unknown };
  if (said.targetType !== "game" && said.targetType !== "comment") return refused(400, '"targetType" is "game" or "comment"', { field: "targetType" });
  if (typeof said.targetId !== "string" || !/^[A-Za-z0-9]{1,32}$/.test(said.targetId))
    return refused(400, '"targetId" is the id of what is reported', { field: "targetId" });
  if (typeof said.reason !== "string" || !(REASONS as readonly string[]).includes(said.reason))
    return refused(400, `"reason" is one of: ${REASONS.join(", ")}`, { field: "reason", allowed: REASONS });
  const detail = typeof said.detail === "string" ? said.detail.normalize("NFC").trim() : "";
  if ([...detail].length > MOST_DETAIL) return refused(400, `"detail" is at most ${MOST_DETAIL} characters`, { field: "detail" });
  // It is there to be reported.
  // (A comment is there while its game is: one left behind by a game taken down is nobody's to deal with.)
  const on =
    said.targetType === "comment"
      ? await db.prepare("SELECT game_id FROM comments WHERE id = ? AND deleted_at IS NULL").bind(said.targetId).first<{ game_id: string }>()
      : null;
  const there = Boolean(await env.GAMES?.get(`g:${said.targetType === "game" ? said.targetId : (on?.game_id ?? "")}`));
  if (!there) return refused(404, "there is no such thing to report: it was never there, or it is gone");
  const now = Date.now();
  // One a person a thing (said again, it is the report they made), and so many a day: let in and written at once.
  const made = await db
    .prepare(
      `INSERT INTO reports (id, target_type, target_id, reporter_user_id, reason, detail, created_at)
       SELECT ?, ?, ?, ?, ?, ?, ?
       WHERE (SELECT COUNT(*) FROM reports WHERE reporter_user_id = ? AND created_at >= ?) < ?
       ON CONFLICT (target_type, target_id, reporter_user_id) DO NOTHING RETURNING id`,
    )
    .bind(
      drawn(12),
      said.targetType,
      said.targetId,
      user.id,
      said.reason,
      detail || null,
      new Date(now).toISOString(),
      user.id,
      new Date(now - DAY).toISOString(),
      MOST_REPORTS_A_DAY_EACH,
    )
    .first();
  if (made) return json({ ok: true }, 201);
  const before = await db
    .prepare("SELECT 1 AS n FROM reports WHERE target_type = ? AND target_id = ? AND reporter_user_id = ?")
    .bind(said.targetType, said.targetId, user.id)
    .first();
  return before ? json({ ok: true, already: true }) : refused(429, "that is enough reports for one day: thank you");
}

type Open = { target_type: "game" | "comment"; target_id: string; reason: string; detail: string | null; created_at: string; handle: string };
type Said = { id: string; game_id: string; body: string; user_id: string; handle: string; blocked: number };
type Person = { handle: string; blocked: number };

/** What is reported and not yet looked at, gathered by what it is about, the most reported first. */
async function queue(env: Env, db: Database): Promise<Response> {
  // Counted by what they are about first, so that the most reported is first however many reports there are; then
  // what was said of each of those.
  const targets = await db
    .prepare(
      `SELECT target_type, target_id, COUNT(*) AS n FROM reports WHERE status = 'open'
       GROUP BY target_type, target_id ORDER BY n DESC, MIN(created_at) ASC LIMIT ?`,
    )
    .bind(QUEUE_SHOWN)
    .all<{ target_type: "game" | "comment"; target_id: string; n: number }>();
  const about = [];
  for (const target of targets.results) {
    const rows = await db
      .prepare(
        `SELECT r.target_type, r.target_id, r.reason, r.detail, r.created_at, u.handle FROM reports r JOIN users u ON u.id = r.reporter_user_id
         WHERE r.status = 'open' AND r.target_type = ? AND r.target_id = ? ORDER BY r.created_at ASC LIMIT ?`,
      )
      .bind(target.target_type, target.target_id, SAID_SHOWN)
      .all<Open>();
    about.push({
      targetType: target.target_type,
      targetId: target.target_id,
      open: target.n,
      reports: rows.results.map((row) => ({ reason: row.reason, detail: row.detail, at: row.created_at, by: shownHandle(row.handle) })),
    });
  }
  const person = async (id: string): Promise<{ userId: string; handle: string | null; blocked: boolean } | null> => {
    const found = await db.prepare("SELECT handle, blocked FROM users WHERE id = ?").bind(id).first<Person>();
    return found ? { userId: id, handle: shownHandle(found.handle), blocked: found.blocked === 1 } : null;
  };
  const listed = [];
  for (const one of about) {
    if (one.targetType === "game") {
      const kept = await env.GAMES?.get(`g:${one.targetId}`);
      const shared = kept ? (JSON.parse(kept) as Shared) : null;
      const maker = shared?.owner.startsWith("u:") ? await person(shared.owner.slice(2)) : null;
      listed.push({
        ...one,
        game: shared ? { id: shared.id, title: shared.title, path: `/p/${shared.id}`, ...(shared.author && !maker ? { author: shared.author } : {}) } : null,
        maker,
        hidesFromShelf: one.open >= REPORTS_THAT_HIDE,
      });
    } else {
      const said = await db
        .prepare(
          "SELECT c.id, c.game_id, c.body, c.user_id, u.handle, u.blocked FROM comments c JOIN users u ON u.id = c.user_id WHERE c.id = ? AND c.deleted_at IS NULL",
        )
        .bind(one.targetId)
        .first<Said>();
      listed.push({
        ...one,
        comment: said ? { id: said.id, gameId: said.game_id, body: said.body, path: `/p/${said.game_id}` } : null,
        maker: said ? { userId: said.user_id, handle: shownHandle(said.handle), blocked: said.blocked === 1 } : null,
      });
    }
  }
  return json({ reports: listed });
}

/** `POST /api/reports`, and the keeper's `/api/admin/reports`, `/api/admin/reports/dismiss`, `/api/admin/users/blocked`. */
export async function moderation(request: Request, env: Env, parts: string[]): Promise<Response> {
  const db = env.SCORES;
  if (!db) return refused(503, "reports are not set up on this site yet");
  const method = request.method;
  if (parts[0] === "reports" && parts.length === 1 && method === "POST") return report(request, env, db);
  if (parts[0] !== "admin") return refused(404, "no such thing here");
  if (!isAdmin(request, env)) return refused(403, "not allowed");
  if (parts[1] === "reports" && parts.length === 2 && method === "GET") return queue(env, db);
  const said = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  if (parts[1] === "reports" && parts[2] === "dismiss" && method === "POST") {
    // Looked at, and nothing is wrong: the reports are closed, and a game they kept off the shelf is back on it.
    if ((said.targetType !== "game" && said.targetType !== "comment") || typeof said.targetId !== "string")
      return refused(400, '"targetType" and "targetId" say what was reported');
    await db
      .prepare("UPDATE reports SET status = 'dismissed' WHERE target_type = ? AND target_id = ? AND status = 'open'")
      .bind(said.targetType, said.targetId)
      .run();
    return json({ ok: true });
  }
  if (parts[1] === "users" && parts[2] === "blocked" && method === "POST") {
    // Set aside: they share nothing, like and say nothing, post no score, and nothing of theirs is on the shelf.
    if (typeof said.userId !== "string" || typeof said.blocked !== "boolean")
      return refused(400, '"userId" says who, and "blocked" whether they are set aside: true or false');
    const changed = await db
      .prepare("UPDATE users SET blocked = ? WHERE id = ? RETURNING id")
      .bind(said.blocked ? 1 : 0, said.userId)
      .first();
    return changed ? json({ ok: true, blocked: said.blocked }) : refused(404, "nobody has that id");
  }
  return refused(404, "no such thing here");
}
