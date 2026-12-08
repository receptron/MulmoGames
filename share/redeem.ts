// Points turned into something (AUTH_AND_URL_PLAN.md, section 5): creator points alone, asked for by whoever earned
// them and seen to by the keeper by hand. Nothing here pays anything out: a request is a row for the keeper to act
// on, and the points it takes are held in the ledger from the moment it is made.
//
//   GET  /api/points                        what the asker has, what of it can be spent, what there is to ask for
//   POST /api/redemptions                   { reward } — asks for one; the points are held at once
//   GET  /api/admin/redemptions             the keeper's: requests waiting, the oldest first
//   POST /api/admin/redemptions/<id>        { status: approved | fulfilled | rejected, note? }
//
// A site offers nothing until it is told what (`REDEEM_REWARDS`): without, points are only counted.
//
// Points wait before they can be spent (VEST_DAYS): time for a like that was farmed to be found and its game taken
// down, which takes its waiting points with it (`forget` in share/community.ts). There is no job that ripens them:
// whoever asks has theirs ripened then, by the date each was earned.
import { fromHere, userOf } from "./auth.ts";
import { drawn, isAdmin, json, refused, type Env } from "./api.ts";
import type { Database } from "./leaderboard.ts";

/** How long a point waits before it can be spent. */
export const VEST_DAYS = 14;
/** Requests one person may have waiting at a time. */
export const MOST_WAITING = 3;
export const MOST_LISTED = 100;
const DAY = 86_400_000;

export type Reward = { id: string; label: string; points: number };
/** What the site offers, as it was told (`REDEEM_REWARDS`: a JSON list); nothing where it was told nothing sound. */
export function rewardsOf(env: Env): Reward[] {
  if (!env.REDEEM_REWARDS) return [];
  try {
    const said: unknown = JSON.parse(env.REDEEM_REWARDS);
    if (!Array.isArray(said)) return [];
    return said.filter(
      (one): one is Reward =>
        typeof one === "object" &&
        one !== null &&
        typeof (one as Reward).id === "string" &&
        /^[a-z0-9_-]{1,40}$/.test((one as Reward).id) &&
        typeof (one as Reward).label === "string" &&
        (one as Reward).label.length > 0 &&
        (one as Reward).label.length <= 80 &&
        Number.isInteger((one as Reward).points) &&
        (one as Reward).points > 0,
    );
  } catch {
    return [];
  }
}

/** Marks what somebody earned long enough ago as theirs to spend. */
async function ripen(db: Database, userId: string, now: number): Promise<void> {
  await db
    .prepare("UPDATE point_ledger SET status = 'confirmed' WHERE user_id = ? AND bucket = 'creator' AND status = 'pending' AND created_at <= ?")
    .bind(userId, new Date(now - VEST_DAYS * DAY).toISOString())
    .run();
}

/**
 * What can be spent, as SQL over one person's rows: what has ripened, less everything taken — a point taken back
 * counts against them at once, ripe or not, so nothing is spent that is on its way out.
 */
const AVAILABLE = "COALESCE(SUM(CASE WHEN status = 'confirmed' OR (status = 'pending' AND delta < 0) THEN delta ELSE 0 END), 0)";

type Balance = { total: number; available: number };
async function balanceOf(db: Database, userId: string): Promise<Balance> {
  const row = await db
    .prepare(
      `SELECT COALESCE(SUM(CASE WHEN status <> 'void' THEN delta ELSE 0 END), 0) AS total, ${AVAILABLE} AS available
       FROM point_ledger WHERE user_id = ? AND bucket = 'creator'`,
    )
    .bind(userId)
    .first<Balance>();
  return { total: row?.total ?? 0, available: Math.max(0, row?.available ?? 0) };
}

/** The balance a page reads without adding up, brought in line with the ledger. */
const settle = (db: Database, userId: string) =>
  db
    .prepare(
      `UPDATE users SET creator_points = (SELECT COALESCE(SUM(delta), 0) FROM point_ledger WHERE user_id = ? AND bucket = 'creator' AND status <> 'void')
       WHERE id = ?`,
    )
    .bind(userId, userId)
    .run();

type Asked = { id: string; points: number; reward: string; label: string; status: string; note: string | null; created_at: string; updated_at: string };
const shown = (row: Asked) => ({
  id: row.id,
  points: row.points,
  reward: row.reward,
  label: row.label,
  status: row.status,
  ...(row.note ? { note: row.note } : {}),
  at: row.created_at,
  updated: row.updated_at,
});
/** A request stands only with its hold: one written without (a request cut off half-way) is nobody's. */
const BACKED = "EXISTS (SELECT 1 FROM point_ledger l WHERE l.kind = 'redeem_hold' AND l.source_key = 'redeem:' || r.id)";

async function points(request: Request, env: Env, db: Database): Promise<Response> {
  const user = await userOf(request, env);
  if (!user) return refused(401, "sign in to see your points", { signIn: true });
  await ripen(db, user.id, Date.now());
  const balance = await balanceOf(db, user.id);
  const player = (await db.prepare("SELECT player_points FROM users WHERE id = ?").bind(user.id).first<{ player_points: number }>())?.player_points ?? 0;
  const asked = await db
    .prepare(
      `SELECT r.id, r.points, r.reward, r.label, r.status, r.note, r.created_at, r.updated_at FROM redemptions r
       WHERE r.user_id = ? AND ${BACKED} ORDER BY r.created_at DESC, r.id DESC LIMIT 20`,
    )
    .bind(user.id)
    .all<Asked>();
  const rewards = rewardsOf(env);
  return json({
    creator: { total: balance.total, available: balance.available, waiting: Math.max(0, balance.total - balance.available) },
    player: { total: player },
    vestDays: VEST_DAYS,
    // What there is to ask for; a site that offers nothing says so, and the page shows the numbers alone.
    redeem: rewards.length > 0,
    rewards,
    redemptions: asked.results.map(shown),
  });
}

async function ask(request: Request, env: Env, db: Database): Promise<Response> {
  const user = await userOf(request, env);
  if (!user) return refused(401, "sign in to spend your points", { signIn: true });
  if (!fromHere(request)) return refused(403, "not from this site");
  if (user.blocked) return refused(403, "this account has been set aside");
  const said = ((await request.json().catch(() => null)) ?? {}) as { reward?: unknown };
  const reward = rewardsOf(env).find((one) => one.id === said.reward);
  if (!reward) return refused(404, "there is no such thing to ask for here");
  const now = Date.now();
  const at = new Date(now).toISOString();
  const waiting = await db
    .prepare(`SELECT COUNT(*) AS n FROM redemptions r WHERE r.user_id = ? AND r.status IN ('requested', 'approved') AND ${BACKED}`)
    .bind(user.id)
    .first<{ n: number }>();
  if ((waiting?.n ?? 0) >= MOST_WAITING) return refused(429, "that is as many requests as can wait at once: one of them is seen to first");
  await ripen(db, user.id, now);
  const id = drawn(16);
  // The request first, which is nothing by itself; then its hold, by one statement that looks at what there is to
  // spend and takes it or does not. Two requests sent at one moment cannot both be paid for by the same points.
  await db
    .prepare(
      "INSERT INTO redemptions (id, user_id, bucket, points, reward, label, status, created_at, updated_at) VALUES (?, ?, 'creator', ?, ?, ?, 'requested', ?, ?)",
    )
    .bind(id, user.id, reward.points, reward.id, reward.label, at, at)
    .run();
  await db
    .prepare(
      `INSERT INTO point_ledger (id, user_id, bucket, kind, source_key, delta, status, created_at)
       SELECT ?, ?, 'creator', 'redeem_hold', ?, ?, 'confirmed', ?
       WHERE (SELECT ${AVAILABLE} FROM point_ledger WHERE user_id = ? AND bucket = 'creator') >= ?`,
    )
    .bind(drawn(16), user.id, `redeem:${id}`, -reward.points, at, user.id, reward.points)
    .run();
  const held = await db.prepare("SELECT id FROM point_ledger WHERE kind = 'redeem_hold' AND source_key = ?").bind(`redeem:${id}`).first();
  if (!held) {
    await db.prepare("DELETE FROM redemptions WHERE id = ?").bind(id).run();
    const balance = await balanceOf(db, user.id);
    return refused(409, `that takes ${reward.points} points that can be spent, and there are ${balance.available}`, { available: balance.available });
  }
  await settle(db, user.id);
  const balance = await balanceOf(db, user.id);
  return json(
    { id, points: reward.points, reward: reward.id, label: reward.label, status: "requested", available: balance.available, total: balance.total },
    201,
  );
}

type Waiting = Asked & { user_id: string; handle: string | null; blocked: number };
async function keeper(request: Request, db: Database, parts: string[]): Promise<Response> {
  if (parts.length === 2 && request.method === "GET") {
    const rows = await db
      .prepare(
        `SELECT r.id, r.user_id, r.points, r.reward, r.label, r.status, r.note, r.created_at, r.updated_at, u.handle, u.blocked
         FROM redemptions r JOIN users u ON u.id = r.user_id
         WHERE r.status IN ('requested', 'approved') AND ${BACKED} ORDER BY r.created_at ASC, r.id ASC LIMIT ?`,
      )
      .bind(MOST_LISTED)
      .all<Waiting>();
    return json({
      redemptions: rows.results.map((row) => ({
        ...shown(row),
        userId: row.user_id,
        // (A handle given up to somebody else is nobody's name here.)
        handle: row.handle && !row.handle.startsWith("!") ? row.handle : null,
        blocked: row.blocked !== 0,
      })),
    });
  }
  if (parts.length === 3 && request.method === "POST") {
    const said = ((await request.json().catch(() => null)) ?? {}) as { status?: unknown; note?: unknown };
    if (said.status !== "approved" && said.status !== "fulfilled" && said.status !== "rejected")
      return refused(400, '"status" is what became of it: approved, fulfilled or rejected');
    if (said.note !== undefined && (typeof said.note !== "string" || said.note.length > 500)) return refused(400, '"note" is a few words to whoever asked');
    const note = typeof said.note === "string" && said.note.trim() ? said.note.trim() : null;
    const at = new Date().toISOString();
    // Only what is still waiting is decided, and once: what was fulfilled or refused stays so.
    const from = said.status === "approved" ? "('requested')" : "('requested', 'approved')";
    const changed = await db
      .prepare(`UPDATE redemptions SET status = ?, note = COALESCE(?, note), updated_at = ? WHERE id = ? AND status IN ${from} RETURNING user_id, points`)
      .bind(said.status, note, at, parts[2])
      .first<{ user_id: string; points: number }>();
    if (!changed) {
      const now = await db.prepare("SELECT status FROM redemptions WHERE id = ?").bind(parts[2]).first<{ status: string }>();
      return now ? refused(409, `that request is already ${now.status}`, { status: now.status }) : refused(404, "there is no such request");
    }
    if (said.status === "rejected") {
      // Refused: the points held for it are given back, by a row the ledger lets in once.
      await db
        .prepare(
          `INSERT INTO point_ledger (id, user_id, bucket, kind, source_key, delta, status, created_at)
           SELECT ?, ?, 'creator', 'redeem_refund', ?, ?, 'confirmed', ?
           WHERE EXISTS (SELECT 1 FROM point_ledger WHERE kind = 'redeem_hold' AND source_key = ?) ON CONFLICT DO NOTHING`,
        )
        .bind(drawn(16), changed.user_id, `refund:${parts[2]}`, changed.points, at, `redeem:${parts[2]}`)
        .run();
      await settle(db, changed.user_id);
    }
    return json({ ok: true, status: said.status });
  }
  return refused(404, "no such thing here");
}

/** `/api/points`, `/api/redemptions`, and the keeper's `/api/admin/redemptions`. */
export async function redeem(request: Request, env: Env, parts: string[]): Promise<Response> {
  const db = env.SCORES;
  if (!db) return refused(503, "points are not kept on this site yet");
  if (parts[0] === "admin") return isAdmin(request, env) ? keeper(request, db, parts) : refused(403, "not allowed");
  if (parts[0] === "points" && parts.length === 1 && request.method === "GET") return points(request, env, db);
  if (parts[0] === "redemptions" && parts.length === 1 && request.method === "POST") return ask(request, env, db);
  return refused(404, "no such thing here");
}
