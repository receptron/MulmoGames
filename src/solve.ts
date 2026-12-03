// Playtesting without a player: searches over the inputs a game's controls allow. Knows nothing
// about any particular game — it only starts levels, dispatches inputs and compares states.
import { countedVars, dispatch } from "./engine.ts";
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

/** Every input the game's controls let a player make in this state. */
export function inputsFor(game: Game, state: GameState): GameEvent[] {
  const out: GameEvent[] = [];
  const { dpad, pointer, drag } = game.controls;
  if (dpad) for (const dir of DIRECTIONS) out.push({ type: "input.move", dir });
  if (pointer) for (const cell of cellsOf(state, pointer === true ? undefined : pointer.on)) out.push({ type: "input.select", cell });
  if (drag) for (const cell of cellsOf(state, drag.on)) for (const dir of drag.dirs ?? DIRECTIONS) out.push({ type: "input.drag", cell, dir });
  return out;
}

const counted = new WeakMap<Game, string[]>();

/** A string equal for two states exactly when play from them is the same. */
export function stateKey(game: Game, state: GameState): string {
  let ignore = counted.get(game);
  if (!ignore) counted.set(game, (ignore = countedVars(game)));
  const vars = Object.entries(state.vars).filter(([name]) => !ignore.includes(name));
  const entities = state.entities.map((e) => `${e.type}${JSON.stringify(e.c)}`).sort();
  return JSON.stringify([vars, state.rng, entities]);
}

export type Solution = { solved: boolean; inputs: GameEvent[]; explored: number; exhausted: boolean };

/** Breadth-first search for the shortest input sequence that wins. `exhausted` means every reachable state was tried. */
export function solve(game: Game, start: GameState, options: { maxStates?: number } = {}): Solution {
  const maxStates = options.maxStates ?? 200000;
  const nodes: { state: GameState; parent: number; input: GameEvent | null }[] = [{ state: start, parent: -1, input: null }];
  const seen = new Set([stateKey(game, start)]);
  const path = (index: number) => {
    const inputs: GameEvent[] = [];
    for (let i = index; nodes[i]!.input; i = nodes[i]!.parent) inputs.unshift(nodes[i]!.input!);
    return inputs;
  };
  if (start.outcome?.result === "win") return { solved: true, inputs: [], explored: 1, exhausted: false };
  for (let head = 0; head < nodes.length; head++) {
    const { state } = nodes[head]!;
    for (const input of inputsFor(game, state)) {
      const result = dispatch(game, state, input);
      if (!result.changed) continue;
      const key = stateKey(game, result.state);
      if (seen.has(key)) continue;
      seen.add(key);
      nodes.push({ state: result.state, parent: head, input });
      if (result.state.outcome?.result === "win") return { solved: true, inputs: path(nodes.length - 1), explored: nodes.length, exhausted: false };
      if (nodes.length >= maxStates) return { solved: false, inputs: [], explored: nodes.length, exhausted: false };
    }
  }
  return { solved: false, inputs: [], explored: nodes.length, exhausted: true };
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
