// A scripted player for a rhythm game. It knows how the genre is played — marks travel down lanes and are to be
// pressed at their moment — and learns the rest through `dispatch`: which marks are on their way is in the state.
import { dispatch, type Game, type GameEvent, type GameState } from "../src/index.ts";

const tick: GameEvent = { type: "tick", dir: null };

/**
 * Plays a song to its end: every tick, presses the key of each mark whose moment (`names.due`, a tick counted in the
 * variable `names.clock`) has come. `offset` presses that many ticks late (or, negative, early); `only` leaves marks
 * out. `keys` are the keys of the lanes, left to right; `lane` is the mark's component that says which.
 */
export function playMarks(
  game: Game,
  start: GameState,
  names: { mark: string; lane: string; due: string; clock: string; keys: string[] },
  options: { offset?: number; only?: (mark: number) => boolean; maxTicks?: number } = {},
): GameEvent[] {
  const { offset = 0, only = () => true, maxTicks = 6000 } = options;
  // The first press starts the clock, as in the browser; the song itself has not begun.
  const out: GameEvent[] = [{ type: "input.key", key: names.keys[0]! }];
  let state = dispatch(game, start, out[0]!).state;
  const seen = new Map<number, number>();
  for (let n = 0; n < maxTicks && !state.outcome; n++) {
    out.push(tick);
    state = dispatch(game, state, tick).state;
    const now = Number(state.vars[names.clock]);
    for (const mark of state.entities.filter((e) => e.type === names.mark)) {
      if (!seen.has(mark.id)) seen.set(mark.id, seen.size);
      if (Number(mark.c[names.due]) + offset !== now || !only(seen.get(mark.id)!)) continue;
      const press: GameEvent = { type: "input.key", key: names.keys[Number(mark.c[names.lane])]! };
      out.push(press);
      state = dispatch(game, state, press).state;
    }
  }
  return out;
}
