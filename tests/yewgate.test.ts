// Yewgate: a maze walked from inside. The simulation is a place and a facing on a plain grid; the camera stands at
// the walker's eyes and looks along the facing, and the map is the same state seen from above.
import { describe, expect, test } from "vitest";
import { cameraOf, dispatch, hudValues, resolveView, Session, startLevel, type GameState } from "../src/index.ts";
import { game, level, levels } from "./helpers.ts";
import { walkMaze } from "./bots-yewgate.ts";

const g = game("yewgate");
const move = (dir: string) => ({ type: "input.move", dir });
const [forward, back, left, right] = [move("up"), move("down"), move("left"), move("right")];
const walker = (state: GameState) => state.entities.find((e) => e.type === "walker")!;
const at = (state: GameState) => walker(state).c.pos;
const play = (state: GameState, ...inputs: { type: string; dir: string }[]) => inputs.reduce((s, input) => dispatch(g, s, input).state, state);
const count = (state: GameState, type: string) => state.entities.filter((e) => e.type === type).length;
const readOut = (state: GameState, label: string) => hudValues(g, state).find((item) => item.label === label)?.value;

describe("yewgate", () => {
  test("Left and Right turn a quarter where the walker stands; the camera looks along the facing", () => {
    const start = startLevel(g, level(g, ["#####", "#.@.#", "#...E", "#####"], { face: 3 }));
    expect(walker(start).c.facing).toBe(3);
    expect(readOut(start, "Facing")).toBe("North");
    expect(cameraOf(g, start).heading).toBeCloseTo((3 * Math.PI) / 2, 6);
    const turned = dispatch(g, start, right);
    expect(turned.changed).toBe(true);
    expect(at(turned.state)).toEqual(at(start));
    expect(walker(turned.state).c.facing).toBe(0);
    expect(cameraOf(g, turned.state).heading).toBe(0);
    expect(readOut(turned.state, "Facing")).toBe("East");
    // Four quarters the other way come round again.
    expect(walker(play(start, left, left, left, left)).c.facing).toBe(3);
    expect(walker(play(start, left)).c.facing).toBe(2);
  });

  test("Up steps the way the walker faces and Down steps back; a hedge stops both and costs nothing", () => {
    const start = startLevel(g, level(g, ["#####", "#.@.#", "#...E", "#####"], { face: 0 }));
    expect(at(play(start, forward))).toEqual({ x: 3, y: 1 });
    expect(at(play(start, back))).toEqual({ x: 1, y: 1 });
    expect(at(play(start, right, forward))).toEqual({ x: 2, y: 2 });
    expect(play(start, forward, back, back).vars.steps).toBe(3);
    const bumped = dispatch(g, play(start, forward), forward);
    expect(bumped.changed).toBe(false);
    expect(bumped.sounds).toEqual(["bump"]);
  });

  test("an iron gate stays shut without a brass key, and one key opens one gate", () => {
    const start = startLevel(g, level(g, ["#######", "#k@DDE#", "#######"], { face: 0 }));
    const refused = dispatch(g, start, forward);
    expect(refused.changed).toBe(false);
    expect(refused.toasts).toEqual(["An iron gate. A brass key would open it."]);
    const keyed = play(start, back);
    expect(keyed.vars.keys).toBe(1);
    expect(count(keyed, "key")).toBe(0);
    // Back at the gate: the first step forward opens it, the second walks through.
    const opened = play(keyed, forward, forward);
    expect(count(opened, "gate")).toBe(1);
    expect(opened.vars.keys).toBe(0);
    expect(at(opened)).toEqual({ x: 2, y: 1 });
    expect(at(play(opened, forward))).toEqual({ x: 3, y: 1 });
    expect(dispatch(g, play(opened, forward), forward).changed, "the second gate wants a key of its own").toBe(false);
  });

  test("a lever is pulled by walking into it: raised trellises drop and dropped ones rise", () => {
    const start = startLevel(g, level(g, ["######", "#L@TtE", "######"], { face: 2 }));
    const solid = (state: GameState) => state.entities.filter((e) => e.type === "trellis").map((e) => e.c.solid);
    expect(solid(start)).toEqual([true, false]);
    expect(dispatch(g, start, back).changed, "a raised trellis is a wall").toBe(false);
    const pulled = dispatch(g, start, forward);
    expect(pulled.sounds).toEqual(["lever"]);
    expect(at(pulled.state)).toEqual(at(start));
    expect(solid(pulled.state)).toEqual([false, true]);
    expect(at(play(pulled.state, back))).toEqual({ x: 3, y: 1 });
    expect(dispatch(g, play(pulled.state, back), back).changed, "the other trellis has risen").toBe(false);
    expect(solid(play(pulled.state, forward))).toEqual([true, false]);
  });

  test("the moonbeam lets the walker out only once every moonflower is picked", () => {
    const start = startLevel(g, level(g, ["#####", "#f@E#", "#####"], { face: 0 }));
    expect(readOut(start, "Moonflowers")).toBe("0 / 1");
    const early = dispatch(g, start, forward);
    expect(early.state.outcome).toBeNull();
    expect(early.toasts).toEqual(["The moonflowers first: 1 still to pick."]);
    const picked = play(early.state, back, back);
    expect(readOut(picked, "Moonflowers")).toBe("1 / 1");
    expect(play(picked, forward, forward).outcome).toMatchObject({ result: "win", message: "Out through the moonlit gap in 5 steps." });
  });

  test("a peacock takes a step for each turn or step, turns round at a hedge, and catches whoever shares its square", () => {
    const start = startLevel(g, level(g, ["#######", "#P...E#", "###.###", "###@###", "#######"], { face: 3 }));
    const bird = (state: GameState) => (state.entities.find((e) => e.type === "peacock")!.c.pos as { x: number }).x;
    // Turning on the spot is time too: right to the far end, and back.
    const seen = [start];
    for (let i = 0; i < 8; i++) seen.push(play(seen.at(-1)!, i % 2 ? left : right));
    expect(seen.map(bird)).toEqual([1, 2, 3, 4, 5, 4, 3, 2, 1]);
    const waited = seen.at(-1)!;
    expect(walker(waited).c.facing).toBe(3);
    // Two steps now reach the walk as the bird, two steps on, arrives at the same square.
    expect(play(waited, forward).outcome).toBeNull();
    const caught = dispatch(g, play(waited, forward), forward);
    expect(caught.sounds).toContain("shriek");
    expect(caught.state.outcome?.result).toBe("lose");
    // Two turns later the bird has gone by: the walker comes out behind it — and is caught walking into its back.
    const behind = play(waited, left, right, forward, forward);
    expect(behind.outcome).toBeNull();
    expect([at(behind), bird(behind)]).toEqual([{ x: 3, y: 1 }, 5]);
    expect(play(behind, right, forward).outcome?.result).toBe("lose");
  });

  test("the map is the same state from above: only what the walker has stood beside is drawn, and trodden paths are marked", () => {
    const session = new Session(g, levels(g)[1]!);
    const shown = (state: GameState, type: string) => state.entities.filter((e) => e.type === type && resolveView(g, state, e).opacity > 0).length;
    const start = session.state;
    expect(cameraOf(g, start).above).toBeUndefined();
    // On foot everything is drawn: the eyes see what is in front of them.
    expect(shown(start, "hedge")).toBe(count(start, "hedge"));
    expect(resolveView(g, start, walker(start)).opacity, "the walker lies under its own eyes").toBe(0);
    expect(session.send({ type: "input.button", name: "map" }).changed).toBe(true);
    expect(cameraOf(g, session.state)).toMatchObject({ above: true });
    expect(resolveView(g, session.state, walker(session.state))).toMatchObject({ opacity: 1, text: { value: "▼" } });
    // From the corner the walker has seen the squares round it: six of hedge, and three of path with its own.
    expect(shown(session.state, "hedge")).toBe(6);
    expect(shown(session.state, "path")).toBe(3);
    session.send(forward);
    session.send(forward);
    expect(shown(session.state, "hedge")).toBe(10);
    expect(session.state.entities.filter((e) => e.c.trod === true).map((e) => e.c.pos)).toEqual([
      { x: 1, y: 1 },
      { x: 1, y: 2 },
      { x: 1, y: 3 },
    ]);
    // Undo takes the step back, and what it showed with it; the map stays open only if it was.
    session.send({ type: "input.undo" });
    expect(at(session.state)).toEqual({ x: 1, y: 2 });
    expect(shown(session.state, "hedge")).toBe(8);
  });

  test("the fourth maze cannot be left without pulling its lever twice", () => {
    const start = startLevel(g, levels(g)[3]!);
    const inputs = walkMaze(g, start, { components: ["seen", "trod"], vars: ["mapOpen"], toward: "flowers" });
    let state = start;
    let pulls = 0;
    for (const input of inputs) {
      const result = dispatch(g, state, input);
      pulls += result.sounds.filter((sound) => sound === "lever").length;
      state = result.state;
    }
    expect(state.outcome?.result).toBe("win");
    expect(state.vars).toMatchObject({ flowers: 3, keys: 0, caught: false });
    expect(count(state, "gate")).toBe(0);
    // The first pull opens the way to the second key and shuts the way south; the second opens the south again.
    expect(pulls).toBe(2);
    expect(state.entities.find((e) => e.type === "lever")!.c.pulled).toBe(false);
  });
});
