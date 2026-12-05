// A bot for a game walked through its own eyes: it finds its way cell by cell, turns to face what it sees, and fires.
// It reads the state as a player reads the screen and the map — where things are — and acts only through ticks.
import { dispatch, posOf, type Cell, type Entity, type Game, type GameEvent, type GameState } from "../src/index.ts";

export type VaultNames = {
  hero: string;
  /** The component of the hero that holds its heading, in radians. */
  angle: string;
  foe: string;
  /** Things worth walking to, and the archetype that ends the level when reached. */
  pickup: string;
  exit: string;
  door: string;
  /** The buttons that fire, and the variables that say a locked door may be passed: its `lock` value names one. */
  fire: string;
};

const key = (x: number, y: number) => x * 1000 + y;
const cellOf = (pos: Cell): Cell => ({ x: Math.round(pos.x), y: Math.round(pos.y) });
const turnTo = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

/**
 * Clears a level: shoots whatever is in sight, backs away from what comes close, and otherwise walks — to the nearest
 * thing worth having that can be reached, then to the way out. Locked doors are walls until the state holds their key.
 */
export function clearVault(game: Game, start: GameState, names: VaultNames, maxTicks = 12000): GameEvent[] {
  const inputs: GameEvent[] = [];
  let state = start;
  let [lastLeft, wasted, walkOn] = [-1, 0, 0];
  for (let t = 0; t < maxTicks && !state.outcome; t++) {
    const hero = state.entities.find((e) => e.type === names.hero);
    if (!hero) break;
    const at = posOf(hero)!;
    const facing = Number(hero.c[names.angle]);
    const solid = new Set<number>();
    const shut = new Set<number>();
    for (const e of state.entities) {
      const pos = posOf(e);
      if (!pos || e.c.solid !== true) continue;
      const cell = cellOf(pos);
      // A door that will open is no wall for finding the way; one that wants a key not held is.
      const opens = e.type === names.door && (e.c.lock === "" || state.vars[String(e.c.lock)] === true);
      if (opens) shut.add(key(cell.x, cell.y));
      else solid.add(key(cell.x, cell.y));
    }
    const blocked = (x: number, y: number) => solid.has(key(Math.round(x), Math.round(y))) || shut.has(key(Math.round(x), Math.round(y)));
    // Whether the straight line to a place crosses nothing solid: cell after cell along it, as the game's own rays go.
    const seen = (target: Cell): boolean => {
      const [dx, dy] = [target.x - at.x, target.y - at.y];
      const cell = { x: Math.round(at.x), y: Math.round(at.y) };
      const end = { x: Math.round(target.x), y: Math.round(target.y) };
      const step = { x: Math.sign(dx), y: Math.sign(dy) };
      // How far along the line (0 to 1) the next wall of cells is crossed, in x and in y.
      const next = {
        x: dx === 0 ? Infinity : (cell.x + step.x / 2 - at.x) / dx,
        y: dy === 0 ? Infinity : (cell.y + step.y / 2 - at.y) / dy,
      };
      for (let crossed = 0; crossed < 200 && (cell.x !== end.x || cell.y !== end.y); crossed++) {
        const axis = next.x <= next.y ? "x" : "y";
        if (next[axis] > 1) break;
        cell[axis] += step[axis];
        next[axis] += Math.abs(1 / (axis === "x" ? dx : dy));
        if ((cell.x !== end.x || cell.y !== end.y) && blocked(cell.x, cell.y)) return false;
      }
      return true;
    };
    const away = (e: Entity) => Math.hypot(posOf(e)!.x - at.x, posOf(e)!.y - at.y);
    // Shots that change nothing for a long while are given up for a time: the way on may open a better line.
    const left = state.entities.filter((e) => e.type === names.foe).reduce((sum, e) => sum + 1 + Number(e.c.hp), 0);
    if (left !== lastLeft) [lastLeft, wasted] = [left, 0];
    if (wasted > 150) [wasted, walkOn] = [0, 90];
    if (walkOn > 0) walkOn--;
    const foes = walkOn > 0 ? [] : state.entities.filter((e) => e.type === names.foe && away(e) < 13 && seen(posOf(e)!)).sort((a, b) => away(a) - away(b));

    let look = 0;
    let held: string[] = [];
    let fire = false;
    const foe = foes[0];
    if (foe) {
      const pos = posOf(foe)!;
      const d = away(foe);
      look = Math.max(-0.5, Math.min(0.5, turnTo(facing, Math.atan2(pos.y - at.y, pos.x - at.x))));
      // Fired once the line passes well inside it.
      fire = Math.abs(turnTo(facing + look, Math.atan2(pos.y - at.y, pos.x - at.x))) < Math.atan2(0.16, d);
      // What bites is kept at a distance; what throws is side-stepped.
      if (foe.c.kind === "stoker") held = [Math.floor(t / 24) % 2 === 0 ? "left" : "right"];
      else if (d < 3.2) held = ["down"];
    } else {
      // The way, a cell at a time, from every cell worth reaching back to the hero's.
      const wanted = (e: Entity): boolean => {
        if (e.type !== names.pickup) return false;
        if (e.c.kind === "medkit") return Number(state.vars.hp) <= 70;
        if (e.c.kind === "plate") return Number(state.vars.plate) <= 50;
        return true;
      };
      const here = cellOf(at);
      const far = new Map<number, number>([[key(here.x, here.y), 0]]);
      const queue: Cell[] = [here];
      const from = new Map<number, Cell>();
      const goals = new Map<number, number>();
      for (const e of state.entities) {
        if (!posOf(e)) continue;
        const cell = cellOf(posOf(e)!);
        if (wanted(e)) goals.set(key(cell.x, cell.y), 0);
        else if (e.type === names.exit && !goals.has(key(cell.x, cell.y))) goals.set(key(cell.x, cell.y), 1);
      }
      let goal: Cell | null = null;
      let rank = 9;
      for (let head = 0; head < queue.length; head++) {
        const cell = queue[head]!;
        const worth = goals.get(key(cell.x, cell.y));
        // The nearest thing worth having; the way out only when nothing else is left to reach.
        if (worth !== undefined && worth < rank) {
          goal = cell;
          rank = worth;
          if (worth === 0) break;
        }
        for (const [dx, dy] of [
          [0, -1],
          [-1, 0],
          [1, 0],
          [0, 1],
        ] as const) {
          const next = { x: cell.x + dx, y: cell.y + dy };
          const k = key(next.x, next.y);
          if (next.x < 0 || next.y < 0 || next.x >= state.width || next.y >= state.height || solid.has(k) || far.has(k)) continue;
          far.set(k, far.get(key(cell.x, cell.y))! + 1);
          from.set(k, cell);
          queue.push(next);
        }
      }
      if (goal) {
        // Back along the way found, to the first cell of it.
        let step = goal;
        while (from.has(key(step.x, step.y)) && key(from.get(key(step.x, step.y))!.x, from.get(key(step.x, step.y))!.y) !== key(here.x, here.y))
          step = from.get(key(step.x, step.y))!;
        const want = Math.atan2(step.y - at.y, step.x - at.x);
        const off = Math.hypot(step.x - at.x, step.y - at.y);
        if (off > 0.05) {
          look = Math.max(-0.5, Math.min(0.5, turnTo(facing, want)));
          if (Math.abs(turnTo(facing + look, want)) < 0.5) held = ["up"];
        }
      }
    }
    const input: GameEvent = {
      type: "tick",
      dir: held.at(-1) ?? null,
      held,
      buttons: fire ? { [names.fire]: true } : {},
      look: Math.round(look * 4096) / 4096,
    };
    if (fire) wasted++;
    inputs.push(input);
    state = dispatch(game, state, input).state;
  }
  return inputs;
}
