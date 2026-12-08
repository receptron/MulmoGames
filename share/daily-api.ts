// Daily status (today's checkmarks & streak) and replay-verified daily puzzle clears (without a score leaderboard).
//   GET  /api/daily/status          today's 4 daily checkmarks, 2048 milestone, consecutive daily streak, player points
//   POST /api/daily/<game>/clear    { daily, log } — verifies today's puzzle win and grants +1 player point (no leaderboard)
import { dayCount, dayOf } from "../src/daily.ts";
import { drawn, json, refused, type Env } from "./api.ts";
import { fromHere, userOf } from "./auth.ts";
import { grant } from "./points.ts";
import { verify } from "./replay.ts";

export const DAILY_GAMES = ["letter-loom", "pebble-pop", "lantern-keeper", "mosaic-drop"] as const;
const MOST_CLEAR_BYTES = 16 * 1024;
const DAILY_KEY_RE = /^achieve:[^:]+:daily:(\d{4}-\d{2}-\d{2}):/;

/** Computes the consecutive UTC day streak ending at `today` (or `yesterday` if today has no clear yet). */
export function streakOf(dates: Iterable<string>, today: string): number {
  const days = new Set<number>();
  for (const date of dates) {
    const n = dayCount(date);
    if (n !== null) days.add(n);
  }
  const nowDay = dayCount(today);
  if (nowDay === null) return 0;
  let cursor = days.has(nowDay) ? nowDay : days.has(nowDay - 1) ? nowDay - 1 : null;
  if (cursor === null) return 0;
  let streak = 0;
  while (days.has(cursor)) {
    streak++;
    cursor--;
  }
  return streak;
}

/** GET /api/daily/status */
export async function dailyStatus(request: Request, env: Env): Promise<Response> {
  const today = dayOf(Date.now());
  const db = env.SCORES;
  const canSignIn = Boolean(db && env.X_CLIENT_ID);
  const completed: Record<string, boolean> = Object.fromEntries(DAILY_GAMES.map((id) => [id, false]));
  const milestones: Record<string, boolean> = { "grove-doubles": false };

  const user = db ? await userOf(request, env) : null;
  if (!db || !user) {
    return json({
      date: today,
      signedIn: false,
      signIn: canSignIn,
      completed,
      milestones,
      streak: 0,
      playerPoints: 0,
    });
  }

  const rows = await db
    .prepare("SELECT source_key FROM point_ledger WHERE user_id = ? AND bucket = 'player' AND kind = 'earn_achievement' AND status <> 'void'")
    .bind(user.id)
    .all<{ source_key: string | null }>();

  const earnedDates: string[] = [];
  for (const row of rows.results) {
    const key = row.source_key ?? "";
    const match = DAILY_KEY_RE.exec(key);
    if (match) {
      const date = match[1]!;
      earnedDates.push(date);
      if (date === today) {
        for (const id of DAILY_GAMES) {
          if (key === `achieve:${id}:daily:${today}:${user.id}`) completed[id] = true;
        }
      }
    }
    if (key === `achieve:grove-doubles:stone-2048:${user.id}`) milestones["grove-doubles"] = true;
  }

  const playerPoints = (await db.prepare("SELECT player_points FROM users WHERE id = ?").bind(user.id).first<{ player_points: number }>())?.player_points ?? 0;

  return json({
    date: today,
    signedIn: true,
    signIn: canSignIn,
    ...(user.handle ? { handle: user.handle } : {}),
    completed,
    milestones,
    streak: streakOf(earnedDates, today),
    playerPoints,
  });
}

/** POST /api/daily/<game>/clear */
export async function dailyClear(request: Request, env: Env, gameId: string): Promise<Response> {
  const db = env.SCORES;
  if (!db) return refused(503, "daily clears are not set up on this site yet");
  const bundle = Object.hasOwn(env.puzzles ?? {}, gameId) ? env.puzzles![gameId] : undefined;
  if (!bundle) return refused(404, "no daily puzzle clear is kept for that game");
  const user = await userOf(request, env);
  if (!user) return refused(401, "sign in with X to record today's clear", { signIn: true });
  if (!fromHere(request)) return refused(403, "not from this site");
  if (user.blocked) return refused(403, "this account has been set aside");

  const text = await request.text();
  if (text.length > MOST_CLEAR_BYTES) return refused(413, "that play is too long to check");
  let body: { daily?: unknown; log?: unknown };
  try {
    body = JSON.parse(text) as typeof body;
  } catch {
    return refused(400, "the request is not JSON");
  }
  if (typeof body.daily !== "string") return refused(400, '"daily" is today\'s date');

  const now = Date.now();
  const at = new Date(now).toISOString();
  const today = at.slice(0, 10);
  const verified = verify(bundle, { daily: body.daily, log: body.log }, now, Date.now, false);
  if (typeof verified === "string") return refused(422, `that play does not stand: ${verified}`);

  const earned =
    verified.daily === today
      ? await grant(db, user.id, gameId, [{ id: `daily:${today}`, points: 1 }], at, () => drawn(16))
      : {
          earned: 0,
          total: (await db.prepare("SELECT player_points FROM users WHERE id = ?").bind(user.id).first<{ player_points: number }>())?.player_points ?? 0,
          for: [],
        };

  return json({ cleared: true, daily: verified.daily, points: { earned: earned.earned, total: earned.total } }, 201);
}
