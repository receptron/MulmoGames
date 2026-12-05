// A bot for a race on a grid between two sides, one of which the script plays: both go for the same prize, a cell
// at a time, and the first onto it scores. The bot steers one named pad (`event.dirs.<pad>`) and learns everything
// through `dispatch`: it tries each thing it could do now, and keeps what leaves it most ahead and nearest the prize.
import { dispatch, hudValues, inputsFor, posOf, type Game, type GameEvent, type GameState } from "../src/index.ts";

type Names = {
  /** The pad the bot holds, and the button that is its burst of speed. */
  pad: string;
  burst: string;
  /** The archetype of the racers, the component that tells them apart, and the bot's value of it. */
  racer: string;
  side: string;
  mine: unknown;
  prize: string;
  /** The labels of the two read-outs that keep score. */
  score: string;
  theirs: string;
};

export function racePrizes(game: Game, start: GameState, names: Names, maxTicks = 4000): GameEvent[] {
  const steps = [
    [0, -1],
    [-1, 0],
    [1, 0],
    [0, 1],
  ];
  const read = (state: GameState, label: string) => parseInt(hudValues(game, state).find((item) => item.label === label)?.value ?? "0", 10);
  /** How many steps the bot is from the prize, round everything solid; 0 with no prize to go for. */
  const far = (state: GameState): number => {
    const me = state.entities.find((e) => e.type === names.racer && e.c[names.side] === names.mine);
    const prize = state.entities.find((e) => e.type === names.prize);
    if (!me || !prize) return 0;
    const goal = posOf(prize)!;
    const from = posOf(me)!;
    const key = (x: number, y: number) => y * state.width + x;
    const blocked = new Set(state.entities.filter((e) => e.c.solid === true && e !== me).map((e) => key(posOf(e)!.x, posOf(e)!.y)));
    const seen = new Map<number, number>([[key(from.x, from.y), 0]]);
    const queue = [from];
    for (let i = 0; i < queue.length; i++) {
      const at = queue[i]!;
      const gone = seen.get(key(at.x, at.y))!;
      if (at.x === goal.x && at.y === goal.y) return gone;
      for (const [dx, dy] of steps) {
        const next = { x: at.x + dx!, y: at.y + dy! };
        if (next.x < 0 || next.y < 0 || next.x >= state.width || next.y >= state.height) continue;
        if (blocked.has(key(next.x, next.y)) || seen.has(key(next.x, next.y))) continue;
        seen.set(key(next.x, next.y), gone + 1);
        queue.push(next);
      }
    }
    return state.width * state.height;
  };
  const worth = (state: GameState) =>
    state.outcome?.result === "win" ? 1e9 : state.outcome ? -1e9 : 1000 * (read(state, names.score) - read(state, names.theirs)) - far(state);
  let state = start;
  const played: GameEvent[] = [];
  for (let t = 0; t < maxTicks && !state.outcome; t++) {
    // The ticks the controls allow in which only the bot's own pad is held, each with and without the burst before it.
    const ticks = inputsFor(game, state).filter(
      (input) =>
        input.type === "tick" && Object.entries((input.dirs ?? {}) as Record<string, unknown>).every(([pad, dir]) => pad === names.pad || dir === null),
    );
    let best: { inputs: GameEvent[]; state: GameState; worth: number } | undefined;
    for (const burst of [false, true]) {
      const press = burst ? dispatch(game, state, { type: "input.button", name: names.burst }) : null;
      if (press && !press.changed) continue;
      for (const tick of ticks) {
        const after = press?.state.outcome ? press.state : dispatch(game, press?.state ?? state, tick).state;
        const inputs = press
          ? press.state.outcome
            ? [{ type: "input.button", name: names.burst }]
            : [{ type: "input.button", name: names.burst }, tick]
          : [tick];
        // A burst is kept for when it is worth more than a step: it must gain two cells on walking.
        const value = worth(after) - (burst ? 1.5 : 0);
        if (!best || value > best.worth) best = { inputs, state: after, worth: value };
      }
    }
    if (!best) break;
    played.push(...best.inputs);
    state = best.state;
  }
  return played;
}
