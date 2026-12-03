import { describe, expect, test } from "vitest";
import { dispatch, GameScriptError, loadGame, playBest, replay, Session, solve, startLevel, type GameState } from "../src/index.ts";
import { game, gameDoc, gameIds, level, levels } from "./helpers.ts";

const where = (state: GameState, type: string) => state.entities.filter((e) => e.type === type).map((e) => e.c.pos);
const move = (dir: string) => ({ type: "input.move", dir });
const select = (x: number, y: number) => ({ type: "input.select", cell: { x, y } });
const drag = (x: number, y: number, dir: string) => ({ type: "input.drag", cell: { x, y }, dir });

describe("every bundled game", () => {
  test("three games share one engine", () => expect(gameIds.sort()).toEqual(["lantern-keeper", "mosaic-drop", "pebble-pop"]));

  for (const id of gameIds) {
    const g = game(id);
    for (const lv of levels(g)) {
      test(`${id} — "${lv.title}" can be won, and its winning inputs replay to the same win`, () => {
        const start = startLevel(g, lv);
        expect(start.outcome).toBeNull();
        const inputs = g.state.score !== undefined ? playBest(g, start, "score").inputs : solve(g, start).inputs;
        const end = replay(g, lv, inputs);
        expect(end.outcome?.result).toBe("win");
        expect(replay(g, lv, inputs)).toEqual(end);
      });
    }
  }
});

describe("lantern-keeper", () => {
  const g = game("lantern-keeper");

  test("the keeper pushes one lantern, not two, and not through a wall", () => {
    let state = startLevel(g, level(g, ["#######", "#k.oo.#", "#o...._#", "#.._._.#", "#######"]));
    state = dispatch(g, state, move("right")).state;
    expect(where(state, "keeper")).toEqual([{ x: 2, y: 1 }]);
    const blocked = dispatch(g, state, move("right"));
    expect(blocked.changed).toBe(false);
    expect(blocked.sounds).toEqual(["bump"]);
    expect(dispatch(g, state, move("up")).changed).toBe(false);
    expect(state.vars).toEqual({ moves: 1, pushes: 0 });
  });

  test("pushing the last lantern onto its pedestal wins", () => {
    const state = startLevel(g, level(g, ["#####", "#ko_#", "#####"]));
    const result = dispatch(g, state, move("right"));
    expect(result.sounds).toEqual(["light", "step"]);
    expect(result.state.outcome).toEqual({ result: "win", message: "Every lantern is lit." });
    expect(result.state.vars).toEqual({ moves: 1, pushes: 1 });
    expect(state.vars).toEqual({ moves: 0, pushes: 0 });
    expect(dispatch(g, result.state, move("left")).changed).toBe(false);
  });

  test("a level that breaks the game's level checks is refused with the game's own message", () => {
    expect(() => startLevel(g, level(g, ["#####", "#ko.#", "#####"]))).toThrow(/as many pedestals/);
    expect(() => level(g, ["#####", "#kx_#", "#####"])).toThrow(/'x' \(column 3\) is not in the game's legend/);
  });

  test("undo and restart walk the session back", () => {
    const session = new Session(g, level(g, ["######", "#k.o_#", "######"]));
    session.send(move("right"));
    session.send(move("right"));
    expect(session.state.outcome?.result).toBe("win");
    expect(session.send({ type: "input.undo" }).changed).toBe(true);
    expect(session.state.outcome).toBeNull();
    expect(session.log).toHaveLength(1);
    session.send({ type: "input.restart" });
    expect(session.state.vars.moves).toBe(0);
    expect(session.send({ type: "input.undo" }).changed).toBe(false);
  });
});

describe("pebble-pop", () => {
  const g = game("pebble-pop");

  test("a lone pebble cannot be removed; a cluster is, the rest fall and columns close up", () => {
    const state = startLevel(g, level(g, ["GR.", "RBB", "RBG"], { goal: 5 }));
    expect(dispatch(g, state, select(0, 0)).changed).toBe(false);
    const after = dispatch(g, state, select(0, 1)).state;
    expect(after.vars.score).toBe(2);
    expect(after.entities.map((e) => `${String(e.c.color)}@${(e.c.pos as { x: number }).x},${(e.c.pos as { y: number }).y}`).sort()).toEqual([
      "blue@1,1",
      "blue@1,2",
      "blue@2,1",
      "green@0,2",
      "green@2,2",
      "red@1,0",
    ]);
    const end = dispatch(g, after, select(1, 1)).state;
    expect(end.vars.score).toBe(8);
    expect(end.outcome?.result).toBe("win");
    expect(where(end, "pebble")).toEqual([
      { x: 0, y: 2 },
      { x: 1, y: 2 },
      { x: 2, y: 2 },
    ]);
  });

  test("clearing the whole board earns the bonus; falling short of the goal loses", () => {
    expect(dispatch(g, startLevel(g, level(g, ["RR"], { goal: 100 })), select(0, 0)).state).toMatchObject({ vars: { score: 102 }, outcome: { result: "win" } });
    expect(dispatch(g, startLevel(g, level(g, ["RRG"], { goal: 100 })), select(0, 0)).state.outcome?.result).toBe("lose");
  });

  test("a generated board is the same every time", () => {
    const lv = levels(g).find((l) => l.generate)!;
    expect(startLevel(g, lv)).toEqual(startLevel(g, lv));
  });
});

describe("mosaic-drop", () => {
  const g = game("mosaic-drop");

  test("a tile slides, falls, and vanishes with its match; chains resolve in one input", () => {
    const state = startLevel(g, level(g, ["#####", "#ab.#", "###.#", "#.ab#", "#####"]));
    expect(dispatch(g, state, drag(1, 1, "up")).changed).toBe(false);
    expect(dispatch(g, state, drag(1, 1, "right")).changed).toBe(false);
    const after = dispatch(g, state, drag(2, 1, "right"));
    expect(after.sounds).toEqual(["slide", "match"]);
    expect(after.state.entities.filter((e) => e.type === "tile").map((e) => e.c.glaze)).toEqual(["jade", "jade"]);
    const end = dispatch(g, after.state, drag(1, 1, "right")).state;
    expect(where(end, "tile")).toEqual([
      { x: 2, y: 1 },
      { x: 2, y: 3 },
    ]);
  });

  test("with frames on, a chain is reported step by step, each sound on the step it belongs to", () => {
    const state = startLevel(g, level(g, ["#####", "#ab.#", "###.#", "#.ab#", "#####"]));
    const result = dispatch(g, state, drag(2, 1, "right"), { frames: true });
    const tiles = (s: GameState) =>
      s.entities.filter((e) => e.type === "tile").map((e) => `${String(e.c.glaze)[0]}${(e.c.pos as { x: number }).x},${(e.c.pos as { y: number }).y}`);
    expect(result.frames.map((f) => [tiles(f.state).join(" "), f.sounds])).toEqual([
      ["j1,1 c3,1 j2,3 c3,3", ["slide"]],
      ["j1,1 c3,2 j2,3 c3,3", []],
      ["j1,1 j2,3", ["match"]],
    ]);
    expect(result.frames.at(-1)!.state).toEqual(result.state);
    expect(dispatch(g, state, drag(2, 1, "right")).frames).toEqual([]);
  });

  test("tiles that start in the air settle before play begins", () => {
    const state = startLevel(g, level(g, ["#a.b#", "#...#", "#####"]));
    expect(where(state, "tile")).toEqual([
      { x: 1, y: 1 },
      { x: 3, y: 1 },
    ]);
  });
});

describe("the checker", () => {
  const broken = (change: (doc: Record<string, any>) => void) => {
    const doc = structuredClone(gameDoc("lantern-keeper")) as Record<string, any>;
    change(doc);
    try {
      loadGame(doc);
    } catch (error) {
      return (error as GameScriptError).problems;
    }
    return [];
  };

  test("names what is wrong and what is allowed", () => {
    expect(broken((d) => (d.rules[0].do[0] = { teleport: {} }))).toEqual([
      { path: "rules.0.do.0.teleport", message: expect.stringMatching(/unknown action 'teleport' — known actions: .*grid\.step/) },
    ]);
    expect(broken((d) => (d.rules[1].when = "is(event.entity 'keeper')"))[0]).toMatchObject({
      path: "rules.1.when",
      message: expect.stringMatching(/not a valid expression/),
    });
    expect(broken((d) => (d.outcomes[0].when = "tally('lantern') == 0"))[0]?.message).toMatch(/unknown function 'tally'/);
    expect(broken((d) => (d.legend["o"] = "lamp"))).toEqual([{ path: "legend.o", message: expect.stringMatching(/unknown archetype 'lamp'/) }]);
    expect(broken((d) => (d.rules[1].do[0] = { set: { steps: "steps + 1" } }))[0]).toMatchObject({
      path: "rules.1.do.0.set.steps",
      message: expect.stringMatching(/not declared in state/),
    });
    expect(broken((d) => (d.rules[0].do[0]["grid.step"].push = "one"))[0]?.path).toBe("rules.0.do.0.grid.step.push");
    expect(broken((d) => (d.script = "alert(1)"))[0]?.message).toMatch(/Unrecognized key/);
  });

  test("a rule that triggers itself forever is stopped, and the state is left as it was", () => {
    const doc = structuredClone(gameDoc("lantern-keeper")) as Record<string, any>;
    doc.rules.push({ on: "grid.moved", do: [{ emit: "grid.moved" }] });
    const g = loadGame(doc);
    const state = startLevel(g, level(g, ["######", "#k.o_#", "######"]));
    const result = dispatch(g, state, move("right"));
    expect(result.error).toMatch(/more than the allowed number of actions/);
    expect(result.state).toBe(state);
  });
});
