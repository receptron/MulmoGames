// A scripted hero for a role-playing game built on the RPG maker's template (share/rpg-template.ts): it walks to a
// place, reads what is said, buys what it was sent for, and fights what it meets — through the inputs a player has.
import { dispatch, type Cell, type Entity, type Game, type GameEvent, type GameState, type Level, startLevel } from "../src/index.ts";

const DIRS: [string, number, number][] = [
  ["up", 0, -1],
  ["down", 0, 1],
  ["left", -1, 0],
  ["right", 1, 0],
];
const pos = (e: Entity) => e.c.pos as Cell;

export class Hero {
  state: GameState;
  log: GameEvent[] = [];
  said: string[] = [];
  private game: Game;

  constructor(game: Game, level: Level) {
    this.game = game;
    this.state = startLevel(game, level);
  }

  num(name: string): number {
    return this.state.vars[name] as number;
  }
  has(flag: string): boolean {
    return (this.state.vars.flags as string[]).includes(flag);
  }
  at(): Cell {
    return pos(this.state.entities.find((e) => e.type === "hero")!);
  }

  send(input: GameEvent): boolean {
    const result = dispatch(this.game, this.state, input);
    if (result.error) throw new Error(result.error);
    if (result.changed) this.log.push(input);
    this.state = result.state;
    return result.changed;
  }

  /** Reads every waiting message; in a fight, heals when low and otherwise strikes; in a shop, buys what `want` names. */
  settle(want: string | null = null): void {
    for (let guard = 0; this.state.messages.length > 0 && !this.state.outcome; guard++) {
      if (guard > 2000) throw new Error("messages never end");
      const message = this.state.messages[0]!;
      this.said.push(message.text);
      if (!message.choices) {
        this.send({ type: "input.confirm" });
        continue;
      }
      const labels = message.choices.map((c) => c.label);
      const pick = (start: string) => labels.findIndex((label) => label.startsWith(start));
      if (pick("Fight") >= 0) {
        const mend = labels.findIndex((label) => /\(\d+\)$/.test(label));
        this.send({ type: "input.choose", index: mend >= 0 && this.num("hp") <= this.num("maxHp") * 0.45 ? mend : pick("Fight") });
        continue;
      }
      const index = want ? pick(want) : -1;
      this.send({ type: "input.choose", index: index >= 0 ? index : labels.length - 1 });
      want = null;
    }
  }

  /** The first step of the shortest walk to a cell — or to beside it, when what is there is solid. */
  private step(target: Cell): string | null {
    const solid = new Set(this.state.entities.filter((e) => e.c.solid === true).map((e) => `${pos(e).x},${pos(e).y}`));
    const doors = new Set(this.state.entities.filter((e) => e.type === "door").map((e) => `${pos(e).x},${pos(e).y}`));
    const from = this.at();
    const first = new Map<string, string | null>([[`${from.x},${from.y}`, null]]);
    const queue = [from];
    for (let head = 0; head < queue.length; head++) {
      const cell = queue[head]!;
      for (const [dir, dx, dy] of DIRS) {
        const next = { x: cell.x + dx, y: cell.y + dy };
        const key = `${next.x},${next.y}`;
        if (next.x === target.x && next.y === target.y) return first.get(`${cell.x},${cell.y}`) ?? dir;
        if (first.has(key) || next.x < 0 || next.y < 0 || next.x >= this.state.width || next.y >= this.state.height) continue;
        if (solid.has(key) || doors.has(key)) continue;
        first.set(key, first.get(`${cell.x},${cell.y}`) ?? dir);
        queue.push(next);
      }
    }
    return null;
  }

  /**
   * Walks until standing on the cell — or, where what is there is solid, until it was walked into once — fighting on
   * the way. Returns early when the map is another one (a door was the cell, or the hero fell and woke at home).
   */
  go(target: Cell, want: string | null = null): void {
    const map = this.state.map;
    for (let guard = 0; !this.state.outcome; guard++) {
      if (guard > 600) throw new Error(`walking to ${target.x},${target.y} on ${map} never ends`);
      const at = this.at();
      if (this.state.map !== map || (at.x === target.x && at.y === target.y)) return;
      const beside = Math.abs(at.x - target.x) + Math.abs(at.y - target.y) === 1;
      const thing = this.state.entities.find((e) => e.c.solid === true && pos(e).x === target.x && pos(e).y === target.y);
      const dir = this.step(target);
      if (!dir) throw new Error(`no way to ${target.x},${target.y} on ${map}`);
      this.send({ type: "input.move", dir });
      this.settle(want);
      if (beside && thing) return;
    }
  }

  where(type: string, name?: string): Cell {
    const found = this.state.entities.find((e) => e.type === type && (name === undefined || e.c.name === name));
    if (!found) throw new Error(`no ${type}${name ? ` named ${name}` : ""} on ${this.state.map}`);
    return pos(found);
  }
}
