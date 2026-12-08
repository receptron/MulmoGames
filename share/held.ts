// A day's play the site holds itself (AUTH_AND_URL_PLAN.md, section 6: the word of the day). A game whose day has a
// secret (`daily.secret`) cannot be played on a page and checked afterwards — a page that has the word has nothing
// to guess. So the page has no play at all: it sends each input here, the engine plays it here, and what goes back
// is the state without the secret. One play a person a day, kept in the database as it stands; when it has ended
// the state is told whole, and there is no second.
//
//   GET  /api/daily/<game>            what the asker's play of today is, as it stands (nothing is written)
//   POST /api/daily/<game>            { day, input } — one input of it
//
// It is somebody signed in's: a play nobody owns could be begun again by anybody.
import { dispatch, startLevel, type Game, type GameEvent, type GameState, type Level } from "../src/index.ts";
import { dayNumber } from "../src/daily.ts";
import { fromHere, userOf } from "./auth.ts";
import { drawn, json, refused, signInNeeded, type Env } from "./api.ts";
import type { Database } from "./leaderboard.ts";
import { grant, type Earned } from "./points.ts";
import { load, type Bundle } from "./replay.ts";

/** What the day's play won earns its player: once a day. */
export const POINTS_FOR_THE_DAY = 1;
/** An input is a few words: a key, a cell. */
const MOST_INPUT_BYTES = 1024;
/** A play is bounded as any is: nobody types at one for ever. */
const MOST_INPUTS = 2000;

/** What the secret of a day is chosen with: a secret of the site's, said to nobody. */
const keyOf = (env: Env): string | null => env.DAILY_SECRET || env.X_CLIENT_SECRET || null;
/** Whether this site holds days at all: it needs somebody to hold them for, and a secret to choose with. */
const holds = (env: Env): boolean => signInNeeded(env) && keyOf(env) !== null;

/**
 * The day's secret: one of the game's texts, by a number nobody can work out without the site's key. Never one a
 * level of the game is drawn with: what anybody practises on, signed in or not, says nothing of the day's.
 */
export async function secretOf(key: string, game: Game, levels: Level[], day: string): Promise<string> {
  const { var: named, from } = game.daily!.secret!;
  const all = (game.data as Record<string, unknown>)[from] as string[];
  const drawn = new Set(levels.map((level) => level.vars?.[named]));
  const apart = all.filter((text) => !drawn.has(text));
  const texts = apart.length > 0 ? apart : all;
  const signing = await crypto.subtle.importKey("raw", new TextEncoder().encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const made = new Uint8Array(await crypto.subtle.sign("HMAC", signing, new TextEncoder().encode(`daily:${game.id}:${day}`)));
  // Six bytes: far more than there are texts, so every one is as likely as another.
  const number = made.slice(0, 6).reduce((sum, byte) => sum * 256 + byte, 0);
  return texts[number % texts.length]!;
}

/** The day's play as it begins: the level as it is drawn, with the secret in its variable. */
async function begun(key: string, game: Game, levels: Level[], day: string): Promise<GameState> {
  const level = levels[game.daily!.level]!;
  return startLevel(game, { ...level, vars: { ...level.vars, [game.daily!.secret!.var]: await secretOf(key, game, levels, day) } });
}

/** A state as a page may have it: without the secret while there is something left to guess. */
function told(game: Game, state: GameState): GameState {
  if (state.outcome) return state;
  return { ...state, vars: { ...state.vars, [game.daily!.secret!.var]: "" } };
}

type Kept = { state_json: string; inputs: number; status: string };
const keptOf = (db: Database, game: string, day: string, user: string) =>
  db.prepare("SELECT state_json, inputs, status FROM daily_attempts WHERE game_id = ? AND daily_key = ? AND user_id = ?").bind(game, day, user).first<Kept>();

export async function held(request: Request, env: Env, parts: string[]): Promise<Response> {
  const db = env.SCORES;
  const bundle = Object.hasOwn(env.held ?? {}, parts[1] ?? "") ? env.held![parts[1]!] : undefined;
  if (parts.length !== 2 || (request.method !== "GET" && request.method !== "POST")) return refused(404, "nothing here");
  // A site that holds no days says so, as it says it keeps no boards: the page then offers none.
  if (!db || !bundle || !holds(env)) return json({ held: false });
  const { game, levels } = load(bundle as Bundle);
  const level = game.daily?.secret ? levels[game.daily.level] : undefined;
  if (!level) return json({ held: false });
  const key = keyOf(env)!;
  const user = await userOf(request, env);
  if (!user) return request.method === "GET" ? json({ held: true, signIn: true }) : refused(401, "sign in to play the day's", { signIn: true });
  if (user.blocked) return refused(403, "this account has been set aside");

  const at = new Date().toISOString();
  const today = at.slice(0, 10);
  const number = dayNumber(game.daily!.epoch, today);
  const kept = await keptOf(db, game.id, today, user.id);

  if (request.method === "GET") {
    const state = kept ? (JSON.parse(kept.state_json) as GameState) : await begun(key, game, levels, today);
    return json({ held: true, day: today, ...(number === null ? {} : { number }), state: told(game, state) });
  }

  if (!fromHere(request)) return refused(403, "not from this site");
  const text = await request.text();
  if (text.length > MOST_INPUT_BYTES) return refused(413, "an input is a few words");
  let body: { day?: unknown; input?: unknown };
  try {
    body = JSON.parse(text) as typeof body;
  } catch {
    return refused(400, "the request is not JSON");
  }
  // A page left open over midnight is playing a day that is over: it is told which day it is, and begins that one.
  if (body.day !== today) return refused(409, "that day is over", { day: today });
  const input = body.input as GameEvent | null;
  if (typeof input !== "object" || input === null || typeof input.type !== "string" || !input.type.startsWith("input."))
    return refused(400, '"input" is something a player does: { "type": "input.…" }');

  const before = kept ? (JSON.parse(kept.state_json) as GameState) : await begun(key, game, levels, today);
  const count = kept?.inputs ?? 0;
  if (before.outcome) return refused(409, "today's play has ended: there is one a day", { state: before });
  if (count >= MOST_INPUTS) return refused(409, "that is enough inputs for one play");
  const result = dispatch(game, before, input);
  if (result.error) return refused(422, result.error);
  // The one play there is cannot be taken back or begun again.
  if (result.request) return refused(409, "the day's play is played once: nothing is taken back, and it is not begun again");
  let points: Earned | null = null;
  if (result.changed) {
    const state = result.state;
    const status = state.outcome?.result ?? "playing";
    const written = JSON.stringify(state);
    // Two inputs sent at one moment were both played from the same state: the first to be written is the play, and
    // the other is told to look again.
    if (kept)
      await db
        .prepare(
          "UPDATE daily_attempts SET state_json = ?, inputs = ?, status = ?, updated_at = ? WHERE game_id = ? AND daily_key = ? AND user_id = ? AND inputs = ?",
        )
        .bind(written, count + 1, status, at, game.id, today, user.id, count)
        .run();
    else
      await db
        .prepare(
          `INSERT INTO daily_attempts (game_id, daily_key, user_id, state_json, inputs, status, created_at, updated_at)
           VALUES (?, ?, ?, ?, 1, ?, ?, ?) ON CONFLICT DO NOTHING`,
        )
        .bind(game.id, today, user.id, written, status, at, at)
        .run();
    // What is kept now says whose input it was (the same input sent twice at once is one input, and both are told so).
    const now = await keptOf(db, game.id, today, user.id);
    if (now?.inputs !== count + 1 || now.state_json !== written)
      return refused(409, "another input came first", now ? { state: told(game, JSON.parse(now.state_json) as GameState) } : {});
    if (status === "win") points = await grant(db, user.id, game.id, [{ id: `daily:${today}`, points: POINTS_FOR_THE_DAY }], at, () => drawn(16));
  }
  return json({
    day: today,
    changed: result.changed,
    state: told(game, result.changed ? result.state : before),
    sounds: result.sounds,
    toasts: result.toasts,
    shake: result.shake,
    ...(points ? { points: { earned: points.earned, total: points.total } } : {}),
  });
}
