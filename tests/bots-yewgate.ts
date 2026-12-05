// A bot for a maze walked from inside. Where the walker has been is state too (the map is drawn from it), so no
// two walks ever reach the same state and a plain search would never close: this one leaves the memory of the
// walk out of what it compares, and uses only the keys that turn and step — never the button that shows the map.
import { solve, type Game, type GameEvent, type GameState } from "../src/index.ts";

/**
 * Wins a turn-based maze by search. `components` and `vars` name what only records where the walker has been or
 * looked; `toward` is a variable that counts what has been gathered: states with more of it are tried first, which
 * finds a way out sooner than the shortest one would be found.
 */
export function walkMaze(game: Game, start: GameState, memory: { components: string[]; vars: string[]; toward?: string }): GameEvent[] {
  const { toward, ...blur } = memory;
  return solve(game, start, { blur, inputs: (input) => input.type === "input.move", ...(toward ? { prefer: toward } : {}) }).inputs;
}
