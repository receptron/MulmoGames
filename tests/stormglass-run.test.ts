// Stormglass Run: a view that climbs a long course by itself, things that sleep until it reaches them, and shots,
// sparks and pick-ups made and gone again by the hundred — all moved by the script's own arithmetic on a clock.
import { describe, expect, test } from "vitest";
import { bestOf, dispatch, hudValues, loadLevel, startLevel, type DispatchResult, type Entity, type GameEvent, type GameState } from "../src/index.ts";
import { game } from "./helpers.ts";

const g = game("stormglass-run");
const E = "...........";
const gap = (n: number): string[] => Array.from({ length: n }, () => E);
/**
 * A sky: the front far above, asleep; then `rows`, the last of them `clear` + 1 rows over the skiff. The view is 15 rows
 * and starts with the skiff on its row 12, so with `clear` 6 the last of `rows` is on row 5 of the picture.
 */
const sky = (rows: string[], vars: Record<string, unknown> = {}, clear = 6): GameState =>
  startLevel(
    g,
    loadLevel(g, {
      format: "mulmogamescript-level/0",
      game: g.id,
      title: "test",
      map: [E, E, ".....F.....", ...gap(24), ...rows, ...gap(clear), ".....@.....", E, E],
      vars,
    }),
  );
const tick = (dirs: string[] = [], fire = false, more: Record<string, unknown> = {}): GameEvent => ({
  type: "tick",
  dir: dirs.at(-1) ?? null,
  held: dirs,
  buttons: fire ? { fire: true } : {},
  ...more,
});
const send = (state: GameState, input: GameEvent): DispatchResult => {
  const result = dispatch(g, state, input);
  expect(result.error).toBeUndefined();
  return result;
};
const run = (state: GameState, n: number, input: GameEvent = tick()): GameState => {
  for (let i = 0; i < n; i++) state = send(state, input).state;
  return state;
};
const of = (state: GameState, type: string): Entity[] => state.entities.filter((e) => e.type === type);
const at = (entity: Entity) => entity.c.pos as { x: number; y: number };
const skiff = (state: GameState) => at(of(state, "skiff")[0]!);
const top = (state: GameState) => Number(state.vars.top);
/** Where on the picture something is: its row counted from the top of the view. */
const row = (state: GameState, entity: Entity) => at(entity).y - top(state);
const readout = (state: GameState, label: string) => hudValues(g, state).find((item) => item.label === label)?.value;

describe("stormglass-run: a view that climbs by itself", () => {
  test("each tick the view climbs, the camera's eye with it, and the skiff is carried along: it keeps its place in the picture", () => {
    const start = sky([]);
    const height = start.height;
    expect(top(start)).toBe(height - 15);
    // The camera follows an entity nothing draws, which the script keeps in the middle of what is to be seen.
    expect(g.camera).toEqual({ follow: "eye", view: { width: 11, height: 15 } });
    expect(of(start, "eye").map(at)).toEqual([{ x: 5, y: height - 8 }]);
    expect(skiff(start)).toEqual({ x: 5, y: height - 3 });
    const later = run(start, 50);
    expect(top(later)).toBeCloseTo(height - 15 - 50 * 0.06, 9);
    expect(at(of(later, "eye")[0]!).y).toBeCloseTo(top(later) + 7, 9);
    expect(skiff(later).y - top(later)).toBeCloseTo(12, 9);
  });

  test("the climb ends at the top of the sky, where the front is", () => {
    const start = sky([], { pace: 0.2 });
    const end = run(start, Math.ceil((start.height - 15) / 0.2) + 5);
    expect(top(end)).toBe(0);
    expect(at(of(end, "eye")[0]!).y).toBe(7);
    // The front has come into the picture and holds its row there; its strength is now read out.
    expect(readout(end, "Front")).toBe("60");
    expect(readout(start, "Front")).toBeUndefined();
  });

  test("what lies ahead sleeps until the view reaches it, then moves", () => {
    // A gust thirteen rows above row 5 of the picture: eight rows out of sight.
    const start = sky(["..g........", ...gap(13)]);
    const gust = () => of(state, "foe").find((f) => f.c.kind === "gust")!;
    let state = start;
    const from = at(gust());
    expect(row(state, gust())).toBe(-8);
    state = run(state, 100);
    // The view has climbed six rows toward it; it has not stirred.
    expect(at(gust())).toEqual(from);
    expect(gust().c.t).toBe(0);
    // Within a row and a half of the top it wakes, and drifts down.
    state = run(state, 20);
    expect(gust().c.t).toBeGreaterThan(0);
    expect(at(gust()).y).toBeGreaterThan(from.y);
    // Past the bottom of the picture it is gone.
    state = run(state, 200);
    expect(of(state, "foe").map((f) => f.c.kind)).toEqual(["front"]);
  });
});

describe("stormglass-run: steering", () => {
  test("held directions move the skiff a part of a cell each tick — two at once on the diagonal — and the picture's edges hold it", () => {
    const start = sky([]);
    const left = run(start, 5, tick(["left"]));
    expect(skiff(left).x).toBeCloseTo(4, 9);
    expect(row(left, of(left, "skiff")[0]!)).toBeCloseTo(12, 9);
    const diagonal = run(start, 5, tick(["right", "up"]));
    expect(skiff(diagonal).x).toBeCloseTo(6, 9);
    expect(row(diagonal, of(diagonal, "skiff")[0]!)).toBeCloseTo(11, 9);
    // A tick that carries only `dir` (a bot's, the solver's) steers too.
    expect(skiff(run(start, 5, { type: "tick", dir: "left" })).x).toBeCloseTo(4, 9);
    const corner = run(start, 60, tick(["left", "down"]));
    expect(skiff(corner).x).toBe(0);
    expect(row(corner, of(corner, "skiff")[0]!)).toBeCloseTo(13.5, 9);
    const high = run(start, 80, tick(["up"]));
    expect(row(high, of(high, "skiff")[0]!)).toBeCloseTo(0.5, 9);
  });

  test("a finger held down carries the skiff by as much as it moves, wherever on the picture it is, and fires", () => {
    let state = sky([]);
    // The pointer is given in the units of the map; the view climbs under a finger that is still.
    const finger = (x: number, rowOnScreen: number) => tick([], false, { pointer: { x, y: top(state) - 0.06 + rowOnScreen }, pointerDown: true });
    state = send(state, finger(2, 9)).state;
    // Going down it only takes hold: nothing jumps to where the finger is.
    expect(skiff(state).x).toBe(5);
    expect(state.vars.grip).toEqual({ x: 2, y: expect.closeTo(9, 9) });
    expect(of(state, "bolt").length).toBe(1);
    state = send(state, finger(2.25, 8.5)).state;
    expect(skiff(state).x).toBeCloseTo(5.25, 9);
    expect(row(state, of(state, "skiff")[0]!)).toBeCloseTo(11.5, 9);
    // Held still, the skiff stays where it is in the picture while the view climbs.
    for (let i = 0; i < 10; i++) state = send(state, finger(2.25, 8.5)).state;
    expect(skiff(state).x).toBeCloseTo(5.25, 9);
    expect(row(state, of(state, "skiff")[0]!)).toBeCloseTo(11.5, 9);
    // Lifted, the hold is gone: the next touch starts from wherever it lands.
    state = send(state, tick([], false, { pointer: null, pointerDown: false })).state;
    expect(state.vars.grip).toBeNull();
    // A pointer that only hovers (a mouse not pressed) steers nothing.
    state = send(state, tick([], false, { pointer: { x: 9, y: top(state) + 3 }, pointerDown: false })).state;
    expect(skiff(state).x).toBeCloseTo(5.25, 9);
  });
});

describe("stormglass-run: fire, hits and what they are worth", () => {
  test("fire held sends a volley every five ticks, straight up the picture; each prism of glass widens it", () => {
    let state = sky([]);
    const first = send(state, tick([], true));
    expect(first.sounds).toEqual(["zap"]);
    state = first.state;
    expect(of(state, "bolt").map((b) => [at(b).x, row(state, b)])).toEqual([[5, expect.closeTo(11.55, 9)]]);
    state = run(state, 4, tick([], true));
    expect(of(state, "bolt").length).toBe(1);
    // Half a cell a tick, measured on the picture: the view's own climb is not taken from it.
    expect(row(state, of(state, "bolt")[0]!)).toBeCloseTo(11.55 - 4 * 0.5, 9);
    state = run(state, 1, tick([], true));
    expect(of(state, "bolt").length).toBe(2);
    // Off the top they are gone: never more than a few volleys alive.
    expect(of(run(state, 200, tick([], true)), "bolt").length).toBeLessThanOrEqual(6);
    expect([1, 2, 3, 4].map((power) => of(send(sky([], { power }), tick([], true)).state, "bolt").length)).toEqual([1, 2, 3, 5]);
    // The button itself, pressed between two ticks, fires as well.
    expect(of(send(sky([]), { type: "input.button", name: "fire" }).state, "bolt").length).toBe(1);
  });

  test("a bolt that reaches a gust bursts it: points where it was, sparks that fade, and the prism it carried falls to be taken", () => {
    let state = sky([".....G....."]);
    let felled: DispatchResult | undefined;
    for (let i = 0; i < 40 && !felled; i++) {
      const result = send(state, tick([], true));
      state = result.state;
      if (Number(state.vars.score) > 0) felled = result;
    }
    expect(state.vars.score).toBe(10);
    expect(felled!.sounds).toContain("burst");
    expect(felled!.pops).toEqual([{ x: 5, y: expect.any(Number), text: "+10", color: "#fde68a" }]);
    expect(felled!.shake).toBe(0.15);
    expect(of(state, "foe").map((f) => f.c.kind)).toEqual(["front"]);
    expect(of(state, "mote").length).toBe(5);
    expect(of(state, "gift").map((k) => k.c.kind)).toEqual(["prism"]);
    // The sparks live twelve ticks.
    expect(of(run(state, 12), "mote")).toEqual([]);
    // The prism falls down the picture to the skiff waiting under it.
    let taken: DispatchResult | undefined;
    for (let i = 0; i < 200 && !taken; i++) {
      const result = send(state, tick());
      state = result.state;
      if (of(state, "gift").length === 0) taken = result;
    }
    expect(state.vars.power).toBe(2);
    expect(taken!.sounds).toEqual(["gift"]);
    expect(taken!.pops.map((pop) => pop.text)).toEqual(["glass 2"]);
    expect(readout(state, "Glass")).toBe("2");
  });

  test("glass already at its widest turns a prism into points; a flask mends a plate of the hull, five at most", () => {
    const under = (kind: string, vars: Record<string, unknown>) => {
      const start = sky([], vars);
      const { x, y } = skiff(start);
      const level = loadLevel(g, {
        format: "mulmogamescript-level/0",
        game: g.id,
        title: "test",
        map: [E, E, ".....F.....", ...gap(30), ".....@.....", E, E],
        things: [{ type: "gift", at: [x, y - 0.5], with: { kind } }],
        vars,
      });
      return send(startLevel(g, level), tick()).state.vars;
    };
    expect(under("prism", { power: 4 })).toMatchObject({ power: 4, score: 50 });
    expect(under("flask", { lives: 2 })).toMatchObject({ lives: 3 });
    expect(under("flask", { lives: 5 })).toMatchObject({ lives: 5 });
  });

  test("a sturdier squall takes several bolts and shows what is left of it", () => {
    let state = sky([".....h....."]);
    const hailer = () => of(state, "foe").find((f) => f.c.kind === "hailer");
    for (let i = 0; i < 60 && hailer()?.c.hp === 4; i++) state = send(state, tick([], true)).state;
    expect(hailer()!.c.hp).toBe(3);
    expect(hailer()!.c.flash).toBe(state.vars.step);
    for (let i = 0; i < 60 && hailer(); i++) state = send(state, tick([], true)).state;
    expect(hailer()).toBeUndefined();
    expect(state.vars.score).toBe(40);
  });
});

describe("stormglass-run: hail", () => {
  test("a hailer comes into the picture, holds its row there, and throws a stone at where the skiff is", () => {
    let state = sky(["..h........", ...gap(4)]);
    const hailer = () => of(state, "foe").find((f) => f.c.kind === "hailer")!;
    for (let i = 0; i < 200 && of(state, "hail").length === 0; i++) state = send(state, tick()).state;
    // It held at two and a half rows from the top while the view went on climbing.
    expect(row(state, hailer())).toBeCloseTo(2.5, 9);
    const stone = of(state, "hail")[0]!;
    const [dx, dy] = [skiff(state).x - at(hailer()).x, skiff(state).y - at(hailer()).y];
    const far = Math.hypot(dx, dy);
    // A ninth of a cell a tick, straight at the skiff.
    expect(Number(stone.c.vx)).toBeCloseTo((dx / far) * 0.11, 3);
    expect(Number(stone.c.vy)).toBeCloseTo((dy / far) * 0.11, 3);
    expect(Math.hypot(Number(stone.c.vx), Number(stone.c.vy))).toBeCloseTo(0.11, 9);
  });

  test("a stone that reaches the skiff costs a plate and a step of glass, shakes the picture — and then it cannot be hurt for two seconds", () => {
    let state = sky(["..h........", ...gap(4)], { power: 3 });
    let struck: DispatchResult | undefined;
    for (let i = 0; i < 400 && !struck; i++) {
      const result = send(state, tick());
      state = result.state;
      if (Number(state.vars.lives) < 3) struck = result;
    }
    expect(state.vars).toMatchObject({ lives: 2, power: 2, hurt: 60 });
    expect(struck!.shake).toBe(0.7);
    expect(struck!.sounds).toContain("hurt");
    expect(struck!.pops.map((pop) => pop.text)).toEqual(["-1"]);
    // The stone that struck is gone, and sparks fly from the skiff.
    expect(of(state, "hail").filter((h) => Math.hypot(at(h).x - skiff(state).x, at(h).y - skiff(state).y) < 0.36)).toEqual([]);
    expect(of(state, "mote").length).toBe(6);
    expect(readout(state, "Hull")).toBe("2");
    // The hailer throws again within the two seconds; that one passes through.
    const lives = (now: GameState) => Number(now.vars.lives);
    const soon = run(state, 59);
    expect([lives(soon), soon.vars.hurt]).toEqual([2, 1]);
  });

  test("a vane throws a ring of eight all round; stones that leave the picture are gone", () => {
    let state = sky([".....v.....", ...gap(1)]);
    for (let i = 0; i < 200 && of(state, "hail").length === 0; i++) state = send(state, tick(["left"])).state;
    const ring = of(state, "hail");
    expect(ring.length).toBe(8);
    const headings = ring.map((h) => Math.atan2(Number(h.c.vy), Number(h.c.vx))).sort((a, b) => a - b);
    for (let i = 1; i < 8; i++) expect(headings[i]! - headings[i - 1]!).toBeCloseTo(Math.PI / 4, 6);
    for (const h of ring) expect(Math.hypot(Number(h.c.vx), Number(h.c.vy))).toBeCloseTo(0.08, 9);
    // Every stone is somewhere on the picture, or just off it, for as long as it exists.
    for (let i = 0; i < 300; i++) {
      state = send(state, tick(["left"])).state;
      for (const h of of(state, "hail")) {
        expect(row(state, h)).toBeGreaterThanOrEqual(-1);
        expect(row(state, h)).toBeLessThanOrEqual(16);
      }
    }
  });

  test("running into a squall hurts as a stone does", () => {
    let state = sky([".....g....."], {}, 1);
    for (let i = 0; i < 60 && Number(state.vars.lives) === 3; i++) state = send(state, tick()).state;
    expect(state.vars.lives).toBe(2);
  });
});

describe("stormglass-run: the front, and the end", () => {
  const front = { hp: 6, rate: 40, fan: 3, spread: 0.3, spin: 0, ring: 0, zip: 0.1, sway: 0, wave: 0.03 };
  const arena = (vars: Record<string, unknown> = {}) =>
    startLevel(
      g,
      loadLevel(g, {
        format: "mulmogamescript-level/0",
        game: g.id,
        title: "test",
        map: [E, E, ".....F.....", ...gap(9), ".....@.....", E, E],
        vars: { front, ...vars },
      }),
    );

  test("the front takes its strength from the level, throws fans of hail, and breaking it wins — with a bonus for the hull that is left", () => {
    let state = arena();
    expect(readout(state, "Front")).toBeUndefined();
    state = send(state, tick([], true)).state;
    expect(readout(state, "Front")).toBe("6");
    let fan = 0;
    let last: DispatchResult | undefined;
    for (let i = 0; i < 200 && !state.outcome; i++) {
      last = send(state, tick([], true));
      state = last.state;
      fan = Math.max(fan, of(state, "hail").length);
    }
    expect(state.outcome).toEqual({ result: "win", message: "The front breaks and the sky clears. 800 points." });
    // 500 for the front and 100 for each of three plates.
    expect(state.vars).toMatchObject({ score: 800, lives: 3, felled: true, gale: 0 });
    expect(last!.shake).toBe(1);
    expect(last!.sounds).toContain("break");
    expect(last!.pops.map((pop) => pop.text)).toEqual(["+500", "+300 hull"]);
    // Its hail goes with it, and it leaves a great burst of sparks.
    expect(of(state, "hail")).toEqual([]);
    expect(of(state, "mote").length).toBeGreaterThanOrEqual(24);
    expect(bestOf(g, state)).toBe(800);
    expect(dispatch(g, state, tick([], true)).changed).toBe(false);
    // While it stood it threw three stones at a time.
    expect(fan).toBe(3);
  });

  test("the last plate lost is the end", () => {
    let state = arena({ lives: 1, front: { ...front, hp: 1000, rate: 10 } });
    for (let i = 0; i < 300 && !state.outcome; i++) state = send(state, tick()).state;
    expect(state.outcome).toEqual({ result: "lose", message: "The skiff is down in the storm, with 0 points." });
  });

  test("a sky without a skiff, without a front, or too short for the picture is refused", () => {
    const level = (map: string[], vars: Record<string, unknown> = {}) =>
      startLevel(g, loadLevel(g, { format: "mulmogamescript-level/0", game: g.id, title: "test", map, vars }));
    expect(() => level([E, ".....F.....", ...gap(14)])).toThrow(/exactly one skiff/);
    expect(() => level([...gap(15), ".....@....."])).toThrow(/exactly one storm front/);
    expect(() => level([".....F.....", E, ".....@....."])).toThrow(/at least 15 rows/);
    expect(() => level([".....F.....", ...gap(14), ".....@....."], { pace: 0 })).toThrow(/vars.pace/);
  });
});

describe("stormglass-run: hundreds at once", () => {
  test("more than two hundred stones, bolts and sparks are moved, met and thrown away in one tick, far inside a tick's time", () => {
    // Three ranks of squalls that throw rings and fans, under a front that throws both, thick and slow.
    const rows = ["v.v.v.v.v.v", E, ".t.t.t.t.t.", E, "v.v.v.v.v.v", ...gap(8)];
    const storm = { hp: 100000, rate: 20, fan: 7, spread: 0.2, spin: 30, ring: 24, zip: 0.07, sway: 3, wave: 0.03 };
    let state = startLevel(
      g,
      loadLevel(g, {
        format: "mulmogamescript-level/0",
        game: g.id,
        title: "test",
        map: [E, E, ".....F.....", E, E, ...rows, ".....@.....", E],
        vars: { lives: 5, power: 4, front: storm },
      }),
    );
    const short = (now: GameState) => now.entities.filter((e) => ["hail", "bolt", "mote", "gift"].includes(e.type)).length;
    let busiest = { entities: 0, short: 0, ms: 0 };
    let [total, slowest, made, n] = [0, 0, 0, 0];
    let nextId = state.nextId;
    for (; n < 400 && !state.outcome; n++) {
      const from = performance.now();
      const result = send(state, tick([n % 40 < 20 ? "left" : "right"], true));
      const ms = performance.now() - from;
      state = result.state;
      total += ms;
      slowest = Math.max(slowest, ms);
      made += state.nextId - nextId;
      nextId = state.nextId;
      if (short(state) >= busiest.short) busiest = { entities: state.entities.length, short: short(state), ms };
    }
    // What a tick costs at the busiest moment, for whoever wants to know: STORMGLASS_COST=1 yarn vitest run tests/stormglass-run.test.ts
    if (process.env.STORMGLASS_COST)
      process.stderr.write(
        `stormglass-run: busiest tick, ${busiest.short} stones, bolts and sparks (${busiest.entities} entities in all), took ${busiest.ms.toFixed(2)} ms; ` +
          `mean of ${n} ticks ${(total / n).toFixed(2)} ms, slowest ${slowest.toFixed(2)} ms; ${made} entities made in ${n} ticks\n`,
      );
    expect(busiest.short).toBeGreaterThanOrEqual(200);
    // Short-lived: many times more were made than were ever alive at once.
    expect(made).toBeGreaterThan(1000);
    // A tick comes thirty times a second: 33 ms each. The mean is a small part of that even on a slow machine.
    expect(total / n).toBeLessThan(16);
  });
});
