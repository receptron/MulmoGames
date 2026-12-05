// Playtesting without a player: searches over the inputs a game's controls allow. Knows nothing
// about any particular game — it only starts levels, dispatches inputs and compares states.
import { buttonsOf, countedVars, dispatch, padsOf, panelsOf } from "./engine.ts";
import type { Game } from "./schema.ts";
import { posOf, type Cell, type GameEvent, type GameState } from "./types.ts";

const DIRECTIONS = ["up", "down", "left", "right"] as const;

function cellsOf(state: GameState, type?: string): Cell[] {
  const seen = new Map<number, Cell>();
  for (const e of state.entities) {
    const pos = posOf(e);
    if (pos && (!type || e.type === type)) seen.set(pos.x * 1000 + pos.y, pos);
  }
  return [...seen.values()];
}

/**
 * Every input the game's controls let a player make in this state — of the kinds that can be
 * listed. A path dragged over cells, a drop and the place of the pointer (`drag.path`, `drop`, `aim`) have
 * too many values to try; a game played by those needs a bot of its own.
 */
export function inputsFor(game: Game, state: GameState): GameEvent[] {
  const message = state.messages[0];
  if (message) return message.choices ? message.choices.map((_choice, index) => ({ type: "input.choose", index })) : [{ type: "input.confirm" }];
  const out: GameEvent[] = [];
  const { dpad, pointer, drag } = game.controls;
  if (game.clock) {
    let ticks: GameEvent[] = (dpad ? [null, ...DIRECTIONS] : [null]).map((dir) => ({ type: "tick", dir }));
    // Every pad that is there now holds a direction or none, whatever the others hold: all of them together.
    for (const pad of padsOf(game, state))
      ticks = ticks.flatMap((tick) => [null, ...DIRECTIONS].map((dir) => ({ ...tick, dirs: { ...(tick.dirs as object), [pad]: dir } })));
    out.push(...ticks);
  } else if (dpad) for (const dir of DIRECTIONS) out.push({ type: "input.move", dir });
  // Only the buttons and the panel items that are there now and can be pressed.
  for (const button of buttonsOf(game, state)) {
    if (button.disabled) continue;
    out.push({ type: "input.button", name: button.name });
    if (button.release) out.push({ type: "input.release", name: button.name });
  }
  for (const panel of panelsOf(game, state))
    panel.items.forEach((item, index) => {
      if (!item.disabled) out.push({ type: "input.pick", panel: panel.name, index });
    });
  for (const key of typedKeys(game.controls.typing)) out.push({ type: "input.key", key });
  if (pointer) for (const cell of cellsOf(state, pointer === true ? undefined : pointer.on)) out.push({ type: "input.select", cell });
  if (typeof pointer === "object" && pointer.hold) for (const cell of cellsOf(state, pointer.on)) out.push({ type: "input.hold", cell });
  if (drag) for (const cell of cellsOf(state, drag.on)) for (const dir of drag.dirs ?? DIRECTIONS) out.push({ type: "input.drag", cell, dir });
  return out;
}

/** The keys `controls.typing` lets through, as the `key` of input.key. */
export function typedKeys(typing: Game["controls"]["typing"]): string[] {
  if (!typing) return [];
  const letters = typing === "digits" ? "" : "abcdefghijklmnopqrstuvwxyz";
  const digits = typing === "letters" ? "" : "0123456789";
  return [...letters, ...digits, "enter", "backspace"];
}

const counted = new WeakMap<Game, string[]>();

/**
 * What a search may treat as the same. Leaving out a variable or a component that does matter (a
 * countdown, a phase) makes the search coarser, not wrong: every solution it returns is still a
 * real sequence of inputs that wins. It only stops `exhausted` from proving a level unsolvable.
 */
export type Blur = { vars?: string[]; components?: string[] };

/** A string equal for two states exactly when play from them is the same (or, with `blur`, about the same). */
export function stateKey(game: Game, state: GameState, blur: Blur = {}): string {
  let ignore = counted.get(game);
  if (!ignore) counted.set(game, (ignore = countedVars(game)));
  const vars = Object.entries(state.vars).filter(([name]) => !ignore.includes(name) && !blur.vars?.includes(name));
  const drop = blur.components;
  const comps = (c: Record<string, unknown>) => (drop ? Object.fromEntries(Object.entries(c).filter(([name]) => !drop.includes(name))) : c);
  const entities = state.entities.map((e) => `${e.type}${JSON.stringify(comps(e.c))}`).sort();
  const elsewhere = Object.keys(state.stash).length > 0 ? [state.map, state.stash] : [];
  return JSON.stringify([vars, state.rng, entities, state.messages, ...elsewhere, ...(state.timers ? [state.timers] : [])]);
}

/** `exhausted`: every reachable state was tried, so (without `blur`) an unsolved level has no solution. */
export type Solution = { solved: boolean; inputs: GameEvent[]; explored: number; exhausted: boolean };

/**
 * Searches for an input sequence that wins. By default breadth-first, so the solution is the
 * shortest. With `prefer` (a state variable that grows as the player gets closer: items gathered,
 * a score), states where it is higher are explored first — far fewer states for a game with many
 * side-tracks, at the price of a solution that is no longer the shortest.
 */
export function solve(
  game: Game,
  start: GameState,
  options: { maxStates?: number; blur?: Blur; prefer?: string; inputs?: (input: GameEvent) => boolean } = {},
): Solution {
  const { blur, prefer } = options;
  const maxStates = options.maxStates ?? 200000;
  const nodes: { state: GameState; parent: number; input: GameEvent | null }[] = [{ state: start, parent: -1, input: null }];
  const seen = new Set([stateKey(game, start, blur)]);
  const path = (index: number) => {
    const inputs: GameEvent[] = [];
    for (let i = index; nodes[i]!.input; i = nodes[i]!.parent) inputs.unshift(nodes[i]!.input!);
    return inputs;
  };
  if (start.outcome?.result === "win") return { solved: true, inputs: [], explored: 1, exhausted: false };
  // One first-in-first-out queue per value of the preferred variable; the highest value goes first.
  const rank = (state: GameState) => (prefer ? Number(state.vars[prefer] ?? 0) : 0);
  const queues = new Map<number, { items: number[]; head: number }>([[rank(start), { items: [0], head: 0 }]]);
  const next = (): number | undefined => {
    let best: number | undefined;
    for (const [value, queue] of queues) if (queue.head < queue.items.length && (best === undefined || value > best)) best = value;
    if (best === undefined) return undefined;
    const queue = queues.get(best)!;
    return queue.items[queue.head++];
  };
  for (let head = next(); head !== undefined; head = next()) {
    const { state } = nodes[head]!;
    for (const input of inputsFor(game, state)) {
      // `inputs` narrows the search to some of the controls: a game often offers two ways to make the same move.
      if (options.inputs && !options.inputs(input)) continue;
      const result = dispatch(game, state, input);
      if (!result.changed) continue;
      const key = stateKey(game, result.state, blur);
      if (seen.has(key)) continue;
      seen.add(key);
      nodes.push({ state: result.state, parent: head, input });
      if (result.state.outcome?.result === "win") return { solved: true, inputs: path(nodes.length - 1), explored: nodes.length, exhausted: false };
      if (nodes.length >= maxStates) return { solved: false, inputs: [], explored: nodes.length, exhausted: false };
      if (result.state.outcome) continue;
      const value = rank(result.state);
      const queue = queues.get(value);
      if (queue) queue.items.push(nodes.length - 1);
      else queues.set(value, { items: [nodes.length - 1], head: 0 });
    }
  }
  return { solved: false, inputs: [], explored: nodes.length, exhausted: !blur };
}

export type Playout = { won: boolean; inputs: GameEvent[]; best: number; state: GameState };

/**
 * Beam search that tries to win while maximising a state variable (a score). For games too large
 * to search exhaustively; it shows a result is reachable, not that it is the best possible.
 */
export function playBest(game: Game, start: GameState, variable: string, options: { beam?: number; maxSteps?: number } = {}): Playout {
  const beam = options.beam ?? 12;
  const value = (s: GameState) => Number(s.vars[variable] ?? 0);
  type Line = { state: GameState; inputs: GameEvent[] };
  let frontier: Line[] = [{ state: start, inputs: [] }];
  let best: Line = frontier[0]!;
  let bestWin: Line | null = null;
  for (let step = 0; step < (options.maxSteps ?? 500) && frontier.length > 0; step++) {
    const next = new Map<string, Line>();
    for (const line of frontier) {
      for (const input of inputsFor(game, line.state)) {
        const result = dispatch(game, line.state, input);
        if (!result.changed) continue;
        const child = { state: result.state, inputs: [...line.inputs, input] };
        if (value(child.state) > value(best.state)) best = child;
        if (child.state.outcome) {
          if (child.state.outcome.result === "win" && (!bestWin || value(child.state) > value(bestWin.state))) bestWin = child;
          continue;
        }
        next.set(stateKey(game, child.state), child);
      }
    }
    frontier = [...next.values()].sort((a, b) => value(b.state) - value(a.state)).slice(0, beam);
  }
  const chosen = bestWin ?? best;
  return { won: bestWin !== null, inputs: chosen.inputs, best: value(chosen.state), state: chosen.state };
}
