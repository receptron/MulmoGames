// Scuttle Cove: two crabs steered at the same time, each by a pad of its own (`controls.pads`), or one crab against
// a rival the script plays. Everything here goes through `dispatch`; a tick carries both players' directions.
import { describe, expect, test } from "vitest";
import { buttonsOf, dispatch, hudValues, inputsFor, padsOf, startLevel, type GameEvent, type GameState } from "../src/index.ts";
import { game, level, levels } from "./helpers.ts";

const g = game("scuttle-cove");
const open = ["b....", ".....", ".....", ".....", "....a"];
const tick = (one: string | null = null, two: string | null = null): GameEvent => ({ type: "tick", dir: null, dirs: { one, two } });
const press = (name: string): GameEvent => ({ type: "input.button", name });
const crab = (state: GameState, side: number) => state.entities.find((e) => e.type === "crab" && e.c.side === side)!;
const at = (state: GameState, side: number) => crab(state, side).c.pos as { x: number; y: number };
const pearl = (state: GameState) => state.entities.find((e) => e.type === "pearl")!.c.pos as { x: number; y: number };
const play = (state: GameState, ...inputs: GameEvent[]) => inputs.reduce((now, input) => dispatch(g, now, input).state, state);
/** The same state with the pearl somewhere else: where the tide leaves it is drawn from the seed, and a test wants it in one place. */
const pearlAt = (state: GameState, x: number, y: number): GameState => {
  const copy = structuredClone(state);
  copy.entities.find((e) => e.type === "pearl")!.c.pos = { x, y };
  return copy;
};
/** A game for two: the button that hands the teal crab to a second player has been pressed. */
const forTwo = (map: string[], vars?: Record<string, number>) => play(startLevel(g, level(g, map, vars)), press("mode"));

describe("scuttle-cove", () => {
  test("one tick moves both crabs, each by its own pad; a pad that holds nothing moves nothing", () => {
    const start = pearlAt(forTwo(open), 2, 2);
    const both = play(start, tick("up", "down"));
    expect([at(both, 1), at(both, 2)]).toEqual([
      { x: 4, y: 3 },
      { x: 0, y: 1 },
    ]);
    expect(both.vars).toMatchObject({ steps1: 1, steps2: 1, together: 1 });
    const one = play(both, tick("left", null));
    expect([at(one, 1), at(one, 2)]).toEqual([
      { x: 3, y: 3 },
      { x: 0, y: 1 },
    ]);
    expect(one.vars).toMatchObject({ steps1: 2, steps2: 1, together: 1 });
    // A tick that says nothing of the pads is a tick in which nobody steers.
    const none = play(one, { type: "tick" });
    expect([at(none, 1), at(none, 2), none.vars.t]).toEqual([{ x: 3, y: 3 }, { x: 0, y: 1 }, 3]);
  });

  test("against the rival the far pad and its button are not there, and steer nothing; the rival finds the pearl by itself", () => {
    const start = startLevel(g, level(g, open, { skill: 100 }));
    expect(padsOf(g, start)).toEqual(["one"]);
    expect(buttonsOf(g, start).map((button) => button.name)).toEqual(["dash1", "mode"]);
    expect(dispatch(g, start, press("dash2")).changed).toBe(false);
    expect(inputsFor(g, start).filter((input) => input.type === "tick")).toHaveLength(5);
    const far = (state: GameState) => Math.abs(at(state, 2).x - pearl(state).x) + Math.abs(at(state, 2).y - pearl(state).y);
    const put = pearlAt(start, 4, 0);
    // Held against the way to the pearl, the far pad changes nothing: the rival walks (or dashes) toward it.
    const after = play(put, tick(null, "down"));
    expect(far(after)).toBeLessThan(far(put));
    expect(at(after, 2).y).toBe(0);
    // A rival of no skill never moves at all.
    const idle = startLevel(g, level(g, open, { skill: 0 }));
    expect(at(play(idle, ...Array.from({ length: 30 }, () => tick())), 2)).toEqual({ x: 0, y: 0 });
    // For two, both pads are there and every pair of directions is an input.
    const two = forTwo(open);
    expect(padsOf(g, two)).toEqual(["one", "two"]);
    expect(inputsFor(g, two).filter((input) => input.type === "tick")).toHaveLength(25);
  });

  test("the first crab onto the pearl scores, and the tide leaves the next one about as far from both", () => {
    const start = pearlAt(forTwo(open), 4, 3);
    const taken = dispatch(g, start, tick("up", null));
    expect(taken.state.vars).toMatchObject({ p1: 1, p2: 0 });
    expect(taken.sounds).toEqual(["take1", "wash"]);
    expect(taken.pops.map((pop) => pop.text)).toEqual(["1"]);
    const next = pearl(taken.state);
    const far = (side: number) => Math.abs(at(taken.state, side).x - next.x) + Math.abs(at(taken.state, side).y - next.y);
    expect(Math.abs(far(1) - far(2))).toBeLessThanOrEqual(1);
    expect(far(1)).toBeGreaterThanOrEqual(3);
    // The button that changes who plays teal is gone once a pearl is taken.
    expect(buttonsOf(g, start).map((button) => button.name)).toContain("mode");
    expect(buttonsOf(g, taken.state).map((button) => button.name)).not.toContain("mode");
  });

  test("crabs and rocks are in the way; who steps first changes with every tick, so a tie goes to each side in turn", () => {
    const beside = forTwo(["ba..", "...#"]);
    const blocked = play(pearlAt(beside, 0, 1), tick("left", "right"));
    expect([at(blocked, 1), at(blocked, 2)]).toEqual([
      { x: 1, y: 0 },
      { x: 0, y: 0 },
    ]);
    expect(blocked.vars).toMatchObject({ steps1: 0, steps2: 0 });
    // Coral faces the way it tried to go all the same.
    expect(crab(blocked, 1).c.facing).toBe("left");
    // Both two steps from the pearl: on an even tick coral steps first, on an odd one teal.
    const row = pearlAt(forTwo(["b...a"]), 2, 0);
    expect(play(row, tick("left", "right"), tick("left", "right")).vars).toMatchObject({ t: 2, p1: 1, p2: 0 });
    expect(play(row, tick(), tick("left", "right"), tick("left", "right")).vars).toMatchObject({ t: 3, p1: 0, p2: 1 });
  });

  test("a dash is three cells the way the crab faces, takes a pearl on the way, and then needs eighteen ticks", () => {
    const start = pearlAt(forTwo(open), 2, 2);
    const dashed = dispatch(g, start, press("dash1"));
    expect(at(dashed.state, 1)).toEqual({ x: 4, y: 1 });
    expect(crab(dashed.state, 1).c.cool).toBe(18);
    expect(dashed.sounds).toEqual(["dash"]);
    expect(dispatch(g, dashed.state, press("dash1")).changed).toBe(false);
    const rested = play(dashed.state, ...Array.from({ length: 18 }, () => tick()));
    expect(crab(rested, 1).c.cool).toBe(0);
    // The edge of the flat stops it after one cell.
    expect(at(play(rested, press("dash1")), 1)).toEqual({ x: 4, y: 0 });
    // Teal's own button dashes teal, down the way it faces.
    expect(at(play(start, press("dash2")), 2)).toEqual({ x: 0, y: 3 });
    const through = play(pearlAt(start, 4, 2), press("dash1"));
    expect(through.vars).toMatchObject({ p1: 1 });
    expect(at(through, 1)).toEqual({ x: 4, y: 1 });
  });

  test("for two, a match ends in a question: a rematch keeps the game for two, leaving it ends the play and names the winner", () => {
    const start = pearlAt(forTwo(open, { goal: 1 }), 0, 1);
    const won = play(start, tick(null, "down"));
    expect(won.outcome).toBeNull();
    expect(won.messages[0]).toMatchObject({ text: "Teal takes the cove, 1–0." });
    expect(dispatch(g, won, tick("up", "down")).changed).toBe(false);
    const again = play(won, { type: "input.choose", index: 0 });
    expect(again.vars).toMatchObject({ p1: 0, p2: 0, rival: false });
    expect([at(again, 1), at(again, 2), again.entities.filter((e) => e.type === "pearl").length]).toEqual([{ x: 4, y: 4 }, { x: 0, y: 0 }, 1]);
    const left = play(pearlAt(again, 4, 3), tick("up", null), { type: "input.choose", index: 1 });
    expect(left.outcome).toEqual({ result: "end", message: "Coral takes the cove, 1–0." });
  });

  test("against the rival the play is won or lost, and both scores are read out at their own ends", () => {
    const start = pearlAt(startLevel(g, level(g, open, { goal: 1, skill: 0 })), 4, 3);
    expect(play(start, tick("up")).outcome).toEqual({ result: "win", message: "The cove is yours, 1–0." });
    const keen = startLevel(g, level(g, open, { goal: 1, skill: 100 }));
    const lost = play(keen, ...Array.from({ length: 40 }, () => tick()));
    expect(lost.outcome).toEqual({ result: "lose", message: "The rival keeps the cove, 1–0." });
    expect(hudValues(g, keen).map((item) => [item.label, item.value, item.place, item.turned === true])).toEqual([
      ["Rival", "0/1", "top-right", false],
      ["Coral", "0/1", "bottom-left", false],
    ]);
    // For two, the far read-out is turned to face the player who sits there.
    expect(hudValues(g, forTwo(open)).map((item) => [item.label, item.value, item.place, item.turned === true])[0]).toEqual(["Teal", "0/5", "top-right", true]);
  });

  test("the rival gets better from level to level, and every bundled cove starts against it", () => {
    const starts = levels(g).map((lv) => startLevel(g, lv));
    const skills = starts.map((start) => Number(start.vars.skill));
    expect(skills).toEqual([...skills].sort((a, b) => a - b));
    expect(new Set(skills).size).toBe(skills.length);
    expect(starts.every((start) => start.vars.rival === true && start.vars.goal === 5)).toBe(true);
  });
});
