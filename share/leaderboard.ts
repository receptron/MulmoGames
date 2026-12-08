// The boards of scores: who ended a game's board with the most, today and of all time. A score is sent as the play
// itself and played again here (share/replay.ts); what is kept is that play, so anybody's place can be checked again.
//
// Like the rest of the service this has no Cloudflare in it: it asks a database through the few calls below, which
// D1 has as they are, and the tests give it SQLite (migrations/ holds the tables).
import { drawn, hashed, isAdmin, json, keyOf, nameProblem, plain, refused, signInNeeded, type Env } from "./api.ts";
import { fromHere, userOf } from "./auth.ts";
import { award, targetOf } from "./points.ts";
import { load, verify, type Bundle, type Run } from "./replay.ts";

/** The part of a D1 database this needs. */
export type Statement = {
  bind(...values: unknown[]): Statement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<unknown>;
};
export type Database = { prepare(sql: string): Statement };

/** A play as it is sent is at most this long. */
export const MOST_RUN_BYTES = 256_000;
/** Plays sent from one address in one day: each is played again here, which is work. */
export const MOST_RUNS_A_DAY = 300;
export const MOST_SHOWN = 50;

/** The player a key's hash belongs to on the boards, where there are boards and they are known there. */
export const playerOf = async (db: Database | undefined, owner: string): Promise<{ name: string } | null> =>
  (await db?.prepare("SELECT name FROM players WHERE owner_id = ?").bind(owner).first<{ name: string }>()) ?? null;
/** Whose a name is on the boards (the hash of their key), by the name as it is compared; null when nobody's. */
export const namedPlayer = async (db: Database | undefined, plainName: string): Promise<string | null> =>
  (await db?.prepare("SELECT owner_id FROM players WHERE plain = ?").bind(plainName).first<{ owner_id: string }>())?.owner_id ?? null;

/** The name somebody already shares games under with this key, where games are shared here: theirs on the boards too. */
async function sharedName(env: Env, owner: string): Promise<string | undefined> {
  const kept = await env.GAMES?.get(`o:${owner}`);
  return kept ? (JSON.parse(kept) as { name?: string }).name : undefined;
}

type Place = { rank: number; of: number; best: number; improved: boolean };
type Row = { id: string; name: string; metric: number; created_at: string };

const boardOf = (game: string, level: number, daily: string) => [game, level, daily] as const;

/** Where a play stands on a board, and among how many: the same score made earlier is ahead. */
type Stood = { id: string; metric: number; created_at: string };
// Whose a play is, as a board shows it. A player with a key is the name they chose. Somebody signed in is their
// handle as it is now, read where the sign-in keeps it — so a board follows a change of handle by itself — and
// nobody by name ("—") while they have none: it went to another account, and they have not signed in since.
const WHOSE = "JOIN players p ON p.owner_id = r.owner_id LEFT JOIN users u ON r.owner_id = 'u:' || u.id";
const NAMED = "CASE WHEN u.id IS NULL THEN p.name WHEN substr(u.handle, 1, 1) = '!' THEN '—' ELSE '@' || u.handle END";
/** Which way a game's boards run: the SQL for "better than", and for the best first. Never anything a request wrote. */
type Way = { better: ">" | "<"; first: "DESC" | "ASC" };
const wayOf = (bundle: Bundle): Way => (load(bundle).game.bestIs === "lowest" ? { better: "<", first: "ASC" } : { better: ">", first: "DESC" });
async function standing(db: Database, way: Way, board: readonly [string, number, string], run: Stood): Promise<{ rank: number; of: number }> {
  const where = "game_id = ? AND level_idx = ? AND daily_key = ?";
  const ahead = await db
    .prepare(`SELECT COUNT(*) AS n FROM runs WHERE ${where} AND (metric ${way.better} ? OR (metric = ? AND (created_at < ? OR (created_at = ? AND id < ?))))`)
    .bind(...board, run.metric, run.metric, run.created_at, run.created_at, run.id)
    .first<{ n: number }>();
  const all = await db
    .prepare(`SELECT COUNT(*) AS n FROM runs WHERE ${where}`)
    .bind(...board)
    .first<{ n: number }>();
  return { rank: (ahead?.n ?? 0) + 1, of: all?.n ?? 0 };
}

/** Keeps a play on a board if it is its player's best there, and says where they stand. */
async function enter(
  db: Database,
  way: Way,
  board: readonly [string, number, string],
  owner: string,
  run: { score: number; seed: number | null; inputs: number },
  log: string,
  at: string,
): Promise<Place> {
  const id = drawn(12);
  // One row for each player on each board; a new play takes its place only when it is better.
  await db
    .prepare(
      `INSERT INTO runs (id, game_id, level_idx, daily_key, owner_id, metric, seed, inputs, replay, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (game_id, level_idx, daily_key, owner_id) DO UPDATE SET
         id = excluded.id, metric = excluded.metric, seed = excluded.seed, inputs = excluded.inputs,
         replay = excluded.replay, created_at = excluded.created_at
       WHERE excluded.metric ${way.better} runs.metric`,
    )
    .bind(id, ...board, owner, run.score, run.seed, run.inputs, log, at)
    .run();
  const kept = await db
    .prepare("SELECT id, metric, created_at FROM runs WHERE game_id = ? AND level_idx = ? AND daily_key = ? AND owner_id = ?")
    .bind(...board, owner)
    .first<Stood>();
  const stood = kept ?? { id, metric: run.score, created_at: at };
  return { ...(await standing(db, way, board, stood)), best: stood.metric, improved: stood.id === id };
}

/** How often one address has sent a play today. The address is not kept: its hash is, and yesterday's are forgotten. */
async function sentToday(db: Database, request: Request, day: string): Promise<number> {
  const key = (await hashed(`${day}:${request.headers.get("cf-connecting-ip") ?? "local"}`)).slice(0, 24);
  await db.prepare("INSERT INTO sent (key, day, count) VALUES (?, ?, 1) ON CONFLICT (key) DO UPDATE SET count = count + 1").bind(key, day).run();
  const count = (await db.prepare("SELECT count FROM sent WHERE key = ?").bind(key).first<{ count: number }>())?.count ?? 1;
  if (count === 1) await db.prepare("DELETE FROM sent WHERE day < ?").bind(day).run();
  return count;
}

async function post(request: Request, env: Env, db: Database, games: Record<string, Bundle>): Promise<Response> {
  const text = await request.text();
  if (text.length > MOST_RUN_BYTES) return refused(413, `a play is at most ${MOST_RUN_BYTES} characters when written down; this is ${text.length}`);
  const body = JSON.parse(text) as Run & { game?: unknown; name?: unknown };
  const bundle = typeof body.game === "string" && Object.hasOwn(games, body.game) ? games[body.game] : undefined;
  if (!bundle) return refused(404, "no scores are kept of that game");
  const game = body.game as string;
  const way = wayOf(bundle);

  const now = Date.now();
  const at = new Date(now).toISOString();
  if ((await sentToday(db, request, at.slice(0, 10))) > MOST_RUNS_A_DAY) return refused(429, "that is enough plays from one place for one day: try tomorrow");

  // Who it is: whoever is signed in (a page of this site, by its cookie), or the key they hold, or a new key for
  // somebody's first score. A key is 32 letters and digits, and one that is sent says who it is whatever the cookie.
  const given = keyOf(request);
  if (given !== undefined && !/^[A-Za-z0-9]{32}$/.test(given)) return refused(403, "that key is not known here");
  const user = given === undefined ? await userOf(request, env) : null;
  if (user && !fromHere(request)) return refused(403, "not from this site");
  if (user?.blocked) return refused(403, "this account cannot post scores here");
  if (!user && signInNeeded(env)) return refused(401, "sign in with X to put a score on the board", { signIn: true });
  // Their handle went to another account, and they have not signed in since: there is no name to stand under.
  if (user && !user.handle) return refused(403, "sign in again: a score stands under your X name as it is now");
  const key = given ?? drawn(32);
  const owner = user ? `u:${user.id}` : await hashed(key);
  const player = await db.prepare("SELECT name FROM players WHERE owner_id = ?").bind(owner).first<{ name: string }>();
  // Somebody signed in stands under their handle, as it is now. Whoever shares games under a name has that name
  // here, whatever is typed: one person, one name.
  let name = user ? `@${user.handle}` : (player?.name ?? (await sharedName(env, owner)));
  if (name === undefined) {
    // A name is chosen once, with the first score, and is theirs alone from then on.
    if (typeof body.name !== "string" || !body.name.trim()) return refused(400, "a score is kept under a name: choose one", { field: "name" });
    name = body.name.normalize("NFKC").trim();
    const problem = nameProblem(name);
    if (problem) return refused(400, problem, { field: "name" });
    const taken = await db.prepare("SELECT owner_id FROM players WHERE plain = ?").bind(plain(name)).first<{ owner_id: string }>();
    // A name somebody shares games under is theirs here too.
    const shared = await env.GAMES?.get(`n:${plain(name)}`);
    if (taken || (shared && shared !== owner)) return refused(409, "somebody already has that name: choose another", { field: "name" });
  }

  // The play is played again here: the score is what it ends with, whatever was claimed.
  const run = verify(bundle, body, now, Date.now);
  if (typeof run === "string") return refused(422, `that play does not stand: ${run}`);

  if (user) {
    // Their row says only that they play: the name a board shows is their handle as it is now, read from `users`.
    // (`plain` is what makes a chosen name one player's; no chosen name is written like this.)
    await db
      .prepare("INSERT INTO players (owner_id, name, plain, created_at) VALUES (?, ?, ?, ?) ON CONFLICT (owner_id) DO NOTHING")
      .bind(owner, name, owner, at)
      .run();
  } else if (!player) {
    try {
      await db.prepare("INSERT INTO players (owner_id, name, plain, created_at) VALUES (?, ?, ?, ?)").bind(owner, name, plain(name), at).run();
    } catch {
      // Two took the same name in the same moment: the table lets one in.
      return refused(409, "somebody already has that name: choose another", { field: "name" });
    }
  }
  const log = JSON.stringify(body.log);
  // A day's play counts on the day's board and on the board of all time.
  const daily = run.daily ? await enter(db, way, boardOf(game, run.level, run.daily), owner, run, log, at) : undefined;
  const all = await enter(db, way, boardOf(game, run.level, ""), owner, run, log, at);
  // What the play earned: for somebody signed in alone, since points are a user's.
  const points = user ? await award(db, user.id, bundle, run, at.slice(0, 10), at, () => drawn(16)) : null;
  return json(
    {
      score: run.score,
      name,
      ...(daily ? { daily: { date: run.daily, ...daily } } : {}),
      all,
      ...(points ? { points } : {}),
      ...(given || user ? {} : { key }),
    },
    201,
  );
}

async function top(request: Request, env: Env, db: Database, games: Record<string, Bundle>, game: string): Promise<Response> {
  if (!Object.hasOwn(games, game)) return refused(404, "no scores are kept of that game");
  const asked = new URL(request.url).searchParams;
  const level = Number(asked.get("level") ?? 0);
  const daily = asked.get("daily") ?? "";
  if (!Number.isInteger(level) || level < 0 || level > 999) return refused(400, '"level" is a whole number, counted from 0');
  if (daily && !/^\d{4}-\d{2}-\d{2}$/.test(daily)) return refused(400, '"daily" is a date, written 2026-12-06');
  const limit = Math.max(1, Math.min(MOST_SHOWN, Math.floor(Number(asked.get("limit") ?? 10)) || 10));
  const board = boardOf(game, level, daily);
  const way = wayOf(games[game]!);
  const rows = await db
    .prepare(
      `SELECT r.id, ${NAMED} AS name, r.metric, r.created_at FROM runs r ${WHOSE}
       WHERE r.game_id = ? AND r.level_idx = ? AND r.daily_key = ? ORDER BY r.metric ${way.first}, r.created_at ASC, r.id ASC LIMIT ?`,
    )
    .bind(...board, limit)
    .all<Row>();
  const count = await db
    .prepare("SELECT COUNT(*) AS n FROM runs WHERE game_id = ? AND level_idx = ? AND daily_key = ?")
    .bind(...board)
    .first<{ n: number }>();
  // Whoever asks with their key is told their own name and place, wherever on the board it is.
  const key = keyOf(request);
  const user = key ? null : await userOf(request, env);
  const owner = key ? await hashed(key) : user ? `u:${user.id}` : undefined;
  const player = owner ? await db.prepare("SELECT name FROM players WHERE owner_id = ?").bind(owner).first<{ name: string }>() : null;
  // Somebody signed in is their handle as it is now, before their first score and after a change of it.
  const name = user ? (user.handle ? `@${user.handle}` : undefined) : (player?.name ?? (owner ? await sharedName(env, owner) : undefined));
  const target = daily && daily === new Date().toISOString().slice(0, 10) ? targetOf(games[game]!, daily) : null;
  const mine = player
    ? await db
        .prepare("SELECT id, metric, created_at FROM runs WHERE game_id = ? AND level_idx = ? AND daily_key = ? AND owner_id = ?")
        .bind(...board, owner)
        .first<Stood>()
    : null;
  return json({
    game,
    level,
    ...(daily ? { daily } : {}),
    of: count?.n ?? 0,
    top: rows.results.map((row, at) => ({ rank: at + 1, name: row.name, score: row.metric, run: row.id, at: row.created_at })),
    // Their name: the one their scores stand under, or the one they share games under and a first score will take.
    ...(name ? { name } : {}),
    ...(mine ? { you: { rank: (await standing(db, way, board, mine)).rank, score: mine.metric } } : {}),
    // Today's board, where the day has a target: the score a play must pass to earn the day's point.
    ...(target !== null ? { target } : {}),
    // A score here needs somebody signed in: there is no name to type.
    ...(signInNeeded(env) ? { signInNeeded: true } : {}),
  });
}

/** A play as it was kept: with the game, anybody can play it again and see the score it ends with. */
async function kept(db: Database, id: string): Promise<Response> {
  const row = await db
    .prepare(
      `SELECT r.id, r.game_id, r.level_idx, r.daily_key, r.metric, r.seed, r.replay, r.created_at, ${NAMED} AS name
       FROM runs r ${WHOSE} WHERE r.id = ?`,
    )
    .bind(id)
    .first<{
      id: string;
      game_id: string;
      level_idx: number;
      daily_key: string;
      metric: number;
      seed: number | null;
      replay: string;
      created_at: string;
      name: string;
    }>();
  if (!row) return refused(404, "there is no play at this address: it was bettered, or it was never kept");
  return json({
    id: row.id,
    game: row.game_id,
    level: row.level_idx,
    ...(row.daily_key ? { daily: row.daily_key } : {}),
    ...(row.seed === null ? {} : { seed: row.seed }),
    name: row.name,
    score: row.metric,
    at: row.created_at,
    log: JSON.parse(row.replay) as unknown,
  });
}

/** Answers what is asked of the boards: /api/scores, /api/runs/<id>, /api/players/<name>. */
export async function boards(request: Request, env: Env, parts: string[]): Promise<Response> {
  const db = env.SCORES;
  const games = env.ranked ?? {};
  const method = request.method;
  // A site with no database has no boards: asked for one, it says so plainly (not as a failure — a page asks every time
  // a play ends); sent a play, it cannot keep it.
  if (!db && method === "GET" && parts[0] === "scores") return json({ kept: false });
  if (!db) return refused(503, "scores are not kept on this site yet");
  if (parts[0] === "scores" && parts.length === 1 && method === "POST") return post(request, env, db, games);
  if (parts[0] === "scores" && parts.length === 2 && method === "GET") return top(request, env, db, games, parts[1]!);
  if (parts[0] === "runs" && parts.length === 2 && method === "GET") return kept(db, parts[1]!);
  if (parts[0] === "players" && parts.length === 2 && method === "DELETE") {
    // The keeper's: a name that should not stand goes, with every score under it.
    if (!isAdmin(request, env)) return refused(403, "not allowed");
    // A name as a board shows it: one somebody chose, or "@handle" — whoever is signed in under that handle now.
    const name = decodeURIComponent(parts[1]!);
    const player = name.startsWith("@")
      ? await db
          .prepare("SELECT p.owner_id FROM players p JOIN users u ON p.owner_id = 'u:' || u.id WHERE u.handle_lower = ?")
          .bind(name.slice(1).toLowerCase())
          .first<{ owner_id: string }>()
      : await db.prepare("SELECT owner_id FROM players WHERE plain = ?").bind(plain(name)).first<{ owner_id: string }>();
    if (!player) return refused(404, "nobody has that name");
    await db.prepare("DELETE FROM runs WHERE owner_id = ?").bind(player.owner_id).run();
    await db.prepare("DELETE FROM players WHERE owner_id = ?").bind(player.owner_id).run();
    return json({ ok: true });
  }
  return refused(404, "no such thing here");
}
