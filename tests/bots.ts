// Scripted players for games that cannot be searched move by move. They know how a genre is
// played, not how the engine works: everything they learn comes from `dispatch`.
import { dispatch, inputsFor, posOf, stateKey, type Cell, type Entity, type Game, type GameEvent, type GameState } from "../src/index.ts";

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

/**
 * Plays a ball-and-paddle game: keeps the paddle under the ball, and lands the ball on a
 * different part of the paddle from time to time so that it does not settle into a loop.
 * `ball` and `paddle` name archetypes (the paddle may be several entities side by side);
 * `serve` is the button that sends the ball off, pressed while the variable `served` is 0.
 */
export function keepUp(game: Game, start: GameState, names: { ball: string; paddle: string; serve: string; served: string }, maxTicks = 60000): GameEvent[] {
  let state = start;
  const played: GameEvent[] = [];
  const send = (input: GameEvent) => {
    played.push(input);
    state = dispatch(game, state, input).state;
  };
  let seed = 7;
  let lean = 0;
  for (let i = 0; i < maxTicks && !state.outcome; i++) {
    if (state.vars[names.served] === 0) send(button(names.serve));
    // A new place to catch the ball every second or so; a counter, not the engine's generator.
    if (i % 32 === 0) {
      seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
      lean = ((seed >>> 8) % 1000) / 1000 - 0.5;
    }
    const ball = posOf(state.entities.find((e) => e.type === names.ball)!)!;
    const parts = state.entities.filter((e) => e.type === names.paddle).map((e) => posOf(e)!.x);
    const middle = (Math.min(...parts) + Math.max(...parts)) / 2;
    const aim = ball.x + lean * (Math.max(...parts) - Math.min(...parts));
    send(tick(aim < middle - 0.2 ? "left" : aim > middle + 0.2 ? "right" : null));
  }
  return played;
}

/**
 * Plays a take-away-pairs game: clicks two matching open tiles, and when a choice leads to a
 * table with no pair left, goes back and tries another. `open` and `kind` are the components
 * that say whether a tile can be taken and what it shows.
 */
export function takePairs(game: Game, start: GameState, names: { tile: string; open: string; kind: string }, maxTries = 4000): GameEvent[] {
  const click = (e: { c: Record<string, unknown> }): GameEvent => ({ type: "input.select", cell: posOf(e as never)! });
  const dead = new Set<string>();
  let tries = 0;
  const from = (state: GameState): GameEvent[] | null => {
    if (state.outcome?.result === "win") return [];
    const left = state.entities.filter((e) => e.type === names.tile);
    const table = left
      .map((e) => e.id)
      .sort((a, b) => a - b)
      .join(",");
    if (state.outcome || dead.has(table) || tries++ > maxTries) return null;
    const open = left.filter((e) => e.c[names.open] === true);
    for (let i = 0; i < open.length; i++) {
      for (let j = i + 1; j < open.length; j++) {
        if (open[i]!.c[names.kind] !== open[j]!.c[names.kind]) continue;
        const inputs = [click(open[i]!), click(open[j]!)];
        const rest = from(run(game, state, inputs));
        if (rest) return [...inputs, ...rest];
      }
    }
    dead.add(table);
    return null;
  };
  return from(start) ?? [];
}

const select = (cell: { x: number; y: number }): GameEvent => ({ type: "input.select", cell: { x: cell.x, y: cell.y } });

/**
 * Fills a number-placement board: reads the numbers given, works the rest out by trial and
 * retreat, then clicks each empty square and types its number. `box` is the size of a bed.
 */
export function fillNumbers(game: Game, start: GameState, names: { cell: string; value: string; box: { w: number; h: number } }): GameEvent[] {
  const cells = start.entities.filter((e) => e.type === names.cell);
  const size = Math.max(...cells.map((e) => posOf(e)!.x)) + 1;
  const grid: number[][] = Array.from({ length: size }, () => Array<number>(size).fill(0));
  for (const e of cells) grid[posOf(e)!.y]![posOf(e)!.x] = e.c[names.value] as number;
  const empty = cells.filter((e) => e.c[names.value] === 0).map((e) => posOf(e)!);
  const fits = (x: number, y: number, v: number) => {
    for (let i = 0; i < size; i++) if (grid[y]![i] === v || grid[i]![x] === v) return false;
    const [bx, by] = [Math.floor(x / names.box.w) * names.box.w, Math.floor(y / names.box.h) * names.box.h];
    for (let dy = 0; dy < names.box.h; dy++) for (let dx = 0; dx < names.box.w; dx++) if (grid[by + dy]![bx + dx] === v) return false;
    return true;
  };
  const solve = (i: number): boolean => {
    if (i === empty.length) return true;
    const { x, y } = empty[i]!;
    for (let v = 1; v <= size; v++) {
      if (!fits(x, y, v)) continue;
      grid[y]![x] = v;
      if (solve(i + 1)) return true;
      grid[y]![x] = 0;
    }
    return false;
  };
  if (!solve(0)) return [];
  return empty.flatMap((cell) => [select(cell), { type: "input.key", key: String(grid[cell.y]![cell.x]) }]);
}

/**
 * Guesses a hidden word: types the first word of `words` that agrees with every mark seen so far,
 * and reads the marks of the row it just filled. It never looks at the answer.
 */
export function guessWords(game: Game, start: GameState, names: { slot: string; letter: string; mark: string; words: string[] }, maxGuesses = 12): GameEvent[] {
  let state = start;
  const played: GameEvent[] = [];
  const send = (input: GameEvent) => {
    played.push(input);
    state = dispatch(game, state, input).state;
  };
  const rows = () => {
    const slots = state.entities.filter((e) => e.type === names.slot);
    const ys = [...new Set(slots.map((e) => posOf(e)!.y))].sort((a, b) => a - b);
    return ys.map((y) => slots.filter((e) => posOf(e)!.y === y).sort((a, b) => posOf(a)!.x - posOf(b)!.x));
  };
  const length = rows()[0]!.length;
  /** The marks a guess would get against a word, by the usual rule for repeated letters. */
  const marks = (guess: string, word: string): string[] => {
    const out: string[] = [...guess].map((c, i) => (c === word[i] ? "exact" : "none"));
    const spare = [...word].filter((c, i) => guess[i] !== c);
    [...guess].forEach((c, i) => {
      if (out[i] === "exact" || !spare.includes(c)) return;
      out[i] = "near";
      spare.splice(spare.indexOf(c), 1);
    });
    return out;
  };
  let candidates = names.words.filter((w) => w.length === length);
  for (let n = 0; n < maxGuesses && !state.outcome && candidates.length > 0; n++) {
    if (state.messages.length > 0) {
      send({ type: "input.confirm" });
      continue;
    }
    const guess = candidates[0]!;
    for (const key of guess) send({ type: "input.key", key });
    send({ type: "input.key", key: "enter" });
    const judged = rows()
      .filter((row) => row.every((e) => e.c[names.mark] !== ""))
      .at(-1);
    if (!judged) break;
    const seen = judged.map((e) => e.c[names.mark] as string);
    candidates = candidates.filter((w) => w !== guess && marks(guess, w).join() === seen.join());
  }
  while (state.messages.length > 0) send({ type: "input.confirm" });
  return played;
}

/**
 * Clears a field of hidden things by counting: flags what must be one, digs what cannot be, and
 * when nothing is certain digs the square least likely to hide one. It reads only what a player
 * sees — which squares are dug, their numbers, the flags.
 */
export function sweep(
  game: Game,
  start: GameState,
  names: { plot: string; shown: string; count: string; flag: string; total: string },
  maxSteps = 2000,
): GameEvent[] {
  let state = start;
  const played: GameEvent[] = [];
  const send = (input: GameEvent) => {
    played.push(input);
    state = dispatch(game, state, input).state;
  };
  const first = state.entities.filter((e) => e.type === names.plot);
  const middle = { x: first.reduce((s, e) => s + posOf(e)!.x, 0) / first.length, y: first.reduce((s, e) => s + posOf(e)!.y, 0) / first.length };
  send(
    select(
      posOf(
        [...first].sort((a, b) => Math.hypot(posOf(a)!.x - middle.x, posOf(a)!.y - middle.y) - Math.hypot(posOf(b)!.x - middle.x, posOf(b)!.y - middle.y))[0]!,
      )!,
    ),
  );
  for (let step = 0; step < maxSteps && !state.outcome; step++) {
    const plots = state.entities.filter((e) => e.type === names.plot);
    const at = new Map(plots.map((e) => [`${posOf(e)!.x},${posOf(e)!.y}`, e]));
    const around = (e: (typeof plots)[number]) => {
      const out: typeof plots = [];
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const other = at.get(`${posOf(e)!.x + dx},${posOf(e)!.y + dy}`);
          if (other && other !== e) out.push(other);
        }
      return out;
    };
    let acted = false;
    const risk = new Map<number, number>();
    for (const e of plots) {
      if (e.c[names.shown] !== true) continue;
      const near = around(e);
      const hidden = near.filter((o) => o.c[names.shown] !== true);
      const flagged = hidden.filter((o) => o.c[names.flag] === true);
      const open = hidden.filter((o) => o.c[names.flag] !== true);
      const left = (e.c[names.count] as number) - flagged.length;
      if (open.length === 0) continue;
      if (left === open.length) {
        for (const o of open) send({ type: "input.hold", cell: posOf(o)! });
        acted = true;
        break;
      }
      if (left === 0) {
        for (const o of open) send(select(posOf(o)!));
        acted = true;
        break;
      }
      for (const o of open) risk.set(o.id, Math.max(risk.get(o.id) ?? 0, left / open.length));
    }
    if (acted) continue;
    const unknown = plots.filter((e) => e.c[names.shown] !== true && e.c[names.flag] !== true);
    if (unknown.length === 0) break;
    const leftOver = (state.vars[names.total] as number) - plots.filter((e) => e.c[names.flag] === true).length;
    const guess = [...unknown].sort((a, b) => (risk.get(a.id) ?? leftOver / unknown.length) - (risk.get(b.id) ?? leftOver / unknown.length) || a.id - b.id)[0]!;
    send(select(posOf(guess)!));
  }
  return played;
}

/**
 * Steers something that never stops (a growing vine) to its food: each tick it takes the first
 * step of the shortest free way there, or failing that the step that leaves it the most room.
 */
export function chase(game: Game, start: GameState, names: { head: string; food: string; dir: string }, maxTicks = 20000): GameEvent[] {
  let state = start;
  const played: GameEvent[] = [];
  const steps = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] } as const;
  const back = { up: "down", down: "up", left: "right", right: "left" } as const;
  type Dir = keyof typeof steps;
  for (let t = 0; t < maxTicks && !state.outcome; t++) {
    const head = posOf(state.entities.find((e) => e.type === names.head)!)!;
    const food = state.entities.find((e) => e.type === names.food);
    const walls = new Set(state.entities.filter((e) => e.c.solid === true).map((e) => `${posOf(e)!.x},${posOf(e)!.y}`));
    const free = (x: number, y: number) => x >= 0 && y >= 0 && x < state.width && y < state.height && !walls.has(`${x},${y}`);
    /** How many cells can be reached from a cell, and how far the food is from it. */
    const reach = (from: { x: number; y: number }) => {
      const seen = new Map([[`${from.x},${from.y}`, 0]]);
      const queue = [from];
      for (let i = 0; i < queue.length; i++) {
        const c = queue[i]!;
        for (const [dx, dy] of Object.values(steps)) {
          const n = { x: c.x + dx, y: c.y + dy };
          if (!free(n.x, n.y) || seen.has(`${n.x},${n.y}`)) continue;
          seen.set(`${n.x},${n.y}`, seen.get(`${c.x},${c.y}`)! + 1);
          queue.push(n);
        }
      }
      return { room: seen.size, toFood: food ? (seen.get(`${posOf(food)!.x},${posOf(food)!.y}`) ?? Infinity) : Infinity };
    };
    const going = state.vars[names.dir] as Dir;
    const options = (Object.keys(steps) as Dir[])
      .filter((d) => d !== back[going] && free(head.x + steps[d][0], head.y + steps[d][1]))
      .map((d) => ({ d, ...reach({ x: head.x + steps[d][0], y: head.y + steps[d][1] }) }));
    // Food first, but not into a pocket smaller than the vine will need.
    const roomy = options.filter((o) => o.room >= Math.min(...options.map((p) => p.room), 0) && o.room * 2 >= Math.max(...options.map((p) => p.room)));
    const best = [...(roomy.length > 0 ? roomy : options)].sort((a, b) => a.toFood - b.toFood || b.room - a.room)[0];
    const input: GameEvent = { type: "tick", dir: best?.d ?? null };
    played.push(input);
    state = dispatch(game, state, input).state;
  }
  return played;
}

/**
 * Turns pipes until water from the source reaches all of them with no open end: works out a turn
 * for every pipe by trial and retreat, then clicks each as often as it takes. `ends` gives, for
 * each kind of pipe, the sides it opens at turn 0 as letters of "urdl".
 */
export function turnPipes(
  game: Game,
  start: GameState,
  names: { pipe: string; kind: string; turns: string; source: string; ends: Record<string, string> },
): GameEvent[] {
  const pipes = start.entities.filter((e) => e.type === names.pipe);
  const at = new Map(pipes.map((e, i) => [`${posOf(e)!.x},${posOf(e)!.y}`, i]));
  const side = [
    [0, -1],
    [1, 0],
    [0, 1],
    [-1, 0],
  ] as const;
  const opens = (i: number, turns: number, k: number) => names.ends[pipes[i]!.c[names.kind] as string]!.includes("urdl"[(k - turns + 4) % 4]!);
  const next = (i: number, k: number) => at.get(`${posOf(pipes[i]!)!.x + side[k]![0]},${posOf(pipes[i]!)!.y + side[k]![1]}`);
  const chosen: number[] = Array<number>(pipes.length).fill(-1);
  const joined = (): boolean => {
    const seen = new Set([pipes.findIndex((e) => e.c[names.source] === true)]);
    const queue = [...seen];
    for (let q = 0; q < queue.length; q++)
      for (let k = 0; k < 4; k++) {
        const n = next(queue[q]!, k);
        if (n !== undefined && !seen.has(n) && opens(queue[q]!, chosen[queue[q]!]!, k)) {
          seen.add(n);
          queue.push(n);
        }
      }
    return seen.size === pipes.length;
  };
  const place = (i: number): boolean => {
    if (i === pipes.length) return joined();
    for (let turns = 0; turns < 4; turns++) {
      let fits = true;
      for (let k = 0; k < 4 && fits; k++) {
        const n = next(i, k);
        const mine = opens(i, turns, k);
        if (n === undefined) fits = !mine;
        else if (chosen[n]! >= 0) fits = mine === opens(n, chosen[n]!, (k + 2) % 4);
      }
      if (!fits) continue;
      chosen[i] = turns;
      if (place(i + 1)) return true;
      chosen[i] = -1;
    }
    return false;
  };
  if (!place(0)) return [];
  return pipes.flatMap((e, i) => Array.from({ length: (chosen[i]! - (e.c[names.turns] as number) + 4) % 4 }, () => select(posOf(e)!)));
}

/**
 * Plays a falling-pairs game where chains count: for each pair it tries every turn and column,
 * lets the board settle, and keeps the placement that made the longest chain so far, then the
 * most points, then the lowest pile. `busy` is the variable that is 1 while the board settles.
 */
export function dropPairs(
  game: Game,
  start: GameState,
  names: { settled: string; turn: string; drop: string; busy: string; chain: string; score: string },
  maxPieces = 300,
): GameEvent[] {
  let state = start;
  const played: GameEvent[] = [];
  const height = (s: GameState) => s.entities.filter((e) => e.type === names.settled).reduce((sum, e) => sum + (s.height - posOf(e)!.y), 0);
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
        let after = run(game, state, inputs);
        // Wait out the tumbling and picking: nothing can be steered meanwhile.
        for (let wait = 0; wait < 400 && !after.outcome && after.vars[names.busy] === 1; wait++) {
          inputs.push(tick(null));
          after = run(game, after, [tick(null)]);
        }
        const won = after.outcome?.result === "win";
        if (after.outcome && !won) continue;
        const value =
          (won ? 1e7 : 0) + 5000 * Number(after.vars[names.chain]) + 3 * (Number(after.vars[names.score]) - Number(state.vars[names.score])) - height(after);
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
 * Gathers everything in a maze while being hunted: before each step it tries every way to go, plays a few ticks ahead
 * of each (the simulation is exact, so the hunters' moves are known), and takes the one that keeps its lives and
 * brings the nearest thing to gather closest.
 */
export function evade(game: Game, start: GameState, names: { hero: string; food: string; lives: string }, maxTicks = 6000, ahead = 7): GameEvent[] {
  const steps = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] } as const;
  type Dir = keyof typeof steps;
  const walls = new Set(start.entities.filter((e) => e.c.solid === true).map((e) => `${posOf(e)!.x},${posOf(e)!.y}`));
  const free = (x: number, y: number) => x >= 0 && y >= 0 && x < start.width && y < start.height && !walls.has(`${x},${y}`);
  /** The first step of the shortest way to the nearest thing to gather, and how far it is. */
  const toFood = (state: GameState): { dir: Dir | null; far: number } => {
    const hero = state.entities.find((e) => e.type === names.hero);
    if (!hero) return { dir: null, far: Infinity };
    const food = new Set(state.entities.filter((e) => e.type === names.food).map((e) => `${posOf(e)!.x},${posOf(e)!.y}`));
    const from = posOf(hero)!;
    const seen = new Set([`${from.x},${from.y}`]);
    const queue: { x: number; y: number; first: Dir | null; far: number }[] = [{ ...from, first: null, far: 0 }];
    for (let i = 0; i < queue.length; i++) {
      const c = queue[i]!;
      if (food.has(`${c.x},${c.y}`)) return { dir: c.first, far: c.far };
      for (const d of Object.keys(steps) as Dir[]) {
        const n = { x: c.x + steps[d][0], y: c.y + steps[d][1] };
        if (!free(n.x, n.y) || seen.has(`${n.x},${n.y}`)) continue;
        seen.add(`${n.x},${n.y}`);
        queue.push({ ...n, first: c.first ?? d, far: c.far + 1 });
      }
    }
    return { dir: null, far: Infinity };
  };
  let state = start;
  const played: GameEvent[] = [];
  for (let t = 0; t < maxTicks && !state.outcome; t++) {
    const lives = Number(state.vars[names.lives]);
    const hero = posOf(state.entities.find((e) => e.type === names.hero)!)!;
    const tries = [null, ...(Object.keys(steps) as Dir[]).filter((d) => free(hero.x + steps[d][0], hero.y + steps[d][1]))];
    let best: { dir: Dir | null; worth: number } | undefined;
    for (const dir of tries) {
      let sim = dispatch(game, state, { type: "tick", dir }).state;
      for (let i = 0; i < ahead && !sim.outcome && Number(sim.vars[names.lives]) === lives; i++)
        sim = dispatch(game, sim, { type: "tick", dir: toFood(sim).dir }).state;
      const lost = Number(sim.vars[names.lives]) < lives || sim.outcome?.result === "lose";
      const left = sim.entities.filter((e) => e.type === names.food).length;
      const worth = (lost ? -1e6 : 0) - left * 100 - (sim.outcome?.result === "win" ? 0 : toFood(sim).far);
      if (!best || worth > best.worth) best = { dir, worth };
    }
    const input: GameEvent = { type: "tick", dir: best!.dir };
    played.push(input);
    state = dispatch(game, state, input).state;
  }
  return played;
}

/**
 * A card table: hand after hand until the level ends. Within one hand it tries every line of play
 * and takes the one that leaves most chips — the deck is part of the state and the simulation is
 * exact, so it knows how each line ends. That shows a level can be won; it is not how a person plays.
 * `rest` is the value of `phase` between hands.
 */
export function playHands(game: Game, start: GameState, names: { chips: string; phase: string; rest: string }, maxHands = 400): GameEvent[] {
  const resting = (state: GameState) => state.messages.length === 0 && state.vars[names.phase] === names.rest;
  const chips = (state: GameState) => Number(state.vars[names.chips]);
  const inputs: GameEvent[] = [];
  let state = start;
  for (let hand = 0; hand < maxHands && !state.outcome; hand++) {
    const seen = new Map<string, { value: number; line: GameEvent[]; end: GameState } | null>();
    const best = (from: GameState, depth: number): { value: number; line: GameEvent[]; end: GameState } | null => {
      const key = stateKey(game, from);
      if (seen.has(key)) return seen.get(key)!;
      seen.set(key, null); // on the way: a line that comes back here leads nowhere
      let top: { value: number; line: GameEvent[]; end: GameState } | null = null;
      if (depth < 24) {
        for (const input of inputsFor(game, from)) {
          const result = dispatch(game, from, input);
          if (!result.changed) continue;
          const next = result.state;
          const over = next.outcome !== null || resting(next);
          // Between hands only what starts a hand counts: changing the stake and stopping there is not a line of play.
          if (over && resting(from)) continue;
          const rest = over ? { value: chips(next), line: [], end: next } : best(next, depth + 1);
          if (rest && (!top || rest.value > top.value)) top = { value: rest.value, line: [input, ...rest.line], end: rest.end };
        }
      }
      seen.set(key, top);
      return top;
    };
    const line = best(state, 0);
    if (!line) break;
    inputs.push(...line.line);
    state = line.end;
  }
  return inputs;
}

/**
 * Stones sent sliding by a pull and a release: for each waiting stone it tries a fan of
 * directions and strengths, lets the simulation run until everything is still, and throws the
 * one that leaves the best score. `score` is worked out by `worth`, from a state.
 */
export function throwStones(
  game: Game,
  start: GameState,
  names: { stone: string; waiting: string; moving: string; pull: number; worth: (state: GameState) => number },
  maxThrows = 40,
): GameEvent[] {
  const still = (state: GameState) => !state.entities.some((e) => e.type === names.stone && e.c[names.moving] === true);
  const settle = (state: GameState, input: GameEvent): { state: GameState; inputs: GameEvent[] } => {
    const inputs = [input];
    state = dispatch(game, state, input).state;
    for (let i = 0; i < 2000 && !state.outcome && !still(state); i++) {
      inputs.push(tick(null));
      state = dispatch(game, state, tick(null)).state;
    }
    return { state, inputs };
  };
  const out: GameEvent[] = [];
  let state = start;
  for (let n = 0; n < maxThrows && !state.outcome; n++) {
    const stone = state.entities.find((e) => e.type === names.stone && e.c[names.waiting] === true);
    const from = stone && posOf(stone);
    if (!from) break;
    let best: { state: GameState; inputs: GameEvent[]; value: number } | null = null;
    for (let step = -16; step <= 16 && best?.state.outcome?.result !== "win"; step++) {
      const angle = step * 0.05;
      for (let speed = 6; speed <= 18; speed += 0.5) {
        // A pull the other way from where the stone is to go, as long as the speed asks.
        const to = { x: from.x - (Math.sin(angle) * speed) / names.pull, y: from.y + (Math.cos(angle) * speed) / names.pull };
        const tried = settle(state, { type: "input.drop", from: { x: from.x, y: from.y }, to });
        const value = names.worth(tried.state) + (tried.state.outcome?.result === "win" ? 1000 : 0);
        if (!best || value > best.value) best = { ...tried, value };
        if (tried.state.outcome?.result === "win") break;
      }
    }
    if (!best) break;
    out.push(...best.inputs);
    state = best.state;
  }
  return out;
}

/**
 * A craft that turns and shoots the way it points: it turns toward the nearest thing that is coming
 * for it and holds fire while that is in line. `angle` is the craft's heading in radians, clockwise from
 * pointing right; `coming` says whether an enemy is one to mind yet.
 */
export function turnAndShoot(
  game: Game,
  start: GameState,
  names: { craft: string; angle: string; enemy: string; coming: (enemy: Entity, state: GameState) => boolean; fire: string },
  maxTicks = 6000,
): GameEvent[] {
  const out: GameEvent[] = [];
  let state = start;
  for (let n = 0; n < maxTicks && !state.outcome; n++) {
    const craft = state.entities.find((e) => e.type === names.craft);
    const at = craft && posOf(craft);
    if (!craft || !at) break;
    const heading = Number(craft.c[names.angle]);
    let nearest: { turn: number; away: number } | null = null;
    for (const enemy of state.entities) {
      const pos = enemy.type === names.enemy && names.coming(enemy, state) ? posOf(enemy) : undefined;
      if (!pos) continue;
      const away = Math.hypot(pos.x - at.x, pos.y - at.y);
      // How far to turn, the short way round.
      const turn = Math.atan2(Math.sin(Math.atan2(pos.y - at.y, pos.x - at.x) - heading), Math.cos(Math.atan2(pos.y - at.y, pos.x - at.x) - heading));
      if (!nearest || away < nearest.away) nearest = { turn, away };
    }
    const dir = !nearest || Math.abs(nearest.turn) < 0.06 ? null : nearest.turn > 0 ? "right" : "left";
    const input = tick(dir, nearest && Math.abs(nearest.turn) < 0.2 ? [names.fire] : []);
    out.push(input);
    state = dispatch(game, state, input).state;
  }
  return out;
}

/**
 * A car that drives round marks in their order: it steers at the mark it is to pass next, round a
 * `rival` that is in its way, and brakes while the turn still to make is a sharp one. `angle` is its heading in radians, clockwise from pointing
 * right; `next` is the number (`order`) of the mark it is to pass; `reach` is how near a mark counts as passed.
 */
export function driveLaps(
  game: Game,
  start: GameState,
  names: { car: string; angle: string; speed: string; next: string; mark: string; order: string; rival: string; brake: string },
  maxTicks = 9000,
): GameEvent[] {
  const out: GameEvent[] = [];
  let state = start;
  for (let n = 0; n < maxTicks && !state.outcome; n++) {
    const car = state.entities.find((e) => e.type === names.car);
    const at = car && posOf(car);
    if (!car || !at) break;
    const marks = state.entities.filter((e) => e.type === names.mark);
    const mark = (order: number) => posOf(marks.find((m) => Number(m.c[names.order]) === order % marks.length)!)!;
    const next = Number(car.c[names.next]);
    const heading = Number(car.c[names.angle]);
    const bend = (to: Cell) => Math.atan2(Math.sin(Math.atan2(to.y - at.y, to.x - at.x) - heading), Math.cos(Math.atan2(to.y - at.y, to.x - at.x) - heading));
    let turn = bend(mark(next));
    // A slower car in the way is gone round, on the side this one is already on.
    for (const other of state.entities) {
      const pos = other.type === names.rival ? posOf(other) : undefined;
      if (!pos) continue;
      const ahead = (pos.x - at.x) * Math.cos(heading) + (pos.y - at.y) * Math.sin(heading);
      const beside = (pos.y - at.y) * Math.cos(heading) - (pos.x - at.x) * Math.sin(heading);
      if (ahead > 0 && ahead < 1.8 && Math.abs(beside) < 0.75) turn += beside > 0 ? -0.3 : 0.3;
    }
    const dir = Math.abs(turn) < 0.04 ? null : turn > 0 ? "right" : "left";
    const fast = Number(car.c[names.speed]);
    const input = tick(dir, Math.abs(turn) > 0.6 && fast > 0.1 ? [names.brake] : []);
    out.push(input);
    state = dispatch(game, state, input).state;
  }
  return out;
}
