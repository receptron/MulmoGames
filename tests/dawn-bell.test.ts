// The RPG is far too large to search, so a scripted hero plays it: walk to a place, answer what
// is asked, fight what appears. It proves the quest can be finished through the same inputs a
// player has, across three maps, and that the whole play replays to the same end.
import { describe, expect, test } from "vitest";
import { dispatch, replay, startLevel, type Cell, type Entity, type GameEvent, type GameState } from "../src/index.ts";
import { game, levels } from "./helpers.ts";

const g = game("dawn-bell");
const lv = levels(g)[0]!;
const DIRS: [string, number, number][] = [
  ["up", 0, -1],
  ["down", 0, 1],
  ["left", -1, 0],
  ["right", 1, 0],
];
const pos = (e: Entity) => e.c.pos as Cell;
const hero = (state: GameState) => state.entities.find((e) => e.type === "hero")!;
const num = (state: GameState, name: string) => state.vars[name] as number;

class Bot {
  state = startLevel(g, lv);
  log: GameEvent[] = [];
  said: string[] = [];

  send(input: GameEvent): boolean {
    const result = dispatch(g, this.state, input);
    expect(result.error).toBeUndefined();
    if (result.changed) this.log.push(input);
    this.state = result.state;
    return result.changed;
  }

  /** Reads every waiting message; in a fight, heals when low and otherwise attacks; buys what `want` names. */
  settle(want: string | null = null): void {
    for (let guard = 0; this.state.messages.length > 0 && !this.state.outcome; guard++) {
      expect(guard, "messages never end").toBeLessThan(500);
      const message = this.state.messages[0]!;
      this.said.push(message.text);
      if (!message.choices) {
        this.send({ type: "input.confirm" });
        continue;
      }
      const labels = message.choices.map((c) => c.label);
      const pick = (start: string) => labels.findIndex((label) => label.startsWith(start));
      const inFight = pick("Fight") >= 0;
      const low = num(this.state, "hp") <= num(this.state, "foeAtk") + 2 && num(this.state, "herbs") > 0;
      const index = inFight ? (low ? pick("Herb") : pick("Fight")) : want ? pick(want) : pick("Nothing");
      this.send({ type: "input.choose", index });
      if (!inFight) want = null;
    }
  }

  /** The first step of the shortest walk to a cell — or to beside it, for something solid to bump into. */
  private stepToward(target: Cell, bump: boolean): string | null {
    const solid = new Set(this.state.entities.filter((e) => e.c.solid === true).map((e) => `${pos(e).x},${pos(e).y}`));
    const doors = new Set(this.state.entities.filter((e) => e.type === "portal").map((e) => `${pos(e).x},${pos(e).y}`));
    const from = pos(hero(this.state));
    const first = new Map<string, string | null>([[`${from.x},${from.y}`, null]]);
    const queue = [from];
    for (let head = 0; head < queue.length; head++) {
      const cell = queue[head]!;
      for (const [dir, dx, dy] of DIRS) {
        const next = { x: cell.x + dx, y: cell.y + dy };
        const key = `${next.x},${next.y}`;
        const isTarget = next.x === target.x && next.y === target.y;
        if (isTarget) return first.get(`${cell.x},${cell.y}`) ?? dir;
        if (first.has(key) || next.x < 0 || next.y < 0 || next.x >= this.state.width || next.y >= this.state.height) continue;
        if (solid.has(key) || doors.has(key)) continue;
        first.set(key, first.get(`${cell.x},${cell.y}`) ?? dir);
        queue.push(next);
      }
    }
    expect.fail(`no way to ${target.x},${target.y} on ${this.state.map}${bump ? " (to bump)" : ""}`);
  }

  /** Walks until standing on the cell (or having bumped into what is there), fighting on the way. */
  go(target: Cell, options: { bump?: boolean; want?: string } = {}): void {
    const map = this.state.map;
    for (let guard = 0; !this.state.outcome; guard++) {
      expect(guard, `walking to ${target.x},${target.y}`).toBeLessThan(400);
      const at = pos(hero(this.state));
      if (this.state.map !== map || (at.x === target.x && at.y === target.y)) return;
      const beside = Math.abs(at.x - target.x) + Math.abs(at.y - target.y) === 1;
      const dir = this.stepToward(target, options.bump === true)!;
      this.send({ type: "input.move", dir });
      const talked = this.state.messages.length > 0 && num(this.state, "fighting") === 0;
      this.settle(options.want ?? null);
      if (options.bump && beside && (talked || !this.find(target))) return;
    }
  }

  find(cell: Cell): Entity | undefined {
    return this.state.entities.find((e) => e.c.solid === true && pos(e).x === cell.x && pos(e).y === cell.y);
  }

  where(type: string): Cell {
    return pos(this.state.entities.find((e) => e.type === type)!);
  }
}

describe("dawn-bell", () => {
  test("a scripted hero finishes the quest, and the play replays to the same end", () => {
    const bot = new Bot();
    expect(bot.state.map).toBe("village");
    expect(Object.keys(bot.state.stash).sort()).toEqual(["hollow", "valley"]);

    bot.go(bot.where("elder"), { bump: true });
    expect(bot.state.vars).toMatchObject({ quest: 1, keys: 1 });

    // Earn a blade in the fields beside the village, coming back to the spring when hurt.
    const heal = () => {
      bot.go({ x: 6, y: 7 });
      bot.go(bot.where("spring"));
      bot.go({ x: 9, y: 13 });
    };
    bot.go({ x: 9, y: 13 });
    expect(bot.state.map).toBe("valley");
    for (let lap = 0; (num(bot.state, "level") < 4 || num(bot.state, "gold") < 46) && !bot.state.outcome; lap++) {
      expect(lap, "earning levels and gold").toBeLessThan(400);
      bot.go(lap % 2 === 0 ? { x: 9, y: 9 } : { x: 3, y: 9 });
      if (num(bot.state, "hp") < 14) heal();
    }
    bot.go({ x: 6, y: 7 });
    expect(bot.state.map).toBe("village");
    bot.go(bot.where("merchant"), { bump: true, want: "A blade" });
    expect(bot.state.vars).toMatchObject({ sword: 1 });
    bot.go(bot.where("merchant"), { bump: true, want: "A herb" });
    bot.go(bot.where("merchant"), { bump: true, want: "A herb" });
    bot.go(bot.where("spring"));
    expect(num(bot.state, "hp")).toBe(num(bot.state, "maxHp"));

    bot.go({ x: 9, y: 13 });
    bot.go({ x: 28, y: 5 });
    expect(bot.state.map).toBe("hollow");
    bot.go({ x: 10, y: 3 }, { bump: true });
    expect(bot.said.some((line) => line.startsWith("The chest holds 25 gold and 2 herbs"))).toBe(true);
    bot.go({ x: 18, y: 10 }, { bump: true });
    expect(bot.state.vars.keys).toBe(0);
    while (num(bot.state, "hp") < num(bot.state, "maxHp") - 14 && num(bot.state, "herbs") > 2) {
      bot.send({ type: "input.button", name: "herb" });
      bot.settle();
    }
    bot.go(bot.where("warden"), { bump: true });
    expect(bot.state.outcome, bot.said.slice(-6).join(" / ")).toBeNull();
    expect(bot.state.vars.quest).toBe(2);
    expect(bot.state.entities.some((e) => e.type === "warden")).toBe(false);

    bot.go({ x: 2, y: 13 });
    expect(bot.state.map).toBe("valley");
    bot.go({ x: 6, y: 7 });
    bot.go(bot.where("elder"), { bump: true });
    expect(bot.state.outcome).toEqual({ result: "win", message: "Morning comes back to the valley." });

    expect(replay(g, lv, bot.log)).toEqual(bot.state);
    console.log(`dawn-bell: quest finished in ${bot.log.length} inputs at level ${num(bot.state, "level")}`);
  });

  test("a map left behind is kept as it was", () => {
    const bot = new Bot();
    bot.go(bot.where("elder"), { bump: true });
    const villagers = bot.state.entities.filter((e) => e.type === "villager").length;
    bot.go({ x: 9, y: 13 });
    expect(bot.state.map).toBe("valley");
    expect(bot.state.stash.village!.entities.filter((e) => e.type === "villager")).toHaveLength(villagers);
    expect(bot.state.stash.village!.entities.some((e) => e.type === "hero")).toBe(false);
    expect(pos(hero(bot.state))).toEqual({ x: 6, y: 8 });
    bot.go({ x: 13, y: 5 }, { bump: true });
    bot.go({ x: 6, y: 7 });
    bot.go({ x: 9, y: 13 });
    expect(
      bot.state.entities.some((e) => e.type === "chest"),
      "an opened chest stays opened",
    ).toBe(false);
  });

  test("while a message shows, only its answer counts", () => {
    const bot = new Bot();
    bot.go({ x: 3, y: 5 });
    expect(bot.send({ type: "input.move", dir: "down" })).toBe(true);
    // What he says is spoken too: the line's own YomiScript, in the voice the game casts for his name.
    expect(bot.state.messages).toEqual([
      { who: "Old Pell", text: expect.stringMatching(/^The Hollow lies east/), yomi: expect.stringMatching(/^en-US \//), voice: "Old Pell" },
    ]);
    const before = bot.state;
    expect(bot.send({ type: "input.move", dir: "left" })).toBe(false);
    expect(bot.send({ type: "input.choose", index: 0 })).toBe(false);
    expect(bot.state).toBe(before);
    expect(bot.send({ type: "input.confirm" })).toBe(true);
    expect(bot.state.messages).toEqual([]);
  });
});
