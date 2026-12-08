// Points a player earns by playing (AUTH_AND_URL_PLAN.md, section 6). Nothing is earned on anybody's word: a
// milestone is looked for in a play the site has just played again itself (share/replay.ts), and each is earned once
// — the ledger refuses a second row for the same thing. Only somebody signed in earns: points belong to a user.
import { dispatch, startLevel, bestOf } from "../src/engine.ts";
import { dailySeed } from "../src/daily.ts";
import { inputsFor } from "../src/solve.ts";
import type { Database } from "./leaderboard.ts";
import { load, type Bundle, type Verified } from "./replay.ts";

/**
 * What a game gives points for. `daily`: today's board, once a day — `beats: "first"` asks for more than the day's
 * target (below), `cleared` for a play that stands at all (a puzzle: only a won play does). A day that is past
 * gives nothing. `once`: the first play ever that ends with a variable at least so high.
 */
export type Milestones = {
  daily?: { points: number; beats?: "first" };
  once?: { id: string; var: string; atLeast: number; points: number }[];
};
/** The games that give points, by id: the site's own, whose plays it can play again. */
export const MILESTONES: Record<string, Milestones> = {
  "grove-doubles": { once: [{ id: "stone-2048", var: "best", atLeast: 2048, points: 5 }] },
  // A puzzle of the day: the day's level, solved. A play that was not won is no play to the boards at all.
  "lantern-keeper": { daily: { points: 1 } },
  "mosaic-drop": { daily: { points: 1 } },
  "pebble-pop": { daily: { points: 1, beats: "first" } },
};

const targets = new Map<string, number | null>();
/**
 * A day's target on a board dealt by chance, where boards differ too much for one number to be fair: what a player
 * scores who always takes the first move there is. It is worked out from the day's board alone, so it is the same
 * for everybody and can be shown before anybody plays.
 */
export function targetOf(bundle: Bundle, day: string, milestones: Record<string, Milestones> = MILESTONES): number | null {
  const { game, levels } = load(bundle);
  if (milestones[game.id]?.daily?.beats !== "first" || !game.daily) return null;
  const key = `${game.id}:${day}`;
  if (targets.has(key)) return targets.get(key)!;
  let state = startLevel(game, levels[game.daily.level]!, { seed: dailySeed(game.id, day) });
  for (let step = 0; step < 2000 && !state.outcome; step++) {
    const next = inputsFor(game, state)
      .map((input) => dispatch(game, state, input))
      .find((result) => result.changed && !result.error);
    if (!next) break;
    state = next.state;
  }
  const target = state.outcome ? bestOf(game, state) : null;
  if (targets.size > 64) targets.clear();
  targets.set(key, target);
  return target;
}

export type Earned = { earned: number; total: number; for: string[] };

/** Writes down what a play earned its player (nothing twice), and says what that was and what they have in all. */
export async function award(
  db: Database,
  userId: string,
  bundle: Bundle,
  run: Verified,
  today: string,
  at: string,
  draw: () => string,
  milestones: Record<string, Milestones> = MILESTONES,
): Promise<Earned | null> {
  const { game } = load(bundle);
  const given = milestones[game.id];
  if (!given) return null;
  const reached: { id: string; points: number }[] = [];
  if (given.daily && run.daily === today) {
    const target = given.daily.beats === "first" ? targetOf(bundle, today, milestones) : null;
    if (given.daily.beats !== "first" || (target !== null && run.score > target)) reached.push({ id: `daily:${today}`, points: given.daily.points });
  }
  for (const one of given.once ?? []) {
    const value = run.vars[one.var];
    if (typeof value === "number" && value >= one.atLeast) reached.push({ id: one.id, points: one.points });
  }
  return grant(db, userId, game.id, reached, at, draw);
}

/**
 * Writes what somebody reached into the ledger — each thing once, whoever asks twice — and says what was new and what
 * they have in all. For a play the site has played itself: by playing it again (above), or by holding it (share/held.ts).
 */
export async function grant(
  db: Database,
  userId: string,
  gameId: string,
  reached: { id: string; points: number }[],
  at: string,
  draw: () => string,
): Promise<Earned> {
  const earned: { id: string; points: number }[] = [];
  for (const one of reached) {
    const source = `achieve:${gameId}:${one.id}:${userId}`;
    const before = await db.prepare("SELECT id FROM point_ledger WHERE source_key = ? AND kind = 'earn_achievement'").bind(source).first();
    if (before) continue;
    const id = draw();
    await db
      .prepare(
        `INSERT INTO point_ledger (id, user_id, bucket, game_id, kind, source_key, delta, status, created_at)
         VALUES (?, ?, 'player', ?, 'earn_achievement', ?, ?, 'confirmed', ?) ON CONFLICT DO NOTHING`,
      )
      .bind(id, userId, gameId, source, one.points, at)
      .run();
    // Two sent in the same moment: the row that is there says which of them earned it.
    const mine = await db.prepare("SELECT id FROM point_ledger WHERE source_key = ? AND kind = 'earn_achievement'").bind(source).first<{ id: string }>();
    if (mine?.id === id) earned.push(one);
  }
  // The balance is the ledger added up, never counted on the side: written again from it, it cannot drift.
  await db
    .prepare(
      `UPDATE users SET player_points = (SELECT COALESCE(SUM(delta), 0) FROM point_ledger WHERE user_id = ? AND bucket = 'player' AND status <> 'void')
       WHERE id = ?`,
    )
    .bind(userId, userId)
    .run();
  const total = (await db.prepare("SELECT player_points FROM users WHERE id = ?").bind(userId).first<{ player_points: number }>())?.player_points ?? 0;
  return { earned: earned.reduce((sum, one) => sum + one.points, 0), total, for: earned.map((one) => one.id) };
}
