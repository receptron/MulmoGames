// Kiln Hollow: a dungeon crawl whose floors the script digs itself, under fog of war, with creatures
// that find their way and a satchel in a panel. Its rules are tried here on small floors drawn by hand
// (the game's legend allows it; the bundled levels carry no map at all).
import { describe, expect, test } from "vitest";
import { dispatch, loadLevel, panelsOf, hudValues, posOf, resolveView, startLevel, type Cell, type GameEvent, type GameState } from "../src/index.ts";
import { delve, kilnHollow } from "./bots-kiln-hollow.ts";
import { game, levelDocs, levels } from "./helpers.ts";

const g = game("kiln-hollow");
const move = (dir: string): GameEvent => ({ type: "input.move", dir });
const pick = (index: number): GameEvent => ({ type: "input.pick", panel: "bag", index });
const play = (state: GameState, ...inputs: (GameEvent | string)[]) =>
  inputs.reduce((s, input) => dispatch(g, s, typeof input === "string" ? move(input) : input).state, state);
const floorOf = (map: string[], vars: Record<string, unknown> = {}, things: unknown[] = []) =>
  startLevel(g, loadLevel(g, { format: "mulmogamescript-level/0", game: g.id, title: "drawn", map, vars, things }));
const all = (state: GameState, type: string) => state.entities.filter((e) => e.type === type);
const where = (state: GameState, type: string) => posOf(all(state, type)[0]!);
const fogAt = (state: GameState, x: number, y: number) => all(state, "fog").find((e) => posOf(e)!.x === x && posOf(e)!.y === y)!;
const key = (cell: Cell) => `${cell.x},${cell.y}`;

describe("Kiln Hollow digs its own floors", () => {
  test("a level document carries a size and numbers, never a map", () => {
    for (const doc of levelDocs(g.id) as Record<string, unknown>[]) expect(Object.keys(doc).sort()).toEqual(["board", "format", "game", "title", "vars"]);
    expect(levels(g)).toHaveLength(6);
  });

  test("the same seed digs the same floor, another seed another", () => {
    const lv = levels(g)[2]!;
    const walls = (state: GameState) => all(state, "wall").map((e) => key(posOf(e)!));
    expect(startLevel(g, lv)).toEqual(startLevel(g, lv));
    expect(startLevel(g, lv, { seed: 7 })).toEqual(startLevel(g, lv, { seed: 7 }));
    expect(walls(startLevel(g, lv, { seed: 7 }))).not.toEqual(walls(startLevel(g, lv, { seed: 8 })));
  });

  test("every floor dug is whole: each open cell can be walked to, and all that was asked for stands on open ground", () => {
    for (const lv of levels(g)) {
      for (const seed of [undefined, 1, 2, 3, 4, 5, 6]) {
        const state = startLevel(g, lv, seed === undefined ? {} : { seed });
        const open = new Set(all(state, "floor").map((e) => key(posOf(e)!)));
        const reached = new Set([key(where(state, "hero")!)]);
        const queue = [where(state, "hero")!];
        for (const cell of queue) {
          for (const [dx, dy] of [
            [0, -1],
            [-1, 0],
            [1, 0],
            [0, 1],
          ] as const) {
            const next = { x: cell.x + dx, y: cell.y + dy };
            if (!open.has(key(next)) || reached.has(key(next))) continue;
            reached.add(key(next));
            queue.push(next);
          }
        }
        const label = `${lv.title}, seed ${seed}`;
        expect(reached.size, label).toBe(open.size);
        expect(open.size, label).toBeGreaterThan(60);
        const placed = state.entities.filter((e) => !["wall", "floor", "fog"].includes(e.type));
        expect(
          placed.every((e) => open.has(key(posOf(e)!))),
          label,
        ).toBe(true);
        expect(new Set(placed.map((e) => key(posOf(e)!))).size, `${label}: one thing to a cell`).toBe(placed.length);
        expect([all(state, "hatch").length, all(state, "key").length, all(state, "tonic").length], label).toEqual([1, 1, state.vars.tonics]);
        expect(all(state, "wisp").length + all(state, "shardling").length + all(state, "crawler").length, label).toBe(
          Number(state.vars.wisps) + Number(state.vars.shardlings) + Number(state.vars.crawlers),
        );
        // No wall where there is floor, and fog over both and nothing else.
        expect(
          all(state, "wall").some((e) => open.has(key(posOf(e)!))),
          label,
        ).toBe(false);
        expect(all(state, "fog").length, label).toBe(open.size + all(state, "wall").length);
      }
    }
  });
});

describe("Kiln Hollow by lamplight", () => {
  const map = ["###########", "#@...#....#", "####.#.##.#", "#....#..w.#", "#.####....#", "#.........#", "###########"];

  test("what the lamp has not reached is dark, and a wall hides what is behind it", () => {
    const state = floorOf(map);
    expect([fogAt(state, 2, 1).c.dark, fogAt(state, 5, 1).c.dark, fogAt(state, 6, 1).c.dark, fogAt(state, 9, 5).c.dark]).toEqual([0, 0, 2, 2]);
    expect(resolveView(g, state, fogAt(state, 2, 1)).opacity).toBe(0);
    expect(resolveView(g, state, fogAt(state, 6, 1)).opacity).toBe(1);
    expect(hudValues(g, state).find((item) => item.label === "Mapped")!.value).toMatch(/^\d+%$/);
  });

  test("what was seen and is no longer in the light stays drawn, dimmed", () => {
    const state = play(floorOf(map), "right", "right", "right", "down", "down", "left", "left", "left");
    expect(where(state, "hero")).toEqual({ x: 1, y: 3 });
    // The first passage is behind a wall now: remembered, not lit.
    expect(fogAt(state, 1, 1).c.dark).toBe(1);
    expect(resolveView(g, state, fogAt(state, 1, 1)).opacity).toBe(0.7);
    expect(fogAt(state, 2, 3).c.dark).toBe(0);
    expect(Number(state.vars.seen)).toBeGreaterThan(Number(floorOf(map).vars.seen));
  });

  test("a creature is drawn only while the light is on it, and wakes when it is", () => {
    const start = floorOf(["#########", "#@.....w#", "#########"]);
    const wisp = (state: GameState) => all(state, "wisp")[0]!;
    expect([wisp(start).c.lit, wisp(start).c.awake, resolveView(g, start, wisp(start)).opacity]).toEqual([false, false, 0]);
    const near = play(start, "right");
    expect([wisp(near).c.lit, wisp(near).c.awake, resolveView(g, near, wisp(near)).opacity]).toEqual([true, true, 1]);
    // It saw the light this turn; it moves from the next.
    expect(where(near, "wisp")).toEqual({ x: 7, y: 1 });
    expect(where(play(near, "left"), "wisp")).toEqual({ x: 6, y: 1 });
  });
});

describe("Kiln Hollow's creatures", () => {
  test("one that is awake finds its way round the walls, unseen, and strikes when it arrives", () => {
    // Straight toward the apprentice is a wall: the way is down and round.
    let state = floorOf(["#######", "#@#...#", "#.#.#.#", "#...#.#", "#######"], {}, [{ type: "wisp", at: [3, 1], with: { awake: true } }]);
    const seen: (Cell | undefined)[] = [];
    for (const dir of ["down", "up", "down", "up"]) {
      state = play(state, dir);
      seen.push(where(state, "wisp"));
    }
    expect(seen).toEqual([
      { x: 3, y: 2 },
      { x: 3, y: 3 },
      { x: 2, y: 3 },
      { x: 1, y: 3 },
    ]);
    expect(state.vars.hp).toBe(12);
    // It has come round: the next step toward it brings them side by side, and it strikes first.
    state = play(state, "down");
    expect([where(state, "hero"), where(state, "wisp"), state.vars.hp]).toEqual([{ x: 1, y: 2 }, { x: 1, y: 3 }, 11]);
    expect(play(state, "down").vars.slain).toBe(1);
  });

  test("walking into one strikes it; it strikes back on its own turns, and a slow one only every other", () => {
    let state = floorOf(["#####", "#@s.#", "#####"]);
    state = play(state, "right");
    expect([all(state, "shardling")[0]!.c.hp, state.vars.hp, state.vars.turn]).toEqual([3, 12, 1]);
    state = play(state, "right");
    expect([all(state, "shardling")[0]!.c.hp, state.vars.hp, state.vars.turn]).toEqual([1, 10, 2]);
    state = play(state, "right");
    expect([all(state, "shardling").length, state.vars.hp, state.vars.slain]).toEqual([0, 10, 1]);
    expect(where(state, "hero"), "a blow is not a step").toEqual({ x: 1, y: 1 });
  });

  test("a wall stops a step and no turn passes; the last blow ends the play", () => {
    const start = floorOf(["####", "#@c#", "####"], { hp: 2 });
    const bumped = dispatch(g, start, move("up"));
    expect([bumped.changed, bumped.sounds]).toEqual([false, ["bump"]]);
    const end = play(start, "right");
    expect([end.vars.hp, end.outcome?.result, end.outcome?.message]).toEqual([0, "lose", "The lamp goes out on floor 1."]);
  });
});

describe("Kiln Hollow's satchel", () => {
  const labels = (state: GameState) => panelsOf(g, state).flatMap((panel) => panel.items.map((item) => item.label));

  test("what is walked over goes into it, and it is shown as a panel of things to use", () => {
    const start = floorOf(["########", "#@!!*k.#", "########"]);
    expect(panelsOf(g, start)).toEqual([]);
    const state = play(start, "right", "right", "right", "right");
    expect(state.vars.bag).toEqual(["tonic", "tonic", "charm", "key"]);
    expect(labels(state)).toEqual(["Tonic ×2", "Ember charm ×1", "Key ×1"]);
    expect(all(state, "tonic").length + all(state, "charm").length + all(state, "key").length).toBe(0);
  });

  test("a tonic mends, and drinking is a turn; unhurt, it is kept", () => {
    const hurt = play(floorOf(["#####", "#@!.#", "#####"], { hp: 3 }), "right");
    const drunk = dispatch(g, hurt, pick(0));
    expect([drunk.state.vars.hp, drunk.state.vars.bag, drunk.state.vars.turn, drunk.sounds]).toEqual([9, [], 2, ["drink"]]);
    const well = play(floorOf(["#####", "#@!.#", "#####"]), "right");
    const kept = dispatch(g, well, pick(0));
    expect([kept.changed, kept.toasts]).toEqual([false, ["You are not hurt."]]);
  });

  test("the ember charm scorches every creature in sight, and is kept while there is none", () => {
    const start = play(floorOf(["#########", "#@*..w.c#", "#########"]), "right");
    expect(labels(start)).toEqual(["Ember charm ×1"]);
    const burnt = dispatch(g, start, pick(0)).state;
    expect([all(burnt, "wisp").length, all(burnt, "crawler")[0]!.c.hp, burnt.vars.bag, burnt.vars.slain]).toEqual([0, 1, [], 1]);
    const alone = play(floorOf(["####", "#@*#", "####"]), "right");
    const kept = dispatch(g, alone, pick(0));
    expect([kept.changed, kept.toasts]).toEqual([false, ["Nothing in sight to scorch."]]);
  });

  test("the hatch is locked until the key is in the satchel", () => {
    const start = floorOf(["#####", "#@>k#", "#####"]);
    const locked = dispatch(g, start, move("right"));
    expect([locked.state.outcome, locked.toasts]).toEqual([null, ["Locked. The key is somewhere on this floor."]]);
    const end = play(locked.state, "right", "left");
    expect(end.outcome).toEqual({ result: "win", message: "Down the hatch, deeper into the hollow." });
  });
});

describe("the bot that plays Kiln Hollow", () => {
  test("goes by what the lamp has shown, so it wins floors it has never been dealt before", () => {
    const lv = levels(g)[0]!;
    for (const seed of [11, 22, 33]) {
      const start = startLevel(g, lv, { seed });
      const inputs = delve(g, start, kilnHollow);
      expect(play(start, ...inputs).outcome?.result, `seed ${seed}`).toBe("win");
    }
  });
});
