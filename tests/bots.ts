// Scripted players for games that cannot be searched move by move. They know how a genre is
// played, not how the engine works: everything they learn comes from `dispatch`.
import { dispatch, posOf, type Game, type GameEvent, type GameState } from "../src/index.ts";

/** A tick of the clock, with the direction and the buttons being held, as the browser shell sends it. */
const tick = (dir: string | null, held: string[] = []): GameEvent => ({ type: "tick", dir, buttons: Object.fromEntries(held.map((name) => [name, true])) });
const button = (name: string): GameEvent => ({ type: "input.button", name });

function run(game: Game, state: GameState, inputs: GameEvent[]): GameState {
  for (const input of inputs) state = dispatch(game, state, input).state;
  return state;
}

/** How good a pile is: low, flat and without covered gaps. */
function pile(state: GameState, settled: string): number {
  const tops = Array.from({ length: state.width }, () => state.height);
  const filled = new Set<number>();
  for (const e of state.entities) {
    const pos = posOf(e);
    if (e.type !== settled || !pos) continue;
    filled.add(pos.x * 1000 + pos.y);
    tops[pos.x] = Math.min(tops[pos.x]!, pos.y);
  }
  let holes = 0;
  let bumps = 0;
  tops.forEach((top, x) => {
    for (let y = top + 1; y < state.height; y++) if (!filled.has(x * 1000 + y)) holes++;
    if (x > 0) bumps += Math.abs(top - tops[x - 1]!);
  });
  const height = tops.reduce((sum, top) => sum + (state.height - top), 0);
  return -0.51 * height - 0.76 * holes * 4 - 0.18 * bumps;
}

/**
 * Plays a falling-block game: for each piece, tries every turn and every column, drops it, and
 * keeps the placement that leaves the best pile. `cleared` is the variable counting finished lines.
 */
export function stackBlocks(
  game: Game,
  start: GameState,
  names: { settled: string; cleared: string; turn: string; drop: string },
  maxPieces = 400,
): GameEvent[] {
  let state = start;
  const played: GameEvent[] = [];
  for (let piece = 0; piece < maxPieces && !state.outcome; piece++) {
    let best: { inputs: GameEvent[]; state: GameState; value: number } | null = null;
    for (let turns = 0; turns < 4; turns++) {
      for (let slide = -state.width; slide <= state.width; slide++) {
        const dir = slide < 0 ? "left" : "right";
        const inputs = [
          ...Array.from({ length: turns }, () => button(names.turn)),
          ...Array.from({ length: Math.abs(slide) }, () => [tick(dir), tick(null)]).flat(),
          button(names.drop),
        ];
        const after = run(game, state, inputs);
        const won = after.outcome?.result === "win";
        if (after.outcome && !won) continue;
        const value = (won ? 1e6 : 0) + 8 * (Number(after.vars[names.cleared]) - Number(state.vars[names.cleared])) + pile(after, names.settled);
        if (!best || value > best.value) best = { inputs, state: after, value };
      }
    }
    if (!best) break;
    played.push(...best.inputs);
    state = best.state;
  }
  return played;
}

/**
 * Plays a run-and-jump game toward the right-hand end. It thinks in short bursts — run, run and
 * jump high, run and hop, wait, jump on the spot, step back — keeps the lines of play that got furthest, and drops
 * the ones that end badly. `hero` is the archetype it steers, `jump` the button it may press.
 */
export function runAndJump(
  game: Game,
  start: GameState,
  names: { hero: string; jump: string },
  options: { keep?: number; burst?: number; maxBursts?: number } = {},
): GameEvent[] {
  const { keep = 14, burst = 5, maxBursts = 400 } = options;
  const where = (state: GameState) => posOf(state.entities.find((e) => e.type === names.hero)!) ?? { x: 0, y: 0 };
  const ticks = (dir: string | null, held: string[] = []) => Array.from({ length: burst }, () => tick(dir, held));
  // A jump is a press and then the button held (the full height) or let go at once (a short hop).
  const bursts: GameEvent[][] = [
    ticks("right"),
    [button(names.jump), ...ticks("right", [names.jump])],
    [button(names.jump), ...ticks("right")],
    ticks("right", [names.jump]),
    ticks(null),
    [button(names.jump), ...ticks(null, [names.jump])],
    ticks("left"),
  ];
  type Line = { state: GameState; inputs: GameEvent[] };
  let lines: Line[] = [{ state: start, inputs: [] }];
  let furthest = lines[0]!;
  const spare: Line[][] = [];
  for (let step = 0; step < maxBursts && lines.length > 0; step++) {
    const next = new Map<string, Line>();
    for (const line of lines) {
      for (const inputs of bursts) {
        const state = run(game, line.state, inputs);
        const child = { state, inputs: [...line.inputs, ...inputs] };
        if (state.outcome?.result === "win") return child.inputs;
        if (state.outcome) continue;
        const at = where(state);
        // Two lines standing in about the same place are one line: keep the first.
        const spot = `${Math.round(at.x * 2)},${Math.round(at.y * 2)}`;
        if (!next.has(spot)) next.set(spot, child);
      }
    }
    const ranked = [...next.values()].sort((a, b) => where(b.state).x - where(a.state).x);
    lines = ranked.slice(0, keep);
    // The lines left behind are kept for a while: when every leader runs into a dead end
    // (a pit too wide to jump from the ground), play resumes from the best of those.
    if (ranked.length > keep) spare.push(ranked.slice(keep, keep * 4));
    if (spare.length > 60) spare.shift();
    while (lines.length === 0 && spare.length > 0) lines = spare.pop()!.slice(0, keep);
    if (lines[0] && where(lines[0].state).x > where(furthest.state).x) furthest = lines[0];
  }
  // Not won: the furthest it got, so a failing test can say where the level stopped it.
  return furthest.inputs;
}
