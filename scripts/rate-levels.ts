// How good a puzzle's levels are for a board of fewest moves: for each level, the fewest inputs that win it, how
// many different ways of that length there are (few is better: the shortest way is something to find), how many of
// the first moves there are begin one (where moves can be made in any order the ways multiply, and this says more),
// and how many positions were looked at on the way (how much room there is to go wrong).
//
//   node scripts/rate-levels.ts lantern-keeper            every level of games/lantern-keeper
//   node scripts/rate-levels.ts mosaic-drop --dir <dir>   levels in another folder (candidates not yet in the game)
//   node scripts/rate-levels.ts lantern-keeper --max 400000
//
// It searches with the engine itself, as the tests do, so what it says of a level is what a player will find.
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { dispatch, loadGame, loadLevel, startLevel, type Game, type GameState } from "../src/index.ts";
import { inputsFor, stateKey } from "../src/solve.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path: string): unknown => JSON.parse(readFileSync(path, "utf8"));

/** `firsts` of `opens`: how many of the first moves there are begin a shortest solution. */
export type Rating = { solved: boolean; moves: number; ways: number; firsts: number; opens: number; looked: number };

/**
 * Breadth-first, a whole depth at a time, counting the ways to each position: the first depth with a win is the
 * fewest moves, and the ways to its winning positions are the shortest solutions.
 */
export function rate(game: Game, start: GameState, most = 300_000): Rating {
  const seen = new Set([stateKey(game, start)]);
  // `firsts`: which first moves (by their number) lead here in the fewest moves.
  type Reached = { state: GameState; ways: number; firsts: Set<number> };
  let layer = new Map<string, Reached>([[stateKey(game, start), { state: start, ways: 1, firsts: new Set() }]]);
  let opens = 0;
  for (let moves = 1; layer.size > 0; moves++) {
    const next = new Map<string, Reached>();
    let won = 0;
    const winning = new Set<number>();
    for (const { state, ways, firsts } of layer.values()) {
      for (const [at, input] of inputsFor(game, state).entries()) {
        const result = dispatch(game, state, input);
        if (!result.changed) continue;
        if (moves === 1) opens++;
        const began = moves === 1 ? new Set([at]) : firsts;
        if (result.state.outcome) {
          if (result.state.outcome.result === "win") {
            won += ways;
            for (const first of began) winning.add(first);
          }
          continue;
        }
        const key = stateKey(game, result.state);
        const there = next.get(key);
        if (there) {
          there.ways += ways;
          for (const first of began) there.firsts.add(first);
        } else if (!seen.has(key)) next.set(key, { state: result.state, ways, firsts: new Set(began) });
      }
    }
    if (won > 0) return { solved: true, moves, ways: won, firsts: winning.size, opens, looked: seen.size };
    for (const key of next.keys()) seen.add(key);
    if (seen.size > most) return { solved: false, moves, ways: 0, firsts: 0, opens, looked: seen.size };
    layer = next;
  }
  return { solved: false, moves: 0, ways: 0, firsts: 0, opens, looked: seen.size };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [id, ...rest] = process.argv.slice(2);
  if (!id) throw new Error("which game? node scripts/rate-levels.ts <id> [--dir <levels>] [--max <positions>]");
  const flag = (name: string) => (rest.includes(name) ? rest[rest.indexOf(name) + 1] : undefined);
  const dir = flag("--dir") ?? join(ROOT, "games", id, "levels");
  const most = Number(flag("--max") ?? 300_000);
  const game = loadGame(read(join(ROOT, "games", id, "game.json")));
  console.log("level".padEnd(34), "moves".padStart(6), "ways".padStart(10), "firsts".padStart(7), "looked".padStart(9));
  for (const name of readdirSync(dir)
    .filter((file) => file.endsWith(".json"))
    .sort()) {
    const level = loadLevel(game, read(join(dir, name)));
    const rated = rate(game, startLevel(game, level), most);
    const moves = rated.solved ? String(rated.moves) : `>${rated.moves}`;
    console.log(
      `${name} ${level.title}`.slice(0, 34).padEnd(34),
      moves.padStart(6),
      String(rated.ways || "?").padStart(10),
      `${rated.firsts}/${rated.opens}`.padStart(7),
      String(rated.looked).padStart(9),
    );
  }
}
