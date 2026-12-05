// A scripted player for a turn-based dungeon crawl under fog of war. It knows how the genre is played —
// explore what is dark, take what lies about, strike what stands beside you, drink when hurt, then go down —
// and nothing of how the dungeon was dug: it reads only the states `dispatch` returns, and of those only
// the cells the fog has already lifted from and the creatures the light is on.
import { dispatch, panelsOf, posOf, type Cell, type Entity, type Game, type GameEvent, type GameState } from "../src/index.ts";

export type DelveNames = {
  hero: string;
  /** The archetype that covers a cell, and its component saying how dark the cell is: 2 never seen, 1 seen before, 0 in the light. */
  fog: string;
  dark: string;
  /** The component every creature has, and the one that says the light is on it. */
  foe: string;
  lit: string;
  /** A creature's components for what it has left and how hard it strikes. */
  life: string;
  hit: string;
  /** The component of things to pick up: its value is what goes into the bag. */
  loot: string;
  /** The way down, and what in the bag opens it. */
  goal: string;
  key: string;
  /** What in the bag mends the hero, and what harms every creature in sight. */
  heal: string;
  blast: string;
  hp: string;
  bag: string;
  /** The panel the bag is shown in; its items carry `kind`. */
  panel: string;
};

/** The names Kiln Hollow gives these things. */
export const kilnHollow: DelveNames = {
  hero: "hero",
  fog: "fog",
  dark: "dark",
  foe: "foe",
  lit: "lit",
  life: "hp",
  hit: "hit",
  loot: "loot",
  goal: "hatch",
  key: "key",
  heal: "tonic",
  blast: "charm",
  hp: "hp",
  bag: "bag",
  panel: "bag",
};

const DIRS: [string, number, number][] = [
  ["up", 0, -1],
  ["left", -1, 0],
  ["right", 1, 0],
  ["down", 0, 1],
];
const key = (cell: Cell) => cell.x * 1000 + cell.y;

type Seen = { hero: Cell; open: Set<number>; unknown: Set<number>; foes: Entity[]; loot: Cell[]; goal: Cell | null };

/** What the hero can know: only cells the fog has lifted from, and only creatures in the light. */
function survey(state: GameState, names: DelveNames): Seen {
  const dark = new Map<number, number>();
  for (const e of state.entities) if (e.type === names.fog) dark.set(key(posOf(e)!), Number(e.c[names.dark]));
  const known = (cell: Cell) => (dark.get(key(cell)) ?? 2) < 2;
  const seen: Seen = { hero: { x: 0, y: 0 }, open: new Set(), unknown: new Set(), foes: [], loot: [], goal: null };
  for (const [cell, value] of dark) {
    if (value < 2) seen.open.add(cell);
    else seen.unknown.add(cell);
  }
  for (const e of state.entities) {
    const pos = posOf(e);
    if (!pos || e.type === names.fog) continue;
    if (e.type === names.hero) seen.hero = pos;
    else if (e.c[names.foe] === true) {
      if (e.c[names.lit] === true) seen.foes.push(e);
    } else if (!known(pos)) continue;
    else if (e.c.solid === true) seen.open.delete(key(pos));
    else if (e.c[names.loot] !== undefined) seen.loot.push(pos);
    else if (e.type === names.goal) seen.goal = pos;
  }
  return seen;
}

/** The first step of the shortest known way to the nearest cell that passes `wanted`, never across `closed`; null for none. */
function stepTo(seen: Seen, wanted: (cell: Cell) => boolean, closed: Set<number>): string | null {
  const first = new Map<number, string | null>([[key(seen.hero), null]]);
  const queue: Cell[] = [seen.hero];
  for (let head = 0; head < queue.length; head++) {
    const cell = queue[head]!;
    if (head > 0 && wanted(cell)) return first.get(key(cell))!;
    for (const [dir, dx, dy] of DIRS) {
      const next = { x: cell.x + dx, y: cell.y + dy };
      if (first.has(key(next)) || !seen.open.has(key(next)) || closed.has(key(next))) continue;
      first.set(key(next), first.get(key(cell)) ?? dir);
      queue.push(next);
    }
  }
  return null;
}

/** Goes down one floor: returns the inputs it played, which end with the level's outcome if it could reach one. */
export function delve(game: Game, start: GameState, names: DelveNames, maxInputs = 3000): GameEvent[] {
  let state = start;
  const played: GameEvent[] = [];
  const has = (kind: string) => (state.vars[names.bag] as unknown[]).includes(kind);
  const use = (kind: string): GameEvent | null => {
    const index = panelsOf(game, state)
      .find((panel) => panel.name === names.panel)
      ?.items.findIndex((item) => item.with.kind === kind);
    return index === undefined || index < 0 ? null : { type: "input.pick", panel: names.panel, index };
  };
  const choose = (): GameEvent | null => {
    const seen = survey(state, names);
    const hp = Number(state.vars[names.hp]);
    const beside = seen.foes.filter((foe) => Math.abs(posOf(foe)!.x - seen.hero.x) + Math.abs(posOf(foe)!.y - seen.hero.y) === 1);
    const worst = beside.reduce((total, foe) => total + Number(foe.c[names.hit] ?? 1), 0);
    // Hurt: drink before the next blow could be the last, or once nothing is near and a tonic would not be wasted.
    if (has(names.heal) && (hp <= Math.max(5, worst + 1) || (seen.foes.length === 0 && hp <= 6))) return use(names.heal);
    // A crowd, or a fight going badly with nothing to drink: burn them all at once.
    if (has(names.blast) && seen.foes.length > 0 && (seen.foes.length >= 2 || hp <= 5)) return use(names.blast);
    if (beside.length > 0) {
      const target = posOf(beside.reduce((a, b) => (Number(b.c[names.life]) < Number(a.c[names.life]) ? b : a)))!;
      return { type: "input.move", dir: DIRS.find(([, dx, dy]) => seen.hero.x + dx === target.x && seen.hero.y + dy === target.y)![0] };
    }
    const taken = new Set(seen.foes.map((foe) => key(posOf(foe)!)));
    const is = (cells: Cell[]) => {
      const set = new Set(cells.map(key));
      return (cell: Cell) => set.has(key(cell));
    };
    const frontier = (cell: Cell) => DIRS.some(([, dx, dy]) => seen.unknown.has(key({ x: cell.x + dx, y: cell.y + dy })));
    const dir =
      (has(names.key) && seen.goal ? stepTo(seen, is([seen.goal]), taken) : null) ??
      stepTo(seen, is(seen.loot), taken) ??
      stepTo(seen, frontier, taken) ??
      // Nothing left that can be reached round the creatures in view: walk up to the nearest and have it out.
      stepTo(seen, is(seen.foes.map((foe) => posOf(foe)!)), new Set()) ??
      (seen.goal ? stepTo(seen, is([seen.goal]), taken) : null);
    return dir ? { type: "input.move", dir } : null;
  };
  while (!state.outcome && played.length < maxInputs) {
    const input = choose();
    if (!input) break;
    const result = dispatch(game, state, input);
    if (!result.changed) break;
    played.push(input);
    state = result.state;
  }
  return played;
}
