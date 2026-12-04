// The physics kit, tested through a game that uses all of it. Numbers are checked against what
// the formulas of motion give, within the error of stepping 30 times a second.
import { describe, expect, test } from "vitest";
import { dispatch, startLevel, type Entity, type GameEvent, type GameState } from "../src/index.ts";
import { game, level } from "./helpers.ts";

const g = game("juniper-hop");
const GRAVITY = 36;
const JUMP = 15.5;
const RUN = 5.6;

const tick = (dir: string | null = null, held: string[] = []): GameEvent => ({
  type: "tick",
  dir,
  buttons: Object.fromEntries(held.map((name) => [name, true])),
});
const press: GameEvent = { type: "input.button", name: "jump" };
const one = (state: GameState, type: string) => state.entities.find((e) => e.type === type)!;
const at = (entity: Entity) => entity.c.pos as { x: number; y: number };
const play = (state: GameState, inputs: GameEvent[]) => inputs.reduce((s, input) => dispatch(g, s, input).state, state);
const times = (n: number, input: GameEvent) => Array.from({ length: n }, () => input);
/** A room with the bottom row as floor, so the hare stands on y = height - 2. */
const room = (...rows: string[]) => startLevel(g, level(g, [...rows, "#".repeat(rows[0]!.length)]));
/** Plays one input over and over until something holds; a level that never gets there fails the test instead of hanging. */
function until(state: GameState, input: GameEvent, done: (state: GameState) => boolean): GameState {
  for (let i = 0; i < 300 && !done(state); i++) state = dispatch(g, state, input).state;
  expect(done(state), "the awaited moment never came").toBe(true);
  return state;
}
/** The highest point the hare reaches over the following ticks. */
function peak(state: GameState, input: GameEvent, ticks = 40): number {
  let top = at(one(state, "hare")).y;
  for (let i = 0; i < ticks; i++) {
    state = dispatch(g, state, input).state;
    top = Math.min(top, at(one(state, "hare")).y);
  }
  return top;
}

describe("physics: falling and landing", () => {
  test("a body falls faster and faster, lands on the floor and stays there", () => {
    let state = room("h....D", "......", "......", "......", "......", "......");
    const ys: number[] = [];
    for (let i = 0; i < 6; i++) {
      state = dispatch(g, state, tick()).state;
      ys.push(at(one(state, "hare")).y);
    }
    // Speed grows by gravity / 30 every tick, so each step is longer than the one before.
    const steps = ys.map((y, i) => y - (ys[i - 1] ?? 0));
    steps.slice(1).forEach((step, i) => expect(step).toBeGreaterThan(steps[i]!));
    expect(ys[5]).toBeCloseTo((GRAVITY / 2) * (6 / 30) ** 2, 0);
    expect(one(state, "hare").c.grounded).toBe(false);
    state = play(state, times(30, tick()));
    expect(one(state, "hare").c).toMatchObject({ pos: { x: 0, y: 5 }, vel: { x: 0, y: 0 }, grounded: true, air: 0 });
  });

  test("however fast it falls, it does not pass through a floor one cell thick", () => {
    const rows = ["h..D", ...Array.from({ length: 24 }, () => "....")];
    let state = room(...rows);
    state = play(state, times(60, tick()));
    expect(at(one(state, "hare")).y).toBe(24);
  });

  test("the sides of the map stop it; the bottom does not", () => {
    let state = room("....", "h..D");
    state = play(state, times(30, tick("left")));
    expect(at(one(state, "hare")).x).toBeCloseTo(-0.19, 2); // its box is 0.62 wide, centred in its cell
    state = startLevel(g, level(g, ["h..D", "...."]));
    expect(play(state, times(40, tick())).outcome).toEqual({ result: "lose", message: "Down the pit." });
  });
});

describe("physics: what a script cannot break", () => {
  const withBody = (state: GameState, type: string, c: Record<string, unknown>): GameState => ({
    ...state,
    entities: state.entities.map((e) => (e.type === type ? { ...e, c: { ...e.c, ...c } } : e)),
  });

  test("a body that lands part-way through a tick is on the ground at the end of it", () => {
    // A tenth of a cell above the floor and falling fast: it lands in the first of several sub-steps.
    let state = room("...", "h.D");
    state = withBody(state, "hare", { pos: { x: 0, y: 0.9 }, vel: { x: 0, y: 20 } });
    state = dispatch(g, state, tick()).state;
    expect(one(state, "hare").c).toMatchObject({ pos: { x: 0, y: 1 }, grounded: true, air: 0 });
  });

  test("an absurd speed is capped: the step still ends, and the body is still inside the map", () => {
    let state = room("h.......D");
    state = withBody(state, "hare", { vel: { x: 1e12, y: 0 } });
    const started = performance.now();
    state = dispatch(g, state, tick()).state;
    expect(performance.now() - started).toBeLessThan(500);
    expect(at(one(state, "hare")).x).toBeLessThan(8.2);
    state = dispatch(g, withBody(state, "hare", { vel: { x: 0 / 0, y: 1 / 0 } }), tick()).state;
    expect(Number.isFinite(at(one(state, "hare")).y)).toBe(true);
  });

  test("a fast body does not pass through another: it meets it, and the meeting is reported", () => {
    let state = room("h.L.....D");
    state = withBody(state, "hare", { vel: { x: 50, y: 0 }, drive: 50 });
    state = dispatch(g, state, tick()).state;
    expect(at(one(state, "hare")).x).toBeLessThan(at(one(state, "log")).x);
    expect((one(state, "log").c.vel as { x: number }).x).toBeGreaterThan(5);
  });
});

describe("physics: running", () => {
  test("the motor brings it up to speed and back to rest, not in one step", () => {
    let state = room("............", "h..........D");
    state = dispatch(g, state, tick("right")).state;
    const first = (one(state, "hare").c.vel as { x: number }).x;
    expect(first).toBeGreaterThan(0);
    expect(first).toBeLessThan(RUN);
    state = play(state, times(10, tick("right")));
    expect((one(state, "hare").c.vel as { x: number }).x).toBeCloseTo(RUN, 3);
    state = dispatch(g, state, tick()).state;
    expect((one(state, "hare").c.vel as { x: number }).x).toBeLessThan(RUN);
    state = play(state, times(10, tick()));
    expect((one(state, "hare").c.vel as { x: number }).x).toBe(0);
  });
});

describe("physics: jumping", () => {
  const start = () => play(room("...", "...", "...", "...", "...", "...", "h.D"), [tick()]);

  test("holding the button gives the full height the formula gives; a tap gives a short hop", () => {
    const high = 6 - peak(dispatch(g, start(), press).state, tick(null, ["jump"]));
    expect(high).toBeGreaterThan((JUMP * JUMP) / (2 * GRAVITY) - 0.35);
    expect(high).toBeLessThan((JUMP * JUMP) / (2 * GRAVITY));
    const hop = 6 - peak(dispatch(g, start(), press).state, tick());
    expect(hop).toBeGreaterThan(0.5);
    expect(hop).toBeLessThan(high / 2);
  });

  test("no second jump in the air", () => {
    let state = play(start(), [press, ...times(8, tick(null, ["jump"]))]);
    const rising = (one(state, "hare").c.vel as { y: number }).y;
    state = play(state, [press, tick(null, ["jump"])]);
    expect((one(state, "hare").c.vel as { y: number }).y).toBeGreaterThan(rising);
  });

  test("a press just before landing still jumps (it is remembered for a few ticks)", () => {
    let state = play(start(), [press, ...times(2, tick())]);
    state = until(state, tick(), (s) => at(one(s, "hare")).y >= 5.75);
    expect(one(state, "hare").c.grounded).toBe(false);
    expect(peak(dispatch(g, state, press).state, tick(null, ["jump"]))).toBeLessThan(4);
  });

  test("a press just after running off a ledge still jumps", () => {
    let state = room("......D", "h......", "==.....", ".......", ".......", ".......");
    state = until(state, tick(), (s) => one(s, "hare").c.grounded === true);
    state = until(state, tick("right"), (s) => one(s, "hare").c.grounded !== true);
    state = dispatch(g, state, tick("right")).state;
    expect(one(state, "hare").c.air).toBe(2);
    expect(peak(dispatch(g, state, press).state, tick("right", ["jump"]), 12)).toBeLessThan(0);
  });
});

describe("physics: what bodies stand on and run into", () => {
  test("a one-way branch lets a jump through from below and holds the hare from above", () => {
    let state = room(".....", ".....", ".....", "---..", ".....", "h...D");
    state = play(state, [press, ...times(40, tick(null, ["jump"]))]);
    expect(one(state, "hare").c).toMatchObject({ pos: { x: 0, y: 2 }, grounded: true });
  });

  test("a raft carries whoever stands on it, there and back", () => {
    let state = room("h.......D", "~........", ".........");
    state = play(state, times(8, tick()));
    expect(one(state, "hare").c.standing).toBe(one(state, "raft").id);
    // The raft had already set off while the hare was coming down; from here on they keep their distance.
    const apart = at(one(state, "raft")).x - at(one(state, "hare")).x;
    const xs = [];
    for (let i = 0; i < 130; i++) {
      state = dispatch(g, state, tick()).state;
      xs.push(at(one(state, "raft")).x);
      expect(at(one(state, "raft")).x - at(one(state, "hare")).x).toBeCloseTo(apart, 3);
    }
    expect(Math.max(...xs)).toBeGreaterThan(3.9);
    expect(xs.at(-1)).toBeLessThan(3);
  });

  test("a log is pushed, slower than a free run because it is heavier; a wall stops both", () => {
    let state = room(".........", "h.L...=.D");
    state = play(state, times(30, tick("right")));
    const [hare, log] = [one(state, "hare"), one(state, "log")];
    expect(at(log).x).toBeGreaterThan(2.5);
    expect((log.c.vel as { x: number }).x).toBeGreaterThan(1);
    expect(at(hare).x).toBeLessThan(at(log).x - 0.7);
    expect((hare.c.vel as { x: number }).x).toBeLessThan(RUN);
    state = play(state, times(60, tick("right")));
    expect(at(one(state, "log")).x).toBeCloseTo(5.02, 2); // its box is 0.96 wide, against the ledge at 6
    expect(at(one(state, "hare")).x).toBeCloseTo(4.23, 2); // and the hare's 0.62, against the log
    // Let go, and the ground brings the log to rest.
    state = play(state, times(20, tick()));
    expect(one(state, "log").c.vel).toEqual({ x: 0, y: 0 });
  });

  test("the hare can stand on a log", () => {
    let state = room("h....", "L...D");
    state = play(state, times(20, tick()));
    expect(one(state, "hare").c.grounded).toBe(true);
    expect(at(one(state, "hare")).y).toBeCloseTo(0.04, 2);
  });

  test("landing on a grub squashes it and bounces; meeting one from the side ends the run", () => {
    let state = room("h....", ".....", "g...D");
    state = play(state, times(12, tick()));
    expect(state.entities.some((e) => e.type === "grub")).toBe(false);
    expect(state.vars.squashed).toBe(1);
    expect((one(state, "hare").c.vel as { y: number }).y).toBeLessThan(0);
    state = room(".....", "h.g.D");
    expect(play(state, times(30, tick("right"))).outcome?.message).toBe("A grub bumped you off your feet.");
  });

  test("a grub turns round at a wall", () => {
    let state = room("h...", "=g.D");
    state = play(state, times(30, tick()));
    expect(one(state, "grub").c).toMatchObject({ drive: 1.4, facing: "right" });
  });

  test("a log stops a grub: both have a mass, so neither passes through the other", () => {
    let state = room("h.....", "=.L.gD");
    state = play(state, times(60, tick()));
    const [log, grub] = [one(state, "log"), one(state, "grub")];
    expect(at(grub).x).toBeGreaterThan(at(log).x + 0.8);
    expect(grub.c).toMatchObject({ drive: 1.4, facing: "right" });
  });

  test("a puffball throws the hare higher than a jump", () => {
    const state = room(...Array.from({ length: 9 }, () => "..."), "h.D", "P..");
    expect(11 - peak(state, tick(), 50)).toBeGreaterThan(5.5);
  });
});
