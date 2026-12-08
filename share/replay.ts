// A score is never taken on anybody's word: what is sent is the play — which board, and every input — and it is
// played again here, without a page, by the same engine. The score is what that play ends with. The engine is
// deterministic, so a play that happened in a browser ends the same way here, and one that did not happen cannot
// be written down.
import { bestOf, dispatch, loadGame, loadLevel, startLevel, type Game, type Level } from "../src/index.ts";
import { dailyLevel, dailySeed, dayOf } from "../src/daily.ts";
import { unpack } from "../src/replay.ts";

/**
 * A play is at most this many inputs, and is played again in at most this long. The count is the bound that always
 * holds: on Cloudflare a clock does not move while code runs without waiting on anything, so there the time is
 * bounded by the count (about 0.2 ms an input for the heaviest game here) and by the host's own limit on a request.
 */
export const MOST_INPUTS = 20_000;
export const MOST_MS = 5_000;

/** A game the site keeps scores of: its documents as they are on disk. */
export type Bundle = { game: unknown; levels: unknown[] };
export type Loaded = { game: Game; levels: Level[] };

const loaded = new WeakMap<Bundle, Loaded>();
/** The game and its levels, checked once and kept while this runs. */
export function load(bundle: Bundle): Loaded {
  const had = loaded.get(bundle);
  if (had) return had;
  const game = loadGame(bundle.game);
  const made = { game, levels: bundle.levels.map((level) => loadLevel(game, level)) };
  loaded.set(bundle, made);
  return made;
}

/** What was sent of a play. */
export type Run = { level?: unknown; daily?: unknown; seed?: unknown; log?: unknown };
/** A play that was played again and stands: where it was, what it scored, and how it is kept. */
export type Verified = { level: number; daily: string; seed: number | null; score: number; inputs: number; vars: Record<string, unknown> };

const DAY = 86_400_000;
const whole = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value);

/**
 * Plays a run again and says what it scored, or why it does not stand (a text). `now` is the time here, in
 * milliseconds: a board of the day is taken on its day and the day after (a play begun before midnight), no other.
 */
export function verify(bundle: Bundle, run: Run, now: number, clock: () => number = () => now, requireScore = true): Verified | string {
  const { game, levels } = load(bundle);
  if (requireScore && game.best === undefined) return "this game keeps no score";
  const fresh = game.random === "fresh";

  let level: number;
  let seed: number | undefined;
  let daily = "";
  if (run.daily !== undefined) {
    if (!game.daily) return "this game has no board of the day";
    if (typeof run.daily !== "string" || (run.daily !== dayOf(now) && run.daily !== dayOf(now - DAY))) return "that is not today's board";
    daily = run.daily;
    // The level and the seed are worked out here from the date: nobody chooses the day's board.
    level = dailyLevel(game.daily, levels.length, daily);
    if (run.level !== undefined && run.level !== level) return "the board of the day is not that level";
    if (fresh) seed = dailySeed(game.id, daily);
  } else {
    if (!whole(run.level) || run.level < 0 || run.level >= levels.length) return `"level" is a whole number from 0 to ${levels.length - 1}`;
    level = run.level;
    if (fresh) {
      if (!whole(run.seed) || run.seed < -2_147_483_648 || run.seed > 2_147_483_647) return 'a play dealt afresh needs its "seed": a whole number';
      seed = run.seed;
    } else if (run.seed !== undefined) return "this game is not dealt from a seed";
  }

  const log = unpack(run.log, MOST_INPUTS);
  if (typeof log === "string") return log;
  if (log.length === 0) return "a play has at least one input";

  const began = clock();
  let state = startLevel(game, levels[level]!, seed === undefined ? {} : { seed });
  for (const [at, input] of log.entries()) {
    // Only what a player's hands can give: a rule's own events are raised by rules.
    if (input.type !== "tick" && !input.type.startsWith("input.")) return `input ${at + 1}: "${input.type}" is not something a player does`;
    if (state.outcome) return `input ${at + 1}: the play had already ended`;
    const result = dispatch(game, state, input);
    if (result.error) return `input ${at + 1}: ${result.error}`;
    // Taking a move back and starting again are not part of a play as it is written down: the log is what remained.
    if (result.request) return `input ${at + 1}: "${input.type}" is not part of a play as it is sent`;
    if (!result.changed) return `input ${at + 1}: it does nothing there`;
    state = result.state;
    if (clock() - began > MOST_MS) return "the play takes too long to play again";
  }
  if (!state.outcome) return "the play has not ended";
  if (!requireScore) {
    if (state.outcome.result !== "win") return "the play was not won";
    const score = bestOf(game, state) ?? 0;
    return { level, daily, seed: seed ?? null, score, inputs: log.length, vars: state.vars };
  }
  const score = bestOf(game, state);
  if (score === null) return "the play ended without a score";
  return { level, daily, seed: seed ?? null, score, inputs: log.length, vars: state.vars };
}
