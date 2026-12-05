// A scripted player for a game of defending a path: creatures walk a road toward something to protect, and
// the player spends what they earn on defenders set beside it. Like the bots in tests/bots.ts it knows how the
// genre is played, not how the engine works: what a defender costs it reads from the button that builds it,
// how far one reaches it finds by building one on a copy of the state, and whether a cell can be built on by
// pointing at it and seeing which buttons appear.
import { buttonsOf, dispatch, hudValues, posOf, type Cell, type Game, type GameEvent, type GameState } from "../src/index.ts";

const tick: GameEvent = { type: "tick", dir: null };
const select = (cell: Cell): GameEvent => ({ type: "input.select", cell });
const button = (name: string): GameEvent => ({ type: "input.button", name });
const key = (cell: Cell) => `${cell.x},${cell.y}`;

export type PathNames = {
  /** The archetype of a cell of the road, of a creature and of a defender. */
  path: string;
  foe: string;
  ward: string;
  /** The component of a defender that says how far it reaches, in cells. */
  reach: string;
  /** The label of the read-out of what there is to spend. */
  coin: string;
  /** The buttons that build, in the order to build them in, again and again: ["brazier", "brazier", "sling"]. */
  plan: string[];
  /** The button that makes the chosen defender stronger, and how many times one can be. */
  raise: string;
  raises: number;
  /** The button that brings the next wave at once. */
  call: string;
};

/**
 * Holds a path: builds the next defender of its plan where it reaches the most road, as soon as it can be paid for;
 * once the good places are taken it strengthens what stands, the best placed first. It calls the next wave when
 * the road is empty and there is nothing to buy, so that no time is spent waiting.
 */
export function holdThePath(game: Game, start: GameState, names: PathNames, maxTicks = 9000): GameEvent[] {
  let state = start;
  const played: GameEvent[] = [];
  const send = (input: GameEvent) => {
    played.push(input);
    state = dispatch(game, state, input).state;
  };
  const road = start.entities.filter((e) => e.type === names.path).map((e) => posOf(e)!);
  const coin = (now: GameState) => Number(hudValues(game, now).find((item) => item.label === names.coin)?.value ?? 0);
  const shown = (now: GameState, name: string) => buttonsOf(game, now).find((b) => b.name === name);
  const kinds = [...new Set(names.plan)];

  // Which cells can be built on: pointing at one shows a button that builds. (A level starts with enough for the cheapest.)
  const cells: Cell[] = [];
  for (let y = 0; y < start.height; y++) {
    for (let x = 0; x < start.width; x++) {
      const pointed = dispatch(game, start, select({ x, y })).state;
      if (kinds.some((kind) => shown(pointed, kind))) cells.push({ x, y });
    }
  }
  const taken = new Set<string>();
  // What each kind costs (the number on its button) and how far it reaches (found by building one on a copy), once it has been seen.
  const cost = new Map<string, number>();
  const reach = new Map<string, number>();
  const learn = (now: GameState) => {
    for (const kind of kinds) {
      const there = shown(now, kind);
      if (!there || reach.has(kind)) continue;
      cost.set(kind, Number(/\d+/.exec(there.label)?.[0] ?? 0));
      const built = dispatch(game, now, button(kind)).state;
      const made = built.entities.find((e) => e.type === names.ward && !now.entities.some((old) => old.id === e.id));
      if (made) reach.set(kind, Number(made.c[names.reach]));
    }
  };
  const covers = (cell: Cell, far: number) => road.filter((r) => Math.hypot(r.x - cell.x, r.y - cell.y) <= far).length;
  const bestCell = (kind: string): { cell: Cell; value: number } | null => {
    const far = reach.get(kind) ?? 1.5;
    let best: { cell: Cell; value: number } | null = null;
    for (const cell of cells) {
      if (taken.has(key(cell))) continue;
      const value = covers(cell, far);
      if (!best || value > best.value) best = { cell, value };
    }
    return best;
  };

  const wards: { cell: Cell; value: number; raised: number }[] = [];
  const most = new Map<string, number>();
  // What is to be built, in order: the plan, again and again.
  const todo: string[] = [];
  let pointed = "";
  const point = (cell: Cell) => {
    if (pointed === key(cell)) return;
    send(select(cell));
    pointed = key(cell);
  };
  const threatened = () => state.entities.some((e) => e.type === names.foe);

  /** Builds one of a kind where it reaches the most road, if a good place is free and it can be paid for. */
  const build = (kind: string): boolean => {
    const place = bestCell(kind);
    if (!place || place.value === 0) return false;
    if (reach.has(kind) && !most.has(kind)) most.set(kind, place.value);
    // Once the places nearly as good as the best are taken, what stands is made stronger instead.
    if (most.has(kind) && place.value < 0.7 * most.get(kind)! && wards.some((w) => w.raised < names.raises)) return false;
    // What it costs is known once its button has been seen; before that, pointing at the place shows whether it is there.
    if (cost.has(kind) && coin(state) < cost.get(kind)!) return false;
    point(place.cell);
    learn(state);
    if (!shown(state, kind)) return false;
    // Its reach is known now: the place is chosen again if a better one shows.
    const better = bestCell(kind)!;
    if (key(better.cell) !== key(place.cell)) {
      point(better.cell);
      if (!shown(state, kind)) return false;
    }
    send(button(kind));
    taken.add(pointed);
    wards.push({ cell: better.cell, value: better.value, raised: 0 });
    return true;
  };
  let refused = -1;
  /** Makes one defender stronger: the least strengthened, the best placed first — the first of those that can be paid for. */
  const strengthen = (): boolean => {
    // Asked in vain a moment ago: not again until there is clearly more to spend.
    if (refused >= 0 && coin(state) < refused + 10) return false;
    const weak = wards.filter((w) => w.raised < names.raises).sort((a, b) => a.raised - b.raised || b.value - a.value);
    for (const ward of weak.slice(0, 3)) {
      point(ward.cell);
      if (!shown(state, names.raise)) continue;
      send(button(names.raise));
      ward.raised++;
      refused = -1;
      return true;
    }
    refused = coin(state);
    return false;
  };

  /** Whether the good places for a kind are taken: none nearly as good as the best is free. */
  const crowded = (kind: string): boolean => {
    const place = bestCell(kind);
    return !place || place.value === 0 || (most.has(kind) && place.value < 0.7 * most.get(kind)!);
  };

  /** One decision; true when something was bought (there may be coin for more). */
  const decide = (): boolean => {
    while (todo.length < names.plan.length) todo.push(...names.plan);
    // The next of the plan; while creatures are on the road and it cannot be paid for, whatever later in the plan can be.
    const within = threatened() ? names.plan.length : 1;
    for (let i = 0; i < within; i++) {
      if (!build(todo[i]!)) continue;
      todo.splice(i, 1);
      return true;
    }
    // Nothing was built. Where that is for want of a good place, what stands is made stronger.
    return todo.slice(0, within).some(crowded) ? strengthen() : false;
  };

  for (let i = 0; i < maxTicks && !state.outcome; i++) {
    if (i % 6 === 0) {
      let bought = 0;
      while (bought < 8 && decide()) bought++;
      // Nothing more to buy and nothing on the road: the next wave may as well come now.
      if (shown(state, names.call) && !threatened()) send(button(names.call));
    }
    send(tick);
  }
  return played;
}
