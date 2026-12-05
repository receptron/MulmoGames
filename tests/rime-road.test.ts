// Rime Road: creatures that follow a path read from the map, defenders bought and set beside it, waves on timers —
// and many of all of them at once on a clock.
import { describe, expect, test } from "vitest";
import { buttonsOf, dispatch, hudValues, loadLevel, startLevel, type Entity, type GameEvent, type GameState } from "../src/index.ts";
import { game } from "./helpers.ts";

const g = game("rime-road");
const tick: GameEvent = { type: "tick", dir: null };
const select = (x: number, y: number): GameEvent => ({ type: "input.select", cell: { x, y } });
const press = (name: string): GameEvent => ({ type: "input.button", name });
const oneRime = [{ gap: 4, troop: [["rime", 1]] }];

const begin = (map: string[], vars: Record<string, unknown> = {}): GameState =>
  startLevel(g, loadLevel(g, { format: "mulmogamescript-level/0", game: g.id, title: "test", map, vars: { waves: oneRime, lull: 1, ...vars } }));
const run = (state: GameState, ...inputs: GameEvent[]): GameState => {
  for (const input of inputs) {
    const result = dispatch(g, state, input);
    expect(result.error).toBeUndefined();
    state = result.state;
  }
  return state;
};
const ticks = (state: GameState, n: number): GameState => run(state, ...Array.from({ length: n }, () => tick));
const of = (state: GameState, type: string): Entity[] => state.entities.filter((e) => e.type === type);
const buttons = (state: GameState): string[] => buttonsOf(g, state).map((b) => b.name);
const readout = (state: GameState, label: string) => hudValues(g, state).find((item) => item.label === label)?.value;

describe("rime-road: the path", () => {
  test("the route is read from the map, cell after cell from the gate to the kettle", () => {
    const state = begin(["G==..", "..=..", "..==K"]);
    expect(state.vars.routes).toEqual([
      [
        { x: 0, y: 0 },
        { x: 1, y: 0 },
        { x: 2, y: 0 },
        { x: 2, y: 1 },
        { x: 2, y: 2 },
        { x: 3, y: 2 },
        { x: 4, y: 2 },
      ],
    ]);
  });

  test("two gates are two routes, and the frost takes them in turn", () => {
    let state = begin(["G=K=G"], { waves: [{ gap: 2, troop: [["rime", 4]] }] });
    expect(state.vars.routes).toEqual([
      [
        { x: 0, y: 0 },
        { x: 1, y: 0 },
        { x: 2, y: 0 },
      ],
      [
        { x: 4, y: 0 },
        { x: 3, y: 0 },
        { x: 2, y: 0 },
      ],
    ]);
    state = ticks(state, 30 + 8);
    expect(of(state, "chill").map((c) => c.c.lane)).toEqual([0, 1, 0, 1]);
  });

  test("a path that does not reach the kettle is refused when the level starts", () => {
    expect(() => begin(["G=.=K"])).toThrow(/level checks/);
    expect(() => begin(["G===K"], { waves: [{ gap: 3, troop: [["dragon", 2]] }] })).toThrow(/level checks/);
  });

  test("a creature walks the route a part of a cell each tick, round the corners, and cools the kettle when it arrives", () => {
    // The wave comes after a second (30 ticks); its one rime sets out 4 ticks later and walks a twentieth of a cell a tick.
    let state = ticks(begin(["G=.", ".=K"]), 34);
    expect(of(state, "chill").map((c) => c.c.pos)).toEqual([{ x: 0, y: 0 }]);
    state = ticks(state, 10);
    expect(of(state, "chill")[0]!.c.pos).toEqual({ x: expect.closeTo(0.5, 6), y: 0 });
    state = ticks(state, 20);
    // Past the corner at (1, 0): now on its way down.
    expect(of(state, "chill")[0]!.c.pos).toEqual({ x: 1, y: expect.closeTo(0.5, 6) });
    expect(state.vars.warmth).toBe(10);
    state = ticks(state, 30);
    expect(of(state, "chill")).toEqual([]);
    expect(state.vars.warmth).toBe(9);
    // The only wave is over and the kettle is still warm: that is a win.
    expect(state.outcome?.result).toBe("win");
  });

  test("the kettle going cold is the end", () => {
    const state = ticks(begin(["G=K"], { warmth: 1 }), 34 + 41);
    expect(state.vars.warmth).toBe(0);
    expect(state.outcome?.result).toBe("lose");
  });
});

describe("rime-road: building by spending", () => {
  const map = ["G===K", ".^~..", "....."];

  test("pointing at free snow offers what the coal will pay for, and nothing on road, pine or ice", () => {
    const rich = run(begin(map, { coal: 60 }), select(0, 1));
    expect(buttons(rich)).toEqual(["brazier", "sling", "vent", "send"]);
    expect(buttonsOf(g, rich).map((b) => b.label)).toEqual(["Brazier 20", "Sling 35", "Vent 45", "Call wave"]);
    const poor = run(begin(map, { coal: 30 }), select(0, 1));
    expect(buttons(poor)).toEqual(["brazier", "send"]);
    for (const [x, y] of [
      [1, 0],
      [1, 1],
      [2, 1],
      [0, 0],
      [4, 0],
    ])
      expect(buttons(run(begin(map), select(x!, y!))), `nothing is built at ${x},${y}`).toEqual(["send"]);
  });

  test("building takes the coal and puts the defender on the cell; a button that is not there does nothing", () => {
    let state = run(begin(map, { coal: 30 }), select(0, 1));
    const refused = dispatch(g, state, press("sling"));
    expect(refused.changed).toBe(false);
    const built = dispatch(g, state, press("brazier"));
    expect(built.sounds).toEqual(["build"]);
    state = built.state;
    expect(state.vars.coal).toBe(10);
    expect(of(state, "ward").map((w) => [w.c.kind, w.c.pos, w.c.reach])).toEqual([["brazier", { x: 0, y: 1 }, 1.6]]);
    // The cell is taken: what is offered there now is for the brazier on it. An upgrade would cost 20; there are 10.
    expect(buttons(state)).toEqual(["sell", "send"]);
    expect(dispatch(g, state, press("brazier")).changed).toBe(false);
  });

  test("an upgrade makes a defender stronger and reach further, twice at most; selling gives half of what went in", () => {
    let state = run(begin(map, { coal: 200 }), select(3, 1), press("sling"));
    expect(buttonsOf(g, state).map((b) => b.label)).toEqual(["Upgrade 35", "Sell +17", "Call wave"]);
    state = run(state, press("raise"));
    expect(of(state, "ward").map((w) => [w.c.rank, w.c.harm, w.c.reach])).toEqual([[2, 10, 3.35]]);
    expect(state.vars.coal).toBe(200 - 35 - 35);
    state = run(state, press("raise"));
    expect(of(state, "ward").map((w) => [w.c.rank, w.c.harm, w.c.spent])).toEqual([[3, 15, 140]]);
    expect(buttons(state)).toEqual(["sell", "send"]);
    state = run(state, press("sell"));
    expect(of(state, "ward")).toEqual([]);
    expect(state.vars.coal).toBe(200 - 140 + 70);
    // The snow is free again.
    expect(buttons(state)).toContain("brazier");
  });
});

describe("rime-road: defenders", () => {
  test("a brazier throws embers at what is in reach; each is an entity that flies and lands, and melted frost leaves coal", () => {
    let state = run(begin(["G=====K", "......."], { coal: 20 }), select(2, 1), press("brazier"));
    expect(state.vars.coal).toBe(0);
    let thrown = 0;
    let seen = new Set<number>();
    for (let i = 0; i < 120 && of(state, "chill").length + Number(state.vars.melted) < 1; i++) state = ticks(state, 1);
    const rime = of(state, "chill")[0]!;
    expect(rime.c.hp).toBe(3);
    for (let i = 0; i < 120 && Number(state.vars.melted) === 0; i++) {
      state = ticks(state, 1);
      for (const ember of of(state, "ember")) {
        if (!seen.has(ember.id)) thrown++;
        seen = seen.add(ember.id);
        expect(ember.c.aim).toBe(rime.id);
      }
    }
    // Three embers for three of health: none is thrown at what the embers already in the air will melt.
    expect(thrown).toBe(3);
    expect(state.vars.melted).toBe(1);
    expect(state.vars.coal).toBe(1);
    expect(of(state, "chill")).toEqual([]);
    expect(ticks(state, 12).entities.some((e) => e.type === "ember")).toBe(false);
  });

  test("a steam vent scalds and slows everything round it at once", () => {
    let state = run(begin(["G=====K", "......."], { coal: 45, waves: [{ gap: 3, troop: [["hail", 3]] }] }), select(1, 1), press("vent"));
    for (let i = 0; i < 200 && of(state, "puff").length === 0; i++) state = ticks(state, 1);
    const within = (c: Entity) => Math.hypot((c.c.pos as { x: number }).x - 1, (c.c.pos as { y: number }).y - 1) <= 1.6;
    const near = of(state, "chill").filter(within);
    expect(near.length).toBeGreaterThanOrEqual(1);
    for (const hail of of(state, "chill")) expect([hail.c.hp, hail.c.slow]).toEqual(within(hail) ? [14, 54] : [16, 0]);
    // Slowed, it walks at half its pace.
    const before = (near[0]!.c.pos as { x: number }).x;
    state = ticks(state, 10);
    const after = (of(state, "chill").find((c) => c.id === near[0]!.id)!.c.pos as { x: number }).x;
    expect(after - before).toBeCloseTo(0.032 * 5, 6);
    // The puff is a picture of a moment: gone again soon.
    expect(of(state, "puff")).toEqual([]);
  });
});

describe("rime-road: waves on timers", () => {
  const waves = [
    { gap: 5, troop: [["rime", 3]] },
    {
      gap: 2,
      troop: [
        ["sleet", 2],
        ["hail", 1],
      ],
    },
  ];
  const map = ["G=======K"];

  test("the first wave waits on a timer in the state, shown as a read-out; then one creature after another until the wave is out", () => {
    let state = begin(map, { waves, lull: 8, rest: 1 });
    expect(state.timers).toEqual([{ event: "wave", left: 240 }]);
    expect([readout(state, "Wave"), readout(state, "Next wave")]).toEqual(["0/2", "8s"]);
    state = ticks(state, 45);
    expect(readout(state, "Next wave")).toBe("7s");
    state = ticks(state, 195);
    // The wave is called: its creatures wait in a queue, and a timer that repeats lets one go every 5 ticks.
    expect(state.vars.queue).toEqual(["rime", "rime", "rime"]);
    expect(state.timers).toEqual([{ event: "march", left: 5, every: 5 }]);
    expect([readout(state, "Wave"), readout(state, "Next wave")]).toEqual(["1/2", undefined]);
    state = ticks(state, 5);
    expect(of(state, "chill").length).toBe(1);
    state = ticks(state, 10);
    // All three are out: the repeating timer is cancelled, and the next wave is a second away.
    expect(of(state, "chill").length).toBe(3);
    expect(state.timers).toEqual([{ event: "wave", left: 30 }]);
    expect(readout(state, "Next wave")).toBe("1s");
    state = ticks(state, 30 + 6);
    expect(of(state, "chill").map((c) => c.c.kind)).toEqual(["rime", "rime", "rime", "sleet", "sleet", "hail"]);
    // After the last wave nothing waits.
    expect(state.timers).toBeUndefined();
    expect(buttons(state)).toEqual([]);
  });

  test("Call wave brings it at once, cancels the wait, and pays a coal for each second not waited", () => {
    let state = begin(map, { waves, lull: 8, coal: 0 });
    const called = dispatch(g, state, press("send"));
    expect(called.sounds).toEqual(["horn"]);
    expect(called.toasts).toEqual(["Wave 1 of 2"]);
    state = called.state;
    expect(state.vars.coal).toBe(8);
    expect(state.timers).toEqual([{ event: "march", left: 5, every: 5 }]);
    // While a wave is still coming out there is nothing to call.
    expect(buttons(state)).toEqual([]);
    expect(dispatch(g, state, press("send")).changed).toBe(false);
  });
});

describe("rime-road: many at once", () => {
  test("ninety creatures and the shots of forty-one defenders move in one tick, far inside the budget of an input", () => {
    const rows = [".........", "G=======.", ".......=.", ".=======.", ".=.......", ".=======.", ".......=.", ".=======.", ".=.......", ".=======K"];
    let state = begin(rows, { coal: 2000, tough: 20, lull: 1, waves: [{ gap: 2, troop: [["rime", 90]] }] });
    // A defender on every free cell of every other row: braziers, and every fourth an ember sling.
    let built = 0;
    for (const y of [0, 2, 4, 6, 8]) {
      for (let x = 0; x < 9; x++) {
        const pointed = run(state, select(x, y));
        if (!buttons(pointed).includes("brazier")) continue;
        state = run(pointed, press(built++ % 4 === 3 ? "sling" : "brazier"));
      }
    }
    expect(of(state, "ward").length).toBe(41);
    let busiest = { chills: 0, embers: 0, ms: 0 };
    let [mostChills, mostEmbers, slowest, total] = [0, 0, 0, 0];
    const n = 500;
    for (let i = 0; i < n && !state.outcome; i++) {
      const from = performance.now();
      const result = dispatch(g, state, tick);
      const ms = performance.now() - from;
      expect(result.error).toBeUndefined();
      state = result.state;
      total += ms;
      slowest = Math.max(slowest, ms);
      const [chills, embers] = [of(state, "chill").length, of(state, "ember").length];
      mostChills = Math.max(mostChills, chills);
      mostEmbers = Math.max(mostEmbers, embers);
      // Busiest is where the most is in the air while the road is full.
      if (chills >= 50 && embers >= busiest.embers) busiest = { chills, embers, ms };
    }
    // What a tick costs at the busiest moment, for whoever wants to know: RIME_ROAD_COST=1 yarn vitest run tests/rime-road.test.ts
    if (process.env.RIME_ROAD_COST)
      process.stderr.write(
        `rime-road: busiest tick, ${busiest.chills} creatures + ${busiest.embers} shots (${state.entities.length} entities with the map), took ${busiest.ms.toFixed(2)} ms; ` +
          `mean of ${n} ticks ${(total / n).toFixed(2)} ms, slowest ${slowest.toFixed(2)} ms; most creatures ${mostChills}, most shots ${mostEmbers}\n`,
      );
    expect(mostChills).toBeGreaterThanOrEqual(50);
    expect(busiest.embers).toBeGreaterThanOrEqual(16);
    // A tick comes thirty times a second: 33 ms each. The mean is a small part of that even on a slow machine.
    expect(total / n).toBeLessThan(16);
  });
});
