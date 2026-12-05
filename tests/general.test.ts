// The general building blocks of the script language: lists, functions and procedures a script
// defines, timers, text in a view, entities of several cells, and names checked before play.
import { describe, expect, test } from "vitest";
import {
  bestOf,
  buttonsOf,
  cameraOf,
  carriedOf,
  dispatch,
  MulmoGameScriptError,
  hudValues,
  inputsFor,
  loadGame,
  loadLevel,
  musicOf,
  padsOf,
  panelsOf,
  posOf,
  resolveView,
  solve,
  startLevel,
  type Game,
  type GameState,
} from "../src/index.ts";

const base = {
  format: "mulmogamescript/0",
  id: "probe",
  title: "Probe",
  kits: ["grid"],
  controls: { dpad: true },
  state: { out: 0, text: "" },
  archetypes: {
    dot: { components: { n: 0 }, view: { shape: "circle", color: "#ffffff" } },
    wall: { components: { solid: true }, view: { shape: "square", color: "#444444" } },
  },
  legend: { ".": [], d: "dot", "#": "wall" },
  rules: [],
  outcomes: [],
};
const make = (extra: Record<string, unknown>): Game => loadGame({ ...base, ...extra });
const begin = (game: Game, map: string[] = ["d.d", "..."]): GameState =>
  startLevel(game, loadLevel(game, { format: "mulmogamescript-level/0", game: "probe", title: "t", map }));
/** The value of an expression, worked out by a rule on `start`. */
const value = (src: string, extra: Record<string, unknown> = {}): unknown => {
  const game = make({ ...extra, rules: [{ on: "start", do: [{ set: { out: src } }] }] });
  return begin(game).vars.out;
};
const problems = (extra: Record<string, unknown>): string[] => {
  try {
    make(extra);
    return [];
  } catch (error) {
    return (error as MulmoGameScriptError).problems.map((p) => `${p.path}: ${p.message}`);
  }
};

describe("lists and numbers", () => {
  test("a list is written in brackets and indexed from 0", () => {
    expect(value("[3, 1 + 1, 'a'][1]")).toBe(2);
    expect(value("size([])")).toBe(0);
    expect(value("[[1, 2], [3]][0][1]")).toBe(2);
  });

  test("range, map and sum work on numbers as on entities", () => {
    expect(value("sum(range(5))")).toBe(10);
    expect(value("sum(range(2, 5), it * it)")).toBe(4 + 9 + 16);
    expect(value("sum(map('dot', it.pos.x))")).toBe(2);
    expect(value("size(range(0))")).toBe(0);
    expect(value("size(filter(range(10), it % 3 == 0))")).toBe(4);
    expect(value("count([1, 5, 9], it > 4)")).toBe(2);
    expect(value("all(range(3), it < 3) && any(range(3), it == 2)")).toBe(true);
  });

  test("sortBy, most, least, reverse, last, concat, contains, unique", () => {
    expect(value("first(sortBy([3, 1, 2], it))")).toBe(1);
    expect(value("last(sortBy([3, 1, 2], 0 - it))")).toBe(1);
    expect(value("most('dot', it.pos.x).pos.x")).toBe(2);
    expect(value("least('dot', it.pos.x).pos.x")).toBe(0);
    expect(value("most([], it)")).toBe(null);
    expect(value("first(reverse(range(4)))")).toBe(3);
    expect(value("size(concat([1], [2, 3], range(2)))")).toBe(5);
    expect(value("contains([1, 2], 2) && !contains([1, 2], 3) && contains(map('dot', it.pos), cell(2, 0))")).toBe(true);
    expect(value("size(unique([1, 1, 2, 'a', 'a']))")).toBe(3);
    expect(value("clamp(7, 0, 5) + round(1.6) + ceil(0.2) + sign(0 - 3)")).toBe(5 + 2 + 1 - 1);
  });

  test("each goes through any list, in order", () => {
    const game = make({ rules: [{ on: "start", do: [{ each: { in: "range(1, 4)", as: "i", do: [{ set: { text: "text + i", out: "out + i" } }] } }] }] });
    expect(begin(game).vars).toEqual({ out: 6, text: "123" });
  });

  test("a range too long is refused, not built", () => {
    const game = make({ rules: [{ on: "input.move", do: [{ set: { out: "size(range(1000000))" } }] }] });
    expect(dispatch(game, begin(game), { type: "input.move", dir: "up" }).error).toMatch(/the most is 10000/);
  });
});

describe("functions and procedures of the script", () => {
  const functions = {
    double: { args: ["n"], value: "n * 2" },
    leftmost: { args: [], value: "least('dot', it.pos.x)" },
    fact: { args: ["n"], value: "n <= 1 ? 1 : n * fact(n - 1)" },
    forever: { args: ["n"], value: "forever(n + 1)" },
  };

  test("a function is called like any other, sees its arguments and the state, and may call itself", () => {
    expect(value("double(4) + double(out + 1)", { functions })).toBe(10);
    expect(value("leftmost().pos.x", { functions })).toBe(0);
    expect(value("fact(5)", { functions })).toBe(120);
  });

  test("it does not see the names of the rule that calls it", () => {
    expect(problems({ functions: { peek: { args: [], value: "event.dir" } } })).toEqual([
      expect.stringMatching(/^functions\.peek\.value: unknown name 'event' .* names available here: out, text, data/),
    ]);
  });

  test("a function that never ends is stopped", () => {
    const game = make({ functions, rules: [{ on: "input.move", do: [{ set: { out: "forever(0)" } }] }] });
    expect(dispatch(game, begin(game), { type: "input.move", dir: "up" }).error).toMatch(/more than 40 deep/);
  });

  test("a function that branches into far too much work is stopped by the budget, not left to run", () => {
    const twice = { many: { args: ["n"], value: "n <= 0 ? 1 : many(n - 1) + many(n - 1)" } };
    const game = make({ functions: twice, rules: [{ on: "input.move", do: [{ set: { out: "many(35)" } }] }] });
    expect(dispatch(game, begin(game), { type: "input.move", dir: "up" }).error).toMatch(/more than the allowed amount of work/);
    expect(value("many(8)", { functions: twice })).toBe(256);
  });

  test("a procedure runs in place, with its arguments", () => {
    const game = make({
      procedures: {
        add: { args: ["n"], do: [{ set: { out: "out + n" } }] },
        twice: { args: [], do: [{ call: { name: "add", with: { n: "10" } } }, { call: { name: "add", with: { n: "out" } } }] },
      },
      rules: [{ on: "start", do: [{ call: "twice" }, { set: { text: "'after ' + out" } }] }],
    });
    expect(begin(game).vars).toEqual({ out: 20, text: "after 20" });
  });

  test("mistakes in calling them are found when the game is loaded", () => {
    const procedures = { add: { args: ["n"], do: [{ set: { out: "out + n" } }] } };
    expect(problems({ functions, rules: [{ on: "start", do: [{ set: { out: "double(1, 2)" } }] }] })).toEqual([
      expect.stringMatching(/double\(n\) takes 1 argument, got 2/),
    ]);
    expect(problems({ functions, rules: [{ on: "start", do: [{ set: { out: "tripple(1)" } }] }] })).toEqual([
      expect.stringMatching(/unknown function 'tripple' .* this game's own: double, fact, forever, leftmost/),
    ]);
    expect(problems({ procedures, rules: [{ on: "start", do: [{ call: "ad" }] }] })).toEqual([
      expect.stringMatching(/rules\.0\.do\.0\.call: unknown procedure 'ad' — procedures: add/),
    ]);
    expect(problems({ procedures, rules: [{ on: "start", do: [{ call: { name: "add", with: { m: "1" } } }] }] })).toEqual([
      expect.stringMatching(/'add' takes n — missing: n — not an argument: m/),
    ]);
    // An argument that calls one of the script's own functions is still checked for its names.
    expect(problems({ functions, procedures, rules: [{ on: "start", do: [{ call: { name: "add", with: { n: "double(typo)" } } }] }] })).toEqual([
      expect.stringMatching(/^rules\.0\.do\.0\.call\.with\.n: unknown name 'typo'/),
    ]);
    expect(problems({ functions: { count: { args: [], value: "1" } } })).toEqual([
      expect.stringMatching(/functions\.count: 'count' is already a function of the engine/),
    ]);
  });
});

describe("names are checked before play", () => {
  test("an unknown name is reported with its place and what is allowed there", () => {
    expect(problems({ rules: [{ on: "input.move", let: { d: "event.dir" }, when: "d == up", do: [] }] })).toEqual([
      "rules.0.when: unknown name 'up' in \"d == up\" — names available here: event, d, out, text, data. Text needs quotes ('up'); a function needs brackets.",
    ]);
  });

  test("a name defined later, or in another rule, is not available", () => {
    expect(problems({ rules: [{ on: "start", let: { a: "b", b: "1" }, do: [] }] })).toEqual([expect.stringMatching(/^rules\.0\.let\.a: unknown name 'b'/)]);
  });

  test("`it` exists inside the functions that go through a list, in an update and in a view — not elsewhere", () => {
    expect(
      problems({
        rules: [
          {
            on: "start",
            do: [{ set: { out: "count('dot', it.n > 0) + size(filter('dot', it.n == out))" } }, { update: { entity: "'dot'", set: { n: "it.n + 1" } } }],
          },
        ],
      }),
    ).toEqual([]);
    expect(problems({ rules: [{ on: "start", do: [{ set: { out: "it.n" } }] }] })).toEqual([
      expect.stringMatching(/^rules\.0\.do\.0\.set\.out: unknown name 'it'/),
    ]);
    expect(problems({ rules: [{ on: "start", do: [{ set: { out: "count(it, true)" } }] }] })).toEqual([expect.stringMatching(/unknown name 'it'/)]);
  });

  test("each names its item for the actions inside it, however deep", () => {
    const inside = [{ if: { when: "d.n == 0", then: [{ "grid.step": { entity: "d", dir: "'left'" } }] } }];
    expect(problems({ rules: [{ on: "start", do: [{ each: { in: "'dot'", as: "d", do: inside } }] }] })).toEqual([]);
    expect(problems({ rules: [{ on: "start", do: [{ each: { in: "'dot'", do: inside } }] }] })).toEqual([
      expect.stringMatching(/^rules\.0\.do\.0\.each\.do\.0\.if\.when: unknown name 'd'/),
      expect.stringMatching(/^rules\.0\.do\.0\.each\.do\.0\.if\.then\.0\.grid\.step\.entity: unknown name 'd'/),
    ]);
  });

  test("text in a message, outcomes, the hud and views are checked too", () => {
    expect(problems({ rules: [{ on: "start", do: [{ say: "You have {gold} gold." }] }] })).toEqual([
      expect.stringMatching(/^rules\.0\.do\.0\.say: unknown name 'gold'/),
    ]);
    expect(problems({ outcomes: [{ result: "win", when: "done", message: "." }] })).toEqual([expect.stringMatching(/^outcomes\.0\.when: unknown name 'done'/)]);
    expect(problems({ hud: [{ label: "x", value: "score" }] })).toEqual([expect.stringMatching(/^hud\.0\.value: unknown name 'score'/)]);
    const dot = { components: {}, view: { shape: "circle", color: "#ffffff", text: { value: "n" }, states: [{ when: "lit", color: "#000000" }] } };
    expect(problems({ archetypes: { ...base.archetypes, dot } })).toEqual([
      expect.stringMatching(/^archetypes\.dot\.view\.text\.value: unknown name 'n'/),
      expect.stringMatching(/^archetypes\.dot\.view\.states\.0\.when: unknown name 'lit'/),
    ]);
  });
});

describe("timers", () => {
  const clock = { ticksPerSecond: 10 };
  const tick = (game: Game, state: GameState, n = 1): GameState => {
    for (let i = 0; i < n; i++) state = dispatch(game, state, { type: "tick", dir: null }).state;
    return state;
  };

  test("after raises its event that many ticks later, once", () => {
    const game = make({
      clock,
      rules: [
        { on: "start", do: [{ after: { ticks: "3", emit: "ring", with: { by: "5" } } }] },
        { on: "ring", do: [{ set: { out: "out + event.by" } }] },
      ],
    });
    let state = begin(game);
    expect(state.timers).toEqual([{ event: "ring", left: 3, with: { by: 5 } }]);
    state = tick(game, state, 2);
    expect(state.vars.out).toBe(0);
    state = tick(game, state);
    expect(state.vars.out).toBe(5);
    expect(state.timers, "no list is kept when nothing waits").toBeUndefined();
    expect(tick(game, state, 5).vars.out).toBe(5);
  });

  test("seconds are turned into ticks; repeat keeps it going until it is cancelled", () => {
    const game = make({
      clock,
      rules: [
        { on: "start", do: [{ after: { seconds: "0.2", emit: "beat", repeat: true } }] },
        { on: "beat", do: [{ set: { out: "out + 1" } }] },
        { on: "beat", when: "out == 3", do: [{ cancel: "beat" }] },
      ],
    });
    let state = tick(game, begin(game), 5);
    expect(state.vars.out).toBe(2);
    state = tick(game, state, 20);
    expect(state.vars.out).toBe(3);
    expect(state.timers).toBeUndefined();
  });

  test("the tick's own rules run before the timers that ran out with it", () => {
    const game = make({
      clock,
      rules: [
        { on: "start", do: [{ after: { ticks: "1", emit: "late" } }] },
        { on: "tick", do: [{ set: { text: "text + 't'" } }] },
        { on: "late", do: [{ set: { text: "text + 'L'" } }] },
      ],
    });
    expect(tick(game, begin(game), 2).vars.text).toBe("tLt");
  });

  test("a timer is part of the state: the same inputs give the same play, and a search tells waiting states apart", () => {
    const game = make({
      clock,
      rules: [
        { on: "input.move", do: [{ after: { ticks: "2", emit: "x" } }] },
        { on: "x", do: [] },
      ],
    });
    const start = begin(game);
    const armed = dispatch(game, start, { type: "input.move", dir: "up" });
    expect(armed.changed).toBe(true);
    expect(start.timers, "the state passed in is left alone").toBeUndefined();
    expect(JSON.stringify(tick(game, armed.state, 1))).toBe(JSON.stringify(tick(game, armed.state, 1)));
  });

  test("an entity a timer carries is the one in the state it runs out in; earlier states are left alone", () => {
    const game = make({
      clock,
      rules: [
        {
          on: "start",
          do: [
            { after: { ticks: "2", emit: "grow", with: { target: "first(entities('dot'))", gone: "last(entities('dot'))" } } },
            { destroy: "last(entities('dot'))" },
          ],
        },
        { on: "grow", do: [{ update: { entity: "event.target", set: { n: "it.n + 1" } } }, { set: { text: "alive(event.gone) ? 'alive' : 'gone'" } }] },
      ],
    });
    const before = tick(game, begin(game), 1);
    const kept = JSON.stringify(before);
    const after = tick(game, before, 1);
    expect(after.entities[0]!.c.n).toBe(1);
    expect(after.vars.text).toBe("gone");
    expect(JSON.stringify(before), "the earlier state is untouched").toBe(kept);
  });

  test("after needs a clock, and says so when the game is loaded", () => {
    expect(
      problems({
        rules: [
          { on: "start", do: [{ after: { ticks: "3", emit: "ring" } }] },
          { on: "ring", do: [] },
        ],
      }),
    ).toEqual([expect.stringMatching(/rules\.0\.do\.0\.after: 'after' needs a game with a clock/)]);
    expect(
      problems({
        clock,
        rules: [
          { on: "start", do: [{ after: { ticks: "3", seconds: "1", emit: "ring" } }] },
          { on: "ring", do: [] },
        ],
      }),
    ).toEqual([expect.stringMatching(/exactly one of 'ticks' and 'seconds'/)]);
  });
});

describe("text in a view", () => {
  const dot = (text: unknown, states?: unknown) => ({ components: { n: 7 }, view: { shape: "circle", color: "#ffffff", text, ...(states ? { states } : {}) } });
  const viewOf = (archetype: unknown) => {
    const game = make({ archetypes: { ...base.archetypes, dot: archetype } });
    const state = begin(game);
    return resolveView(game, state, state.entities[0]!);
  };

  test("the value is worked out for the entity and drawn as text", () => {
    expect(viewOf(dot({ value: "it.n * 2" })).text).toEqual({ value: "14", color: "#ffffff", size: 0.45 });
    expect(viewOf(dot({ value: "'x' + it.n", color: "#ff0000", size: 0.3 })).text).toEqual({ value: "x7", color: "#ff0000", size: 0.3 });
  });

  test("nothing is drawn for an empty value, and a state may change the text", () => {
    expect(viewOf(dot({ value: "it.n > 9 ? it.n : ''" })).text).toBeUndefined();
    expect(viewOf(dot({ value: "null" })).text).toBeUndefined();
    expect(viewOf(dot({ value: "it.n" }, [{ when: "it.n == 7", text: { value: "'seven'" } }])).text?.value).toBe("seven");
  });
});

describe("entities of several cells", () => {
  const archetypes = {
    ...base.archetypes,
    hero: { components: { solid: true }, view: { shape: "circle", color: "#ffffff" } },
    crate: { components: { solid: true, pushable: true, cells: { w: 2, h: 2 } }, view: { shape: "square", color: "#886644" } },
    box: { components: { solid: true, pushable: true }, view: { shape: "square", color: "#886644" } },
    drop: { components: { solid: true, falls: true, cells: { w: 2, h: 1 } }, view: { shape: "square", color: "#886644" } },
  };
  const game = make({
    archetypes,
    legend: { ...base.legend, h: "hero", C: "crate", b: "box", D: "drop" },
    rules: [
      { on: "input.move", do: [{ "grid.step": { entity: "'hero'", dir: "event.dir", push: 2 } }] },
      { on: "grid.blocked", do: [{ set: { text: "event.blocker == null ? 'edge' : event.blocker.type" } }] },
      { on: "input.button", do: [{ "grid.fall": {} }] },
    ],
  });
  const at = (state: GameState, type: string) => posOf(state.entities.find((e) => e.type === type)!);
  const move = (state: GameState, ...dirs: string[]) => dirs.reduce((s, dir) => dispatch(game, s, { type: "input.move", dir }).state, state);

  test("it stands on all of its cells: at(), emptyCells() and the view know", () => {
    const state = begin(game, ["C...", "....", "...."]);
    const probe = make({
      archetypes,
      legend: { ...base.legend, C: "crate" },
      rules: [{ on: "start", do: [{ set: { out: "size(at(cell(1, 1), 'crate')) * 100 + size(at(cell(2, 1))) * 10 + size(emptyCells())" } }] }],
    });
    expect(begin(probe, ["C...", "....", "...."]).vars.out).toBe(100 + 0 + 8);
    expect(resolveView(game, state, state.entities[0]!).cells).toEqual({ w: 2, h: 2 });
  });

  test("it is pushed as one piece from any of its cells", () => {
    expect(at(move(begin(game, ["....", "hC..", "....", "...."]), "right"), "crate")).toEqual({ x: 2, y: 1 });
    expect(at(move(begin(game, ["....", ".C..", "h...", "...."]), "right"), "crate")).toEqual({ x: 2, y: 1 });
    expect(at(move(begin(game, ["..h.", ".C..", "....", "...."]), "down"), "crate")).toEqual({ x: 1, y: 2 });
  });

  test("it is stopped by a wall in front of any of its cells, and by the edge of the map", () => {
    const stuck = move(begin(game, ["....", "hC..", "...#", "...."]), "right");
    expect(at(stuck, "crate")).toEqual({ x: 1, y: 1 });
    expect(stuck.vars.text).toBe("crate");
    const edge = move(begin(game, ["hC", ".."]), "right");
    expect(at(edge, "hero")).toEqual({ x: 0, y: 0 });
  });

  test("it pushes what is in front of every one of its cells, within the limit", () => {
    const one = move(begin(game, [".....", "hC.b.", ".....", "....."]), "right");
    expect([at(one, "crate"), at(one, "box")]).toEqual([
      { x: 2, y: 1 },
      { x: 4, y: 1 },
    ]);
    // Two boxes and the crate are three pieces: more than this hero may push.
    const three = move(begin(game, [".....", "hC.b.", "...b.", "....."]), "right");
    expect(at(three, "crate")).toEqual({ x: 1, y: 1 });
  });

  test("it falls only while every cell under it is free", () => {
    const state = dispatch(game, begin(game, ["D...", "....", ".#..", "...."]), { type: "input.button", name: "x" }).state;
    expect(at(state, "drop")).toEqual({ x: 0, y: 1 });
    const free = dispatch(game, begin(game, ["D...", "....", "..#.", "...."]), { type: "input.button", name: "x" }).state;
    expect(at(free, "drop")).toEqual({ x: 0, y: 3 });
  });
});

describe("more kinds of input", () => {
  test("a long press is an input the solver can try; a path and the pointer's place are not listed", () => {
    const game = make({
      controls: { pointer: { on: "dot", hold: true }, drag: { on: "dot", path: true } },
      rules: [{ on: "input.hold", do: [{ destroy: "at(event.cell, 'dot')" }] }],
      outcomes: [{ result: "win", when: "count('dot') == 0", message: "." }],
    });
    const start = begin(game);
    expect(inputsFor(game, start).map((i) => i.type)).toEqual([
      "input.select",
      "input.select",
      "input.hold",
      "input.hold",
      "input.drag",
      "input.drag",
      "input.drag",
      "input.drag",
      "input.drag",
      "input.drag",
      "input.drag",
      "input.drag",
    ]);
    expect(solve(game, start).inputs).toEqual([
      { type: "input.hold", cell: { x: 0, y: 0 } },
      { type: "input.hold", cell: { x: 2, y: 0 } },
    ]);
  });

  test("a rule reads a dragged path as a list of cells", () => {
    const game = make({
      controls: { drag: { path: true } },
      rules: [{ on: "input.path", do: [{ set: { out: "size(event.cells)", text: "sum(event.cells, it.x) + '/' + last(event.cells).y" } }] }],
    });
    const cells = [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 1, y: 1 },
    ];
    expect(dispatch(game, begin(game), { type: "input.path", cells }).state.vars).toEqual({ out: 3, text: "2/1" });
  });

  test("the pointer's place travels in a tick; aiming needs a clock", () => {
    const game = make({
      clock: { ticksPerSecond: 10 },
      controls: { aim: true },
      rules: [{ on: "tick", when: "event.pointer != null", do: [{ set: { out: "event.pointer.x" } }] }],
    });
    let state = dispatch(game, begin(game), { type: "tick", dir: null, pointer: { x: 1.5, y: 0 } }).state;
    expect(state.vars.out).toBe(1.5);
    state = dispatch(game, state, { type: "tick", dir: null, pointer: null }).state;
    expect(state.vars.out).toBe(1.5);
    expect(problems({ controls: { aim: true } })).toEqual([expect.stringMatching(/^controls\.aim: 'aim' travels in the ticks of a clock/)]);
  });
});

describe("records, functions of each item, and lists kept in the state", () => {
  test("a record is written in braces, read with a dot, and compared by what it holds", () => {
    expect(value("{ x: 1, y: 2 + 1 }.y")).toBe(3);
    expect(value("{ x: 1 } == { x: 1 }")).toBe(true);
    expect(value("keys(merge({ a: 1 }, { b: 2, a: 3 }))")).toEqual(["a", "b"]);
    expect(value("values(merge({ a: 1 }, { b: 2, a: 3 }))")).toEqual([3, 2]);
  });

  test("a text can hold a quote and a new line", () => {
    expect(value("'it\\'s' + \"\\n\" + 'a\\\\b'")).toBe("it's\na\\b");
    expect(problems({ rules: [{ on: "start", do: [{ set: { out: "'a\\qb'" } }] }] })).toEqual([expect.stringMatching(/unknown escape/)]);
  });

  test("an item can be given a name, so that one list can be gone through inside another", () => {
    expect(value("filter([1, 2, 2, 3, 3, 3], n => count([1, 2, 2, 3, 3, 3], m => m == n) == 2)")).toEqual([2, 2]);
    expect(value("map([1, 2], n => sum([10, 20], m => m * n))")).toEqual([30, 60]);
    expect(value("sortBy([3, 1, 2], n => 0 - n)")).toEqual([3, 2, 1]);
    expect(value("most(['a', 'ccc', 'bb'], w => length(w))")).toBe("ccc");
  });

  test("fold carries a value through a list", () => {
    expect(value("fold([1, 2, 3], 10, (total, n) => total + n)")).toBe(16);
    expect(value("fold([4, 5], [], (seen, n) => concat([n], seen))")).toEqual([5, 4]);
  });

  test("a function of each item stands only where a list is gone through, and its names are checked", () => {
    expect(problems({ rules: [{ on: "start", do: [{ set: { out: "n => n" } }] }] })).toEqual([expect.stringMatching(/written as an argument/)]);
    expect(problems({ rules: [{ on: "start", do: [{ set: { out: "length(n => n)" } }] }] })).toEqual([expect.stringMatching(/'length' takes no function/)]);
    expect(problems({ rules: [{ on: "start", do: [{ set: { out: "map([1], n => m)" } }] }] })).toEqual([expect.stringMatching(/unknown name 'm'/)]);
    expect(problems({ rules: [{ on: "start", do: [{ set: { out: "map([1], out => out)" } }] }] })).toEqual([expect.stringMatching(/give it another name/)]);
  });

  test("the state can hold a list; put, indexOf and shuffle make new lists and leave the old one alone", () => {
    const game = make({
      state: { out: 0, text: "", deck: [1, 2, 3, 4, 5, 6, 7, 8] },
      rules: [
        { on: "start", do: [{ set: { deck: "shuffle(deck)" } }] },
        { on: "input.move", do: [{ set: { out: "first(deck)", deck: "slice(deck, 1)" } }] },
      ],
    });
    const start = begin(game);
    const deck = start.vars.deck as number[];
    expect([...deck].sort()).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(deck, "shuffled from the level's seed").not.toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(begin(game).vars.deck, "and the same every time").toEqual(deck);
    const next = dispatch(game, start, { type: "input.move", dir: "up" }).state;
    expect(next.vars.out).toBe(deck[0]);
    expect(next.vars.deck).toEqual(deck.slice(1));
    expect(start.vars.deck, "the state before is untouched").toEqual(deck);
    expect(value("put([1, 2, 3], 1, 'x')")).toEqual([1, "x", 3]);
    expect(value("indexOf(['a', 'b'], 'b') + indexOf(['a'], 'z')")).toBe(0);
  });

  test("a level can give a list to start from, and a seed from the shell deals differently", () => {
    const game = make({ state: { out: 0, text: "", deck: [] }, rules: [{ on: "start", do: [{ set: { deck: "shuffle(deck)" } }] }] });
    const level = loadLevel(game, {
      format: "mulmogamescript-level/0",
      game: "probe",
      title: "t",
      board: { width: 3, height: 2 },
      vars: { deck: [1, 2, 3, 4, 5, 6] },
    });
    const a = startLevel(game, level, { seed: 1 }).vars.deck;
    expect(startLevel(game, level, { seed: 1 }).vars.deck).toEqual(a);
    expect([2, 3, 4, 5].map((seed) => JSON.stringify(startLevel(game, level, { seed }).vars.deck)).some((deck) => deck !== JSON.stringify(a))).toBe(true);
  });

  test("let names a value for the actions after it, and is not state", () => {
    const game = make({
      rules: [{ on: "start", do: [{ let: { twice: "2 * 21" } }, { if: { when: "twice > 40", then: [{ set: { out: "twice" } }] } }] }],
    });
    const state = begin(game);
    expect(state.vars).toEqual({ out: 42, text: "" });
    expect(problems({ rules: [{ on: "start", do: [{ set: { out: "twice" } }, { let: { twice: "1" } }] }] })).toEqual([
      expect.stringMatching(/unknown name 'twice'/),
    ]);
    expect(problems({ rules: [{ on: "start", do: [{ let: { out: "1" } }] }] })).toEqual([expect.stringMatching(/the state already has/)]);
    // A name given again inside an `if` would end with it, leaving the one outside as it was: refused, since that is never what was meant.
    expect(
      problems({
        rules: [{ on: "start", do: [{ let: { n: "1" } }, { if: { when: "true", then: [{ let: { n: "2" } }] } }, { set: { out: "n" } }] }],
      }),
    ).toEqual([expect.stringMatching(/rules\.0\.do\.1\.if\.then\.0\.let\.n: 'let' names 'n' again inside an 'if' or 'each'.*\?:/)]);
    // A new name inside an `if` is fine, and is gone after it.
    const nested = make({
      rules: [
        {
          on: "start",
          do: [{ let: { n: "1" } }, { if: { when: "true", then: [{ let: { m: "n + 1" } }, { set: { text: "'' + m" } }] } }, { set: { out: "n" } }],
        },
      ],
    });
    expect(begin(nested).vars).toEqual({ out: 1, text: "2" });
    expect(problems({ rules: [{ on: "start", do: [{ if: { when: "true", then: [{ let: { m: "1" } }] } }, { set: { out: "m" } }] }] })).toEqual([
      expect.stringMatching(/unknown name 'm'/),
    ]);
  });
});

describe("a level without a map", () => {
  test("a board is empty cells of the size given, and things stand on it", () => {
    const game = make({});
    const state = startLevel(
      game,
      loadLevel(game, { format: "mulmogamescript-level/0", game: "probe", title: "t", board: { width: 5, height: 3 }, things: [{ type: "dot", at: [4, 2] }] }),
    );
    expect([state.width, state.height, state.entities.length]).toEqual([5, 3, 1]);
    expect(() =>
      loadLevel(game, { format: "mulmogamescript-level/0", game: "probe", title: "t", board: { width: 2, height: 2 }, things: [{ type: "dot", at: [4, 2] }] }),
    ).toThrow(/outside the map/);
  });

  test("a game may list no kits, and then uses only the core", () => {
    expect(problems({ kits: [] })).toEqual([]);
    expect(problems({ kits: [], rules: [{ on: "start", do: [{ set: { out: "count(at(cell(0, 0), 'dot'))" } }] }] })).toEqual([
      expect.stringMatching(/the function 'at' belongs to the kit 'grid'.*"kits": \["grid"\]/),
      expect.stringMatching(/the function 'cell' belongs to the kit 'grid'/),
    ]);
    expect(problems({ rules: [{ on: "start", do: [{ "physics.step": {} }] }] })).toEqual([
      expect.stringMatching(/the action 'physics.step' belongs to the kit 'physics'/),
    ]);
    expect(problems({ rules: [{ on: "physics.hit", do: [] }] })).toEqual([expect.stringMatching(/the event 'physics.hit' belongs to the kit 'physics'/)]);
  });
});

describe("events are checked both ways", () => {
  test("a rule that waits for what nobody raises is a mistake, and so is an event nobody waits for", () => {
    expect(problems({ rules: [{ on: "input.mvoe", do: [] }] })).toEqual([
      expect.stringMatching(/rules\.0\.on: nothing raises 'input.mvoe' — events a rule can wait for here: .*input\.move/),
    ]);
    expect(
      problems({
        rules: [
          { on: "start", do: [{ emit: "scored" }] },
          { on: "score", do: [] },
        ],
      }),
    ).toEqual([expect.stringMatching(/rules\.1\.on: nothing raises 'score'/), expect.stringMatching(/rules\.0\.do\.0\.emit: no rule waits for 'scored'/)]);
    expect(problems({ rules: [{ on: "tick", do: [] }] })).toEqual([expect.stringMatching(/only in a game with a clock/)]);
    expect(problems({ rules: [{ on: "start", do: [{ ask: { text: "?", choices: [{ label: "a", emit: "yes" }] } }] }] })).toEqual([
      expect.stringMatching(/ask\.choices\.0\.emit: no rule waits for 'yes'/),
    ]);
  });

  test("what a procedure sets, sounds and spawns is checked like a rule's", () => {
    expect(
      problems({
        procedures: { p: { do: [{ set: { nope: "1" } }, { sound: "ding" }, { spawn: { type: "ghost", at: "{ x: 0, y: 0 }" } }] } },
        rules: [{ on: "start", do: [{ call: "p" }] }],
      }),
    ).toEqual([
      expect.stringMatching(/procedures\.p\.do\.0\.set\.nope: 'nope' is not declared in state/),
      expect.stringMatching(/procedures\.p\.do\.1\.sound: unknown sound 'ding'/),
      expect.stringMatching(/procedures\.p\.do\.2\.spawn\.type: unknown archetype 'ghost'/),
    ]);
  });
});

describe("messages that go on", () => {
  test("a message can raise an event once it is read, and a choice can carry values", () => {
    const game = make({
      data: {
        ways: [
          { label: "North", to: 7 },
          { label: "South", to: 9 },
        ],
      },
      rules: [
        { on: "start", do: [{ say: { text: "One.", then: "more" } }] },
        { on: "more", do: [{ ask: { text: "Where?", choices: { in: "data.ways", as: "w", label: "{w.label}", emit: "go", with: { to: "w.to" } } } }] },
        { on: "go", do: [{ set: { out: "event.to" } }] },
      ],
    });
    let state = begin(game);
    expect(state.messages.map((m) => m.text)).toEqual(["One."]);
    state = dispatch(game, state, { type: "input.confirm" }).state;
    expect(state.messages[0]?.choices?.map((c) => c.label)).toEqual(["North", "South"]);
    state = dispatch(game, state, { type: "input.choose", index: 1 }).state;
    expect(state.vars.out).toBe(9);
    expect(state.messages).toEqual([]);
  });
});

describe("a script cannot take all the memory", () => {
  const run = (rules: unknown[], extra: Record<string, unknown> = {}) => {
    const game = make({ ...extra, rules });
    const start = begin(game);
    return dispatch(game, start, { type: "input.move", dir: "up" });
  };

  test("a text that doubles is stopped", () => {
    const result = run([{ on: "input.move", do: [{ set: { text: "'ab'" } }, { each: { in: "range(30)", do: [{ set: { text: "text + text" } }] } }] }]);
    expect(result.changed).toBe(false);
    expect(result.error).toMatch(/text of \d+ characters; the most is 16384/);
  });

  test("spawning without end is stopped", () => {
    const result = run([{ on: "input.move", do: [{ each: { in: "range(5000)", do: [{ spawn: { type: "dot", at: "{ x: 0, y: 0 }" } }] } }] }]);
    expect(result.error).toMatch(/more than 4096 entities/);
  });

  test("a list of lists that keeps growing is stopped by the size of the state", () => {
    const result = run(
      [
        {
          on: "input.move",
          do: [
            { set: { big: "map(range(9000), n => 'a long piece of text to fill the state with, again and again')" } },
            { set: { big: "map(range(8), n => big)" } },
          ],
        },
      ],
      { state: { out: 0, text: "", big: [] } },
    );
    expect(result.error).toMatch(/the state grew past/);
  });
});

describe("looking at a state does not change it", () => {
  test("music, the HUD and a view that draw a random number leave the state's randomness alone", () => {
    const game = make({
      music: "pick(['a', 'b'])",
      sounds: { a: { tone: { freq: 440, ms: 100 } }, b: { notes: [{ freq: 220, ms: 100 }, { rest: 50 }] } },
      hud: [{ label: "Dice", value: "random(6)" }],
      archetypes: { ...base.archetypes, dot: { components: { n: 0 }, view: { shape: "circle", color: "#ffffff", text: { value: "random(9)" } } } },
    });
    const state = begin(game);
    const before = JSON.stringify(state);
    expect(["a", "b"]).toContain(musicOf(game, state));
    hudValues(game, state);
    resolveView(game, state, state.entities[0]!);
    expect(JSON.stringify(state)).toBe(before);
  });
});

describe("angles and powers that are the same on every machine", () => {
  test("sin, cos and atan2 agree with the usual ones to the last few digits, and are exact where it matters", () => {
    const angles = Array.from({ length: 401 }, (_unused, i) => (i - 200) * 0.05);
    const sines = value("map(range(401), i => sin((i - 200) * 0.05))") as number[];
    const cosines = value("map(range(401), i => cos((i - 200) * 0.05))") as number[];
    angles.forEach((angle, i) => {
      expect(Math.abs(sines[i]! - Math.sin(angle))).toBeLessThan(4e-15);
      expect(Math.abs(cosines[i]! - Math.cos(angle))).toBeLessThan(4e-15);
    });
    expect(value("[sin(0), cos(0), atan2(0, 1), atan2(0, 0), atan2(1, 0) == pi() / 2, atan2(0, -1) == pi()]")).toEqual([0, 1, 0, 0, true, true]);
    const turns = value("map(range(62), i => atan2(sin(i * 0.1 - 3.1), cos(i * 0.1 - 3.1)))") as number[];
    turns.forEach((angle, i) => expect(Math.abs(angle - (i * 0.1 - 3.1))).toBeLessThan(1e-13));
    // Written with + - * / and the square root only, so these digits are the same wherever the game runs.
    expect(value("[sin(1), cos(1), atan2(1, 2)]")).toMatchInlineSnapshot(`
      [
        0.8414709848078965,
        0.5403023058681397,
        0.4636476090008061,
      ]
    `);
  });

  test("hypot and pow, and what they refuse", () => {
    expect(value("[hypot(3, 4), pow(2, 10), pow(2, -2), pow(5, 0)]")).toEqual([5, 1024, 0.25, 1]);
    const game = make({ rules: [{ on: "input.move", do: [{ set: { out: "pow(2, 0.5)" } }] }] });
    expect(dispatch(game, begin(game), { type: "input.move", dir: "up" }).error).toMatch(/whole number/);
    const text = make({ rules: [{ on: "input.move", do: [{ set: { out: "sin('a')" } }] }] });
    expect(dispatch(text, begin(text), { type: "input.move", dir: "up" }).error).toMatch(/sin\(angle\) needs a number/);
  });
});

describe("lists grow and shrink, loops and procedures end early", () => {
  test("push and removeAt make new lists", () => {
    expect(value("push([1, 2], 3)")).toEqual([1, 2, 3]);
    expect(value("removeAt(['a', 'b', 'c'], 1)")).toEqual(["a", "c"]);
    expect(value("removeAt([1], 5)")).toEqual([1]);
  });

  test("break ends the loop it is in, and no more", () => {
    const game = make({
      rules: [
        {
          on: "start",
          do: [
            {
              each: {
                in: "range(3)",
                as: "a",
                do: [{ each: { in: "range(10)", as: "b", do: [{ if: { when: "b == 2", then: [{ break: true }] } }, { set: { out: "out + 1" } }] } }],
              },
            },
            { set: { text: "'after'" } },
          ],
        },
      ],
    });
    expect(begin(game).vars).toEqual({ out: 6, text: "after" });
  });

  test("return ends the procedure, and what called it goes on; in a rule it ends the rule only", () => {
    const game = make({
      procedures: {
        firstBig: {
          args: ["list"],
          do: [{ each: { in: "list", as: "n", do: [{ if: { when: "n > 4", then: [{ set: { out: "n" } }, { return: true }] } }] } }, { set: { out: "-1" } }],
        },
      },
      rules: [
        {
          on: "start",
          do: [
            { call: { name: "firstBig", with: { list: "[1, 7, 9]" } } },
            { set: { text: "'went on'" } },
            { return: true },
            { set: { text: "'not reached'" } },
          ],
        },
        { on: "start", do: [{ set: { out: "out + 100" } }] },
      ],
    });
    expect(begin(game).vars).toEqual({ out: 107, text: "went on" });
  });
});

describe("the interface a script declares", () => {
  const shown = {
    controls: {
      dpad: true,
      drop: { on: "dot" },
      buttons: {
        fire: { label: "Fire {out}", keys: ["f"], when: "out < 2", release: true },
        wait: { label: "Wait", keys: ["w"] },
      },
    },
    data: {
      goods: [
        { name: "Rope", cost: 3 },
        { name: "Lamp", cost: 5 },
      ],
    },
    hud: [
      { label: "Out", value: "out", bar: { max: "4", color: "#ff0000" } },
      { label: "Late", value: "out", when: "out > 1" },
    ],
    panels: {
      shop: { title: "Shop ({out})", when: "out < 3", items: { in: "data.goods", as: "g", label: "{g.name} {g.cost}", emit: "buy", with: { cost: "g.cost" } } },
    },
    rules: [
      { on: "input.button", do: [{ set: { out: "out + 1" } }, { toast: "Now {out + 1}" }] },
      { on: "input.release", do: [{ set: { text: "event.name" } }] },
      { on: "buy", do: [{ set: { out: "event.cost" } }] },
      { on: "input.drop", do: [{ set: { text: "'' + event.from.x + '>' + event.to.x" } }] },
    ],
  };

  test("a button is there only while its `when` holds, its label is filled in, and a press at another time does nothing", () => {
    const game = make(shown);
    let state = begin(game);
    expect(buttonsOf(game, state)).toEqual([
      { name: "fire", label: "Fire 0", keys: ["f"], release: true },
      { name: "wait", label: "Wait", keys: ["w"], release: false },
    ]);
    expect(dispatch(game, state, { type: "input.release", name: "fire" }).state.vars.text).toBe("fire");
    state = dispatch(game, dispatch(game, state, { type: "input.button", name: "fire" }).state, { type: "input.button", name: "fire" }).state;
    expect(state.vars.out).toBe(2);
    expect(buttonsOf(game, state).map((button) => button.name)).toEqual(["wait"]);
    expect(dispatch(game, state, { type: "input.button", name: "fire" }).changed).toBe(false);
    expect(dispatch(game, state, { type: "input.release", name: "fire" }).changed).toBe(false);
    // The solver tries only what is there.
    expect(inputsFor(game, state).filter((input) => input.type === "input.button")).toEqual([{ type: "input.button", name: "wait" }]);
    // And, of a button that says so, letting it go.
    expect(inputsFor(game, begin(game)).filter((input) => input.name === "fire")).toEqual([
      { type: "input.button", name: "fire" },
      { type: "input.release", name: "fire" },
    ]);
  });

  test("an entity carried by a panel item is the one in the state being changed, not the one given", () => {
    const game = make({
      panels: { bag: { items: { in: "entities('dot')", as: "d", label: "Dot", emit: "picked", with: { target: "d" } } } },
      rules: [{ on: "picked", do: [{ update: { entity: "event.target", set: { n: "7" } } }] }],
    });
    const state = begin(game);
    const before = JSON.stringify(state);
    const result = dispatch(game, state, { type: "input.pick", panel: "bag", index: 0 });
    expect(JSON.stringify(state), "the state given is untouched").toBe(before);
    expect(result.state.entities.map((e) => e.c.n)).toEqual([7, 0]);
  });

  test("an expression of the interface that fails is an error of that input, not a crash", () => {
    const button = make({
      controls: { dpad: true, buttons: { go: { label: "Go", keys: ["g"], when: "pow(2, 0.5) > 0" } } },
      rules: [{ on: "input.button", do: [] }],
    });
    expect(dispatch(button, begin(button), { type: "input.button", name: "go" }).error).toMatch(/whole number/);
    const panel = make({ panels: { bag: { items: { in: "[1]", as: "n", label: "{pow(2, 0.5)}", emit: "used" } } }, rules: [{ on: "used", do: [] }] });
    expect(dispatch(panel, begin(panel), { type: "input.pick", panel: "bag", index: 0 }).error).toMatch(/whole number/);
  });

  test("a toast is a notice of that input, not state", () => {
    const game = make(shown);
    const result = dispatch(game, begin(game), { type: "input.button", name: "wait" });
    expect(result.toasts).toEqual(["Now 2"]);
    expect(JSON.stringify(result.state)).not.toContain("Now 2");
  });

  test("a game says where its read-outs, buttons and panels go, how large they are and how they look", () => {
    const game = make({
      controls: {
        dpad: true,
        tools: "bottom-right",
        buttons: { go: { label: "Go", place: "bottom-left", size: "large", shape: "circle", color: "#aa0000" }, wait: { label: "Wait" } },
      },
      hud: [
        { label: "Out", value: "out", place: "top", size: "large", color: "#ffee00" },
        { label: "Plain", value: "out" },
      ],
      panels: { shop: { place: "right", layout: "list", items: { in: "[1]", as: "g", label: "{g}", emit: "buy" } } },
      theme: { font: "serif", accent: "#00aa88", button: "#223344", buttonText: "#ffffff", buttonShape: "pill", readout: "plate" },
      rules: [
        { on: "input.button", do: [] },
        { on: "buy", do: [] },
      ],
    });
    const state = begin(game);
    expect(hudValues(game, state)).toEqual([
      { label: "Out", value: "0", place: "top", size: "large", color: "#ffee00" },
      { label: "Plain", value: "0" },
    ]);
    expect(buttonsOf(game, state)).toEqual([
      { name: "go", label: "Go", keys: [], release: false, place: "bottom-left", size: "large" },
      { name: "wait", label: "Wait", keys: [], release: false },
    ]);
    expect(panelsOf(game, state)[0]).toMatchObject({ name: "shop", place: "right", layout: "list" });
    expect(game.theme).toMatchObject({ font: "serif", buttonShape: "pill", readout: "plate" });
    // A place, a size or a look that does not exist is refused with the ones that do.
    expect(problems({ hud: [{ label: "Out", value: "out", place: "middle" }] }).join()).toContain("top-left");
    expect(problems({ hud: [{ label: "Out", value: "out", size: "huge" }] }).join()).toContain("large");
    expect(problems({ theme: { font: "comic" } }).join()).toContain("serif");
  });

  test("`pop` shows words at a place for a moment: they leave with the input, like a sound, and are never state", () => {
    const game = make({
      rules: [
        {
          on: "input.move",
          do: [
            { set: { out: "out + 3" } },
            { pop: { at: "{ x: 1, y: 0 }", text: "+{out}", color: "#ffee00" } },
            { pop: { at: "first(filter('dot', d => d.pos.x == 0))", text: "hit" } },
          ],
        },
      ],
    });
    const result = dispatch(game, begin(game), { type: "input.move", dir: "left" });
    expect(result.pops).toEqual([
      { x: 1, y: 0, text: "+3", color: "#ffee00" },
      { x: 0, y: 0, text: "hit", color: "#ffffff" },
    ]);
    expect(JSON.stringify(result.state)).not.toContain("hit");
    expect(problems({ rules: [{ on: "input.move", do: [{ pop: { at: "nowhere", text: "x" } }] }] }).join()).toContain("nowhere");
  });

  test("a play can end neither won nor lost, its message filled in from the state; `best` is what the shell keeps the highest of", () => {
    const game = make({
      best: "out * 2",
      rules: [{ on: "input.move", do: [{ set: { out: "out + 4" } }] }],
      outcomes: [{ result: "end", when: "out >= 8", message: "{out} points, {out > 9 ? 'a lot' : 'enough'}" }],
    });
    const one = dispatch(game, begin(game), { type: "input.move", dir: "left" }).state;
    expect(one.outcome).toBeNull();
    expect(bestOf(game, one)).toBe(8);
    const two = dispatch(game, one, { type: "input.move", dir: "left" }).state;
    expect(two.outcome).toEqual({ result: "end", message: "8 points, enough" });
    expect(dispatch(game, two, { type: "input.move", dir: "left" }).changed, "over is over").toBe(false);
    expect(bestOf(make({}), begin(make({})))).toBeNull();
    expect(problems({ outcomes: [{ result: "end", when: "out > 1", message: "{nothing} points" }] }).join()).toContain("nothing");
    expect(problems({ best: "nothing" }).join()).toContain("nothing");
    expect(problems({ outcomes: [{ result: "draw", when: "out > 1", message: "x" }] }).join()).toContain("end");
  });

  test("a read-out can be a gauge, and can be there only at times", () => {
    const game = make(shown);
    const state = begin(game);
    expect(hudValues(game, state)).toEqual([{ label: "Out", value: "0", bar: { fraction: 0, color: "#ff0000" } }]);
    const later = dispatch(game, state, { type: "input.pick", panel: "shop", index: 0 }).state;
    expect(hudValues(game, later)).toEqual([
      { label: "Out", value: "3", bar: { fraction: 0.75, color: "#ff0000" } },
      { label: "Late", value: "3" },
    ]);
  });

  test("a panel lists items as buttons; picking one raises its event with what it carries", () => {
    const game = make(shown);
    const state = begin(game);
    expect(panelsOf(game, state)).toEqual([
      {
        name: "shop",
        title: "Shop (0)",
        items: [
          { label: "Rope 3", event: "buy", with: { cost: 3 } },
          { label: "Lamp 5", event: "buy", with: { cost: 5 } },
        ],
      },
    ]);
    expect(inputsFor(game, state)).toContainEqual({ type: "input.pick", panel: "shop", index: 1 });
    const bought = dispatch(game, state, { type: "input.pick", panel: "shop", index: 1 }).state;
    expect(bought.vars.out).toBe(5);
    expect(panelsOf(game, bought), "gone once its `when` fails").toEqual([]);
    expect(dispatch(game, bought, { type: "input.pick", panel: "shop", index: 0 }).changed).toBe(false);
    expect(dispatch(game, state, { type: "input.pick", panel: "shop", index: 7 }).changed).toBe(false);
  });

  test("a button or a panel item that is not `enabled` is still shown, cannot be pressed, and is not an input the solver lists", () => {
    const game = make({
      controls: { buttons: { hire: { label: "Hire {out + 2}", enabled: "out >= 2" }, earn: { label: "Earn" } } },
      data: shown.data,
      panels: { shop: { items: { in: "data.goods", as: "g", label: "{g.name} {g.cost}", enabled: "out >= g.cost", emit: "buy", with: { cost: "g.cost" } } } },
      rules: [
        { on: "input.button", do: [{ set: { out: "event.name == 'earn' ? out + 3 : out - 2", text: "event.name" } }] },
        { on: "buy", do: [{ set: { out: "out - event.cost" } }] },
      ],
    });
    const poor = begin(game);
    // Both are there, with their prices; what cannot be paid for says so.
    expect(buttonsOf(game, poor)).toEqual([
      { name: "hire", label: "Hire 2", keys: [], release: false, disabled: true },
      { name: "earn", label: "Earn", keys: [], release: false },
    ]);
    expect(panelsOf(game, poor)[0]!.items).toEqual([
      { label: "Rope 3", event: "buy", with: { cost: 3 }, disabled: true },
      { label: "Lamp 5", event: "buy", with: { cost: 5 }, disabled: true },
    ]);
    expect(dispatch(game, poor, { type: "input.button", name: "hire" }).changed).toBe(false);
    expect(dispatch(game, poor, { type: "input.pick", panel: "shop", index: 0 }).changed).toBe(false);
    expect(inputsFor(game, poor)).toEqual([{ type: "input.button", name: "earn" }]);
    // Three coins buy the rope or the hire, not the lamp.
    const paid = dispatch(game, poor, { type: "input.button", name: "earn" }).state;
    expect(buttonsOf(game, paid)[0]).toEqual({ name: "hire", label: "Hire 5", keys: [], release: false });
    expect(panelsOf(game, paid)[0]!.items.map((item) => item.disabled ?? false)).toEqual([false, true]);
    expect(inputsFor(game, paid)).toEqual([
      { type: "input.button", name: "hire" },
      { type: "input.button", name: "earn" },
      { type: "input.pick", panel: "shop", index: 0 },
    ]);
    expect(dispatch(game, paid, { type: "input.pick", panel: "shop", index: 0 }).state.vars.out).toBe(0);
    expect(dispatch(game, paid, { type: "input.pick", panel: "shop", index: 1 }).changed).toBe(false);
    // The names in `enabled` are checked when the game is loaded, like any other expression.
    expect(problems({ controls: { buttons: { go: { label: "Go", enabled: "nothing > 1" } } }, rules: [{ on: "input.button", do: [] }] }).join()).toMatch(
      /controls\.buttons\.go\.enabled/,
    );
    expect(
      problems({ panels: { shop: { items: { in: "[1]", as: "g", label: "{g}", enabled: "h > 1", emit: "buy" } } }, rules: [{ on: "buy", do: [] }] }).join(),
    ).toMatch(/panels\.shop\.items\.enabled/);
  });

  test("a drop carries two places that need not be whole cells", () => {
    const game = make(shown);
    const state = dispatch(game, begin(game), { type: "input.drop", from: { x: 0.25, y: 0 }, to: { x: 2.5, y: 1 } }).state;
    expect(state.vars.text).toBe("0.25>2.5");
  });

  test("a drop says what may be picked up, and what travels with it; the state is not touched until the script answers", () => {
    const rules = [{ on: "input.drop", do: [{ set: { out: "out + 1" } }] }];
    // Without `when` or `with`, the entity under the pointer is carried, alone; a game without drops carries nothing.
    const plain = make({ controls: { drop: { on: "dot" } }, rules });
    const first = begin(plain, ["d#d", "..d"]);
    const [left, wall, right, low] = first.entities.map((e) => e.id);
    expect(carriedOf(plain, first, left!)).toEqual([left]);
    expect(carriedOf(plain, first, wall!), "not of the archetype that is dropped").toEqual([]);
    expect(carriedOf(plain, first, 999), "no such entity").toEqual([]);
    expect(carriedOf(make({}), first, left!)).toEqual([]);
    // `when` refuses an entity; `with` names the others that go along: here every dot further right in the same row.
    const runs = make({
      controls: { drop: { on: "dot", when: "it.pos.y == 0", with: "filter('dot', d => d.pos.y == it.pos.y && d.pos.x > it.pos.x)" } },
      rules,
    });
    const state = begin(runs, ["d#d", "..d"]);
    expect(carriedOf(runs, state, left!)).toEqual([left, right]);
    expect(carriedOf(runs, state, right!)).toEqual([right]);
    expect(carriedOf(runs, state, low!), "`when` says no").toEqual([]);
    // One entity is as good as a list of one, the carried one is not named twice, and what is not an entity is left out.
    const one = (along: string) => carriedOf(make({ controls: { drop: { on: "dot", with: along } }, rules }), state, left!);
    expect(one("most('dot', d => d.pos.x + d.pos.y)")).toEqual([left, low]);
    expect(one("entities('*')"), "any archetype may travel along").toEqual([left, wall, right, low]);
    expect(one("[it, 3, null, 'dot']")).toEqual([left]);
    expect(JSON.stringify(state), "asking changes nothing").toBe(JSON.stringify(begin(runs, ["d#d", "..d"])));
  });

  test("what the interface names is checked when the game is loaded", () => {
    expect(problems({ ...shown, controls: { ...shown.controls, drop: { on: "ghost" } } })).toEqual([
      expect.stringMatching(/controls\.drop\.on: unknown archetype 'ghost'/),
    ]);
    expect(
      problems({ ...shown, controls: { ...shown.controls, drop: { on: "dot", when: "it.n > nope", with: "filter('dot', d => d.n > other.n)" } } }),
    ).toEqual([expect.stringMatching(/controls\.drop\.when.*unknown name 'nope'/), expect.stringMatching(/controls\.drop\.with.*unknown name 'other'/)]);
    expect(
      problems({ controls: { dpad: true, buttons: { go: { label: "{nope}", keys: ["g"], when: "missing > 1" } } }, rules: [{ on: "input.button", do: [] }] }),
    ).toEqual([
      expect.stringMatching(/controls\.buttons\.go\.label.*unknown name 'nope'/),
      expect.stringMatching(/controls\.buttons\.go\.when.*unknown name 'missing'/),
    ]);
    expect(problems({ panels: { bag: { items: { in: "[1]", as: "n", label: "{m}", emit: "used" } } } })).toEqual([
      expect.stringMatching(/panels\.bag\.items\.label.*unknown name 'm'/),
      expect.stringMatching(/used/),
    ]);
    expect(problems({ hud: [{ label: "x", value: "out", bar: { max: "top" }, when: "nope" }] })).toEqual([
      expect.stringMatching(/hud\.0\.bar\.max.*unknown name 'top'/),
      expect.stringMatching(/hud\.0\.when.*unknown name 'nope'/),
    ]);
  });

  test("a message can carry a face from a sheet", () => {
    const sheets = { assets: { sheets: { faces: { src: "faces.png", cell: 64 } } }, data: { face: { Ann: 1 } } };
    const game = make({
      ...sheets,
      rules: [
        {
          on: "start",
          do: [
            { say: { who: "Ann", text: "Hello.", portrait: { sheet: "faces", frame: "data.face.Ann" } } },
            { say: { text: "Nobody.", portrait: { sheet: "faces", frame: "null" } } },
          ],
        },
      ],
    });
    expect(begin(game).messages).toEqual([{ who: "Ann", text: "Hello.", portrait: { sheet: "faces", frame: 1 } }, { text: "Nobody." }]);
    // A sheet that does not exist is found when the game is loaded — in a rule, in a procedure, in `say` and in `ask`.
    const face = { sheet: "masks", frame: "0" };
    expect(
      problems({
        ...sheets,
        procedures: { greet: { do: [{ ask: { text: "?", portrait: face, choices: [{ label: "Yes", emit: "yes" }] } }] } },
        rules: [
          { on: "input.move", do: [{ say: { text: "x", portrait: face } }, { call: "greet" }] },
          { on: "yes", do: [] },
        ],
      }),
    ).toEqual([
      "rules.0.do.0.say.portrait.sheet: unknown sheet 'masks' — sheets in assets: faces",
      "procedures.greet.do.0.ask.portrait.sheet: unknown sheet 'masks' — sheets in assets: faces",
    ]);
  });

  test("an entity made at a place with a height keeps the height", () => {
    const made = (at: string) => {
      const game = make({ rules: [{ on: "start", do: [{ spawn: { type: "wall", at } }] }] });
      return begin(game, ["..."]).entities[0]!.c.pos;
    };
    expect(made("{ x: 1, y: 0, z: 2.5 }")).toEqual({ x: 1, y: 0, z: 2.5 });
    expect(made("{ x: 1, y: 0 }")).toEqual({ x: 1, y: 0 });
    expect(made("{ x: 1, y: 0, z: 'high', w: 3 }")).toEqual({ x: 1, y: 0 });
  });
});

describe("how an entity is turned, sized and seen through", () => {
  const drawn = (view: Record<string, unknown>, components: Record<string, unknown> = { n: 0 }, extra: Record<string, unknown> = {}) => {
    const game = make({ ...extra, archetypes: { ...base.archetypes, dot: { components, view: { shape: "circle", color: "#ffffff", ...view } } } });
    const state = begin(game, ["d"]);
    return resolveView(game, state, state.entities[0]!);
  };

  test("left out, an entity is drawn as it is", () => {
    expect(drawn({})).toMatchObject({ angle: 0, scale: 1, opacity: 1, flipX: false, flipY: false, stand: false });
    expect(drawn({}).bar).toBeUndefined();
  });

  test("each is an expression of the entity and the state, kept within what can be drawn", () => {
    const view = drawn({ angle: "it.a + pi()", scale: "it.n * 2", opacity: "out + 0.25", flipX: "it.n > 1", flipY: "false" }, { n: 3, a: 1 });
    expect(view).toMatchObject({ angle: 1 + Math.PI, scale: 6, opacity: 0.25, flipX: true, flipY: false });
    expect(drawn({ scale: "100", opacity: "7" })).toMatchObject({ scale: 16, opacity: 1 });
    expect(drawn({ opacity: "-1", angle: "'east'" })).toMatchObject({ opacity: 0, angle: 0 });
  });

  test("a state of the view can turn and fade it too; later ones win", () => {
    const view = drawn(
      {
        opacity: "1",
        states: [
          { when: "it.n > 0", opacity: "0.5", angle: "2" },
          { when: "it.n > 1", angle: "3" },
        ],
      },
      { n: 2 },
    );
    expect(view).toMatchObject({ opacity: 0.5, angle: 3 });
  });

  test("a gauge over an entity is filled to value / max, and is there only while its `when` holds", () => {
    expect(drawn({ bar: { value: "it.hp", max: "it.most" } }, { hp: 3, most: 4 }).bar).toEqual({ fraction: 0.75, color: "#9ece6a", back: "#1a1b26" });
    expect(drawn({ bar: { value: "it.hp", max: "it.most", color: "#ff0000", when: "it.hp < it.most" } }, { hp: 4, most: 4 }).bar).toBeUndefined();
    expect(drawn({ bar: { value: "9", max: "4" } }).bar?.fraction).toBe(1);
    expect(drawn({ bar: { value: "1", max: "0" } }).bar?.fraction).toBe(0);
  });

  test("their names are checked when the game is loaded", () => {
    const withView = (view: Record<string, unknown>) => ({
      archetypes: { ...base.archetypes, dot: { components: { n: 0 }, view: { shape: "circle", color: "#ffffff", ...view } } },
    });
    expect(problems(withView({ angle: "it.a + spin", bar: { value: "hp", max: "1" }, states: [{ when: "true", opacity: "glow" }] }))).toEqual([
      expect.stringMatching(/archetypes\.dot\.view\.angle.*unknown name 'spin'/),
      expect.stringMatching(/archetypes\.dot\.view\.bar\.value.*unknown name 'hp'/),
      expect.stringMatching(/archetypes\.dot\.view\.states\.0\.opacity.*unknown name 'glow'/),
    ]);
  });

  test("a solid shape has a height and a width of its own; a flat one has no height", () => {
    expect(drawn({ shape: "box", size: 0.8, width: 0.4, height: 0.2 })).toMatchObject({ shape: "box", size: 0.8, width: 0.4, height: 0.2 });
    expect(drawn({ shape: "cone", size: 0.6 })).toMatchObject({ width: 0.6, height: 0.6 });
    expect(drawn({ shape: "circle", size: 0.6, height: 2 })).toMatchObject({ width: 0.6, height: 0 });
    const car = drawn({ shape: "box", inner: { shape: "sphere", color: "#000000", size: 0.3, height: 0.1 }, states: [{ when: "it.n == 0", height: 1.5 }] });
    expect(car).toMatchObject({ height: 1.5, inner: { shape: "sphere", size: 0.3, width: 0.3, height: 0.1 } });
    expect(drawn({ shape: "box", inner: { shape: "ring", color: "#000000" } }).inner).toMatchObject({ size: 0.4, height: 0 });
    expect(problems({ archetypes: { ...base.archetypes, dot: { view: { shape: "pyramid", color: "#ffffff" } } } })).toEqual([
      expect.stringMatching(/archetypes\.dot\.view\.shape/),
    ]);
  });

  test("a place can have a height, which the grid does not mind", () => {
    const game = make({
      rules: [{ on: "start", do: [{ update: { entity: "'dot'", set: { pos: "{ x: 1, y: 0, z: 2 }" } } }, { set: { out: "count(at(cell(1, 0), 'dot'))" } }] }],
    });
    const state = begin(game, ["d.."]);
    expect(state.entities[0]!.c.pos).toEqual({ x: 1, y: 0, z: 2 });
    expect(state.vars.out).toBe(1);
  });
});

describe("the camera and the shake", () => {
  test("zoom is an expression of the state, held between a quarter and four", () => {
    const game = make({ camera: { zoom: "out > 0 ? 2 : 1" }, rules: [{ on: "input.move", do: [{ set: { out: "out + 1" } }] }] });
    const state = begin(game);
    expect(cameraOf(game, state)).toEqual({ zoom: 1 });
    expect(cameraOf(game, dispatch(game, state, { type: "input.move", dir: "up" }).state)).toEqual({ zoom: 2 });
    expect(cameraOf(make({ camera: { zoom: "99" } }), state)).toEqual({ zoom: 4 });
    expect(cameraOf(make({}), state)).toEqual({ zoom: 1 });
    expect(problems({ camera: { zoom: "near" } })).toEqual([expect.stringMatching(/camera\.zoom.*unknown name 'near'/)]);
    expect(problems({ camera: { follow: "ghost" } })).toEqual([expect.stringMatching(/camera\.follow.*ghost/)]);
    expect(problems({ camera: { tilt: 40 } })).toEqual([]);
  });

  test("a camera that chases looks the way an expression of the followed entity says", () => {
    const chasing = {
      camera: { follow: "dot", chase: { angle: "it.a + out", distance: 3 } },
      archetypes: { ...base.archetypes, dot: { components: { a: 0.5 }, view: { shape: "box", color: "#ffffff" } } },
      rules: [{ on: "input.move", do: [{ set: { out: "out + 1" } }] }],
    };
    const game = make(chasing);
    const state = begin(game, ["d"]);
    expect(cameraOf(game, state)).toEqual({ zoom: 1, heading: 0.5 });
    expect(cameraOf(game, dispatch(game, state, { type: "input.move", dir: "up" }).state)).toEqual({ zoom: 1, heading: 1.5 });
    expect(cameraOf(game, begin(game, ["."])), "nothing to follow: nothing to look along").toEqual({ zoom: 1 });
    expect(problems({ ...chasing, camera: { follow: "dot", chase: { angle: "it.a + spin" } } })).toEqual([
      expect.stringMatching(/camera\.chase\.angle.*unknown name 'spin'/),
    ]);
    expect(problems({ camera: { chase: { angle: "0" } } })).toEqual([expect.stringMatching(/camera\.chase.*needs `follow`/)]);
    // Looking level from where the entity stands, or a little behind: its own eyes.
    expect(problems({ ...chasing, camera: { follow: "dot", chase: { angle: "it.a", distance: 0, height: 0.5, level: true } } })).toEqual([]);
    expect(problems({ ...chasing, camera: { follow: "dot", chase: { angle: "it.a", distance: -1 } } })).toEqual([
      expect.stringMatching(/camera\.chase\.distance/),
    ]);
  });

  test("a camera chases only while its `when` holds; otherwise the map is seen from above", () => {
    const game = make({
      camera: { follow: "dot", chase: { angle: "it.a", distance: 0, when: "out % 2 == 0" } },
      archetypes: { ...base.archetypes, dot: { components: { a: 0.5 }, view: { shape: "box", color: "#ffffff" } } },
      rules: [{ on: "input.move", do: [{ set: { out: "out + 1" } }] }],
    });
    const state = begin(game, ["d"]);
    expect(cameraOf(game, state)).toEqual({ zoom: 1, heading: 0.5 });
    const above = dispatch(game, state, { type: "input.move", dir: "up" }).state;
    expect(cameraOf(game, above)).toEqual({ zoom: 1, heading: 0.5, above: true });
    expect(cameraOf(game, dispatch(game, above, { type: "input.move", dir: "up" }).state)).toEqual({ zoom: 1, heading: 0.5 });
    expect(problems({ camera: { follow: "wall", chase: { angle: "0", when: "hidden" } } })).toEqual([
      expect.stringMatching(/camera\.chase\.when.*unknown name 'hidden'/),
    ]);
    expect(problems({ theme: { sky: "#a9d6ee" } })).toEqual([]);
  });

  test("a shake is of one input, the hardest asked for, and is not state", () => {
    const game = make({ rules: [{ on: "input.move", do: [{ shake: 0.2 }, { shake: 0.7 }, { shake: 0.4 }, { set: { out: "out + 1" } }] }] });
    const result = dispatch(game, begin(game), { type: "input.move", dir: "up" });
    expect(result.shake).toBe(0.7);
    expect(JSON.stringify(result.state)).not.toContain("shake");
  });
});

describe("looking entities up within one expression", () => {
  test("asked many times, the answers are those of a search: in order, with entities of several cells, and fresh after every action", () => {
    const game = make({
      archetypes: { ...base.archetypes, slab: { components: { cells: { w: 2, h: 1 } }, view: { shape: "square", color: "#888888" } } },
      legend: { ".": [], d: "dot", "#": "wall", s: "slab", b: ["dot", "wall"] },
      state: { out: 0, text: "", seen: [] },
      rules: [
        {
          on: "start",
          do: [
            // Every cell asked about in one expression: from the third question on they are answered from the index.
            { set: { seen: "map(range(8), i => map(at(cell(i % 4, floor(i / 4))), e => e.type))" } },
            { set: { out: "sum(range(8), i => count('dot') + count('wall') + size(at(cell(i % 4, floor(i / 4)), 'dot')))" } },
            // Between two expressions an action moves a dot: the next expression must not see the old places.
            { update: { entity: "first(entities('dot'))", set: { pos: "{ x: 3, y: 1 }" } } },
            { set: { text: "join(map(range(4), i => size(at(cell(i, 1)))), '')" } },
          ],
        },
      ],
    });
    const state = begin(game, ["dbs.", "#..."]);
    expect(state.vars.seen).toEqual([["dot"], ["dot", "wall"], ["slab"], ["slab"], ["wall"], [], [], []]);
    expect(state.vars.out).toBe(8 * (2 + 2) + 2);
    expect(state.vars.text).toBe("1001");
    // Off the board there is nothing, as before.
    expect(value("sum(range(6), i => size(at(cell(i - 3, -1))))")).toBe(0);
  });
});

describe("what JSON invites is accepted", () => {
  test("a number or true/false where an expression goes is that value", () => {
    const game = make({
      state: { out: 0, text: "", lit: false },
      clock: { ticksPerSecond: 10 },
      rules: [
        { on: "start", when: true, do: [{ set: { lit: true, out: 7 } }, { after: { ticks: 2, emit: "late" } }] },
        { on: "late", do: [{ set: { out: -1.5 } }] },
        { on: "tick", when: false, do: [{ set: { out: 99 } }] },
      ],
    });
    // The loaded game holds expressions as strings, however they were written.
    expect(game.rules[0]!.when).toBe("true");
    expect(game.rules[0]!.do[0]).toEqual({ set: { lit: "true", out: "7" } });
    let state = begin(game);
    expect(state.vars).toMatchObject({ lit: true, out: 7 });
    for (let i = 0; i < 2; i++) state = dispatch(game, state, { type: "tick", dir: null }).state;
    expect(state.vars.out).toBe(-1.5);
  });

  test("a number is read however JSON writes it, and the very large and very small are numbers in an expression too", () => {
    const game = make({ state: { out: 0, text: "", tiny: 0 }, rules: [{ on: "start", do: [{ set: { out: 1e21, tiny: 0.0000001 } }] }] });
    expect(begin(game).vars).toMatchObject({ out: 1e21, tiny: 1e-7 });
    expect(value("2.5e3 + 1E-2")).toBe(2500.01);
  });

  test("an action deep inside others is read once: loading does not double with each level", () => {
    let action: Record<string, unknown> = { set: { out: 1 } };
    for (let depth = 0; depth < 40; depth++) action = { if: { when: true, then: [action] } };
    const game = make({ rules: [{ on: "start", do: [action] }] });
    expect(begin(game).vars.out).toBe(1);
  });

  test("text is still an expression: a bare word is a name, and an unknown one is refused", () => {
    expect(problems({ rules: [{ on: "start", do: [{ set: { text: "left" } }] }] })).toEqual([
      expect.stringMatching(/^rules\.0\.do\.0\.set\.text: unknown name 'left'/),
    ]);
    expect(problems({ rules: [{ on: "start", do: [{ set: { out: null } }] }] })[0]).toMatch(/^rules\.0\.do\.0\.set\.out: /);
  });

  test("a button needs no keys: it is on screen anyway", () => {
    const game = make({ controls: { buttons: { go: { label: "Go" } } }, rules: [{ on: "input.button", do: [{ set: { out: "out + 1" } }] }] });
    const state = begin(game);
    expect(buttonsOf(game, state)).toEqual([{ name: "go", label: "Go", keys: [], release: false }]);
    expect(dispatch(game, state, { type: "input.button", name: "go" }).state.vars.out).toBe(1);
  });

  test("the text on an entity may be the expression alone, and its names are still checked", () => {
    const withText = (text: unknown) => ({
      archetypes: { ...base.archetypes, dot: { components: { n: 4 }, view: { shape: "circle", color: "#ffffff", text } } },
    });
    const game = make(withText("it.n * 2"));
    expect(game.archetypes.dot!.view.text).toEqual({ value: "it.n * 2" });
    const state = begin(game);
    expect(resolveView(game, state, state.entities[0]!).text).toMatchObject({ value: "8" });
    expect(make(withText({ value: "it.n", size: 0.3 })).archetypes.dot!.view.text).toEqual({ value: "it.n", size: 0.3 });
    expect(problems(withText("nope + 1"))).toEqual([expect.stringMatching(/^archetypes\.dot\.view\.text\.value: unknown name 'nope'/)]);
  });

  test("`sound` takes a name, or { name } with an expression: a tune kept as data is played note by note", () => {
    const sounds = { lo: { tone: { freq: 220, ms: 100 } }, hi: { tone: { freq: 880, ms: 100 } } };
    const game = make({
      sounds,
      data: { tune: ["lo", "hi", "hi"] },
      rules: [{ on: "input.move", do: [{ sound: { name: "data.tune[out]" } }, { sound: "lo" }, { set: { out: "out + 1" } }] }],
    });
    let state = begin(game);
    const heard: string[][] = [];
    for (let i = 0; i < 3; i++) {
      const result = dispatch(game, state, { type: "input.move", dir: "up" });
      heard.push(result.sounds);
      state = result.state;
    }
    expect(heard).toEqual([
      ["lo", "lo"],
      ["hi", "lo"],
      ["hi", "lo"],
    ]);
    // Past the end of the tune the expression names nothing: the rule fails with what is allowed, and changes nothing.
    const past = dispatch(game, state, { type: "input.move", dir: "up" });
    expect(past.error).toMatch(/unknown sound null — sounds: lo, hi/);
    expect(past.state).toBe(state);
    // A name written out is still checked when the game is loaded; so are the names inside the expression.
    expect(problems({ sounds, rules: [{ on: "input.move", do: [{ sound: "ding" }] }] })).toEqual([expect.stringMatching(/sound: unknown sound 'ding'/)]);
    expect(problems({ sounds, rules: [{ on: "input.move", do: [{ sound: { name: "nope" } }] }] })).toEqual([
      expect.stringMatching(/sound\.name: unknown name 'nope'/),
    ]);
  });

  test("a pointer may send its select as it goes down (`press`), but not together with `hold`", () => {
    const game = make({ controls: { pointer: { on: "dot", press: true } }, rules: [{ on: "input.select", do: [{ set: { out: "out + 1" } }] }] });
    const state = begin(game);
    expect(inputsFor(game, state)).toEqual([
      { type: "input.select", cell: { x: 0, y: 0 } },
      { type: "input.select", cell: { x: 2, y: 0 } },
    ]);
    expect(dispatch(game, state, { type: "input.select", cell: { x: 0, y: 0 } }).state.vars.out).toBe(1);
    expect(problems({ controls: { pointer: { press: true, hold: true } } })).toEqual([
      expect.stringMatching(/controls\.pointer: a pointer takes 'hold' or 'press', not both/),
    ]);
  });
});

describe("finding a way on the grid", () => {
  const way = (map: string[], src = "wayTo(first(entities('dot')), last(entities('dot')))") => {
    const game = make({ rules: [{ on: "start", do: [{ set: { text: `${src} || 'none'` } }] }] });
    return begin(game, map).vars.text;
  };

  test("wayTo is the first step of the shortest way round what is solid, not the step straight at the target", () => {
    expect(way(["d.d"])).toBe("right");
    // Straight at it is a wall: the way is down and round.
    expect(way(["d#d", "..."])).toBe("down");
    expect(way(["d#..d", ".#...", "....."])).toBe("down");
    // Of two ways as short, the same one every time: up before left before right before down.
    expect(way(["...", "d#d", "..."])).toBe("up");
  });

  test("the ends are not in the way though they may be solid; with no way, or none within reach, it is null", () => {
    expect(way(["d#.", "##.", "..d"])).toBe("none");
    expect(way(["d.#", "#.#", "..d"], "wayTo(cell(0, 0), cell(2, 2), 4)")).toBe("right");
    expect(way(["d.#", "#.#", "..d"], "wayTo(cell(0, 0), cell(2, 2), 3)")).toBe("none");
    // Walking to a wall, or away from one, is a way like any other; from where it stands already there is no step to take.
    expect(way(["d.#"], "wayTo(cell(0, 0), cell(2, 0))")).toBe("right");
    expect(way(["d.#"], "wayTo(cell(2, 0), cell(0, 0))")).toBe("left");
    expect(way(["d.#"], "wayTo(cell(0, 0), cell(0, 0))")).toBe("none");
    expect(way(["d.#"], "wayTo(cell(0, 0), cell(9, 0))")).toBe("none");
  });
});

describe("pads for several players at once", () => {
  const forTwo = {
    clock: { ticksPerSecond: 10 },
    controls: {
      dpad: true,
      pads: { left: { keys: "wasd", place: "top-left" }, right: { keys: "arrows", place: "bottom-right", color: "#ff8800", when: "out < 2" } },
      buttons: { jab: { label: "Jab", pad: "right", turned: true }, wait: { label: "Wait" } },
    },
    hud: [{ label: "Far", value: "out", place: "top", turned: true }],
    rules: [
      { on: "tick", do: [{ set: { text: "(event.dir || '-') + '/' + (event.dirs.left || '-') + '/' + (event.dirs.right || '-')" } }] },
      { on: "input.button", do: [{ set: { out: "out + 1" } }] },
    ],
  };

  test("a tick carries each pad's direction by name beside the dpad's own; what was not sent, or is no direction, is null", () => {
    const game = make(forTwo);
    const start = begin(game);
    const said = (input: Record<string, unknown>) => dispatch(game, start, { type: "tick", ...input }).state.vars.text;
    expect(said({ dir: "up", dirs: { left: "down", right: "left" } })).toBe("up/down/left");
    expect(said({ dir: null, dirs: { left: "right" } })).toBe("-/right/-");
    expect(said({ dir: null })).toBe("-/-/-");
    expect(said({ dir: null, dirs: { left: "sideways", right: 3, other: "up" } })).toBe("-/-/-");
    expect(said({ dir: null, dirs: "up" })).toBe("-/-/-");
  });

  test("a pad with `when` is there only while it holds, with its button; at another time it steers nothing and the button does nothing", () => {
    const game = make(forTwo);
    const start = begin(game);
    expect(padsOf(game, start)).toEqual(["left", "right"]);
    expect(buttonsOf(game, start).map((button) => button.name)).toEqual(["jab", "wait"]);
    const gone = dispatch(game, dispatch(game, start, { type: "input.button", name: "wait" }).state, { type: "input.button", name: "wait" }).state;
    expect(padsOf(game, gone)).toEqual(["left"]);
    expect(buttonsOf(game, gone).map((button) => button.name)).toEqual(["wait"]);
    expect(dispatch(game, gone, { type: "input.button", name: "jab" }).changed).toBe(false);
    expect(dispatch(game, gone, { type: "tick", dir: null, dirs: { left: "up", right: "down" } }).state.vars.text).toBe("-/up/-");
  });

  test("the inputs of a state are every direction of every pad that is there, together", () => {
    const game = make(forTwo);
    const start = begin(game);
    const ticks = inputsFor(game, start).filter((input) => input.type === "tick");
    // The dpad, and two pads: five to the power of three.
    expect(ticks).toHaveLength(125);
    expect(ticks).toContainEqual({ type: "tick", dir: "up", dirs: { left: null, right: "down" } });
    const pads = make({ ...forTwo, controls: { pads: forTwo.controls.pads }, rules: [forTwo.rules[0]] });
    expect(inputsFor(pads, begin(pads))).toHaveLength(25);
    expect(inputsFor(pads, begin(pads))).toContainEqual({ type: "tick", dir: null, dirs: { left: "left", right: "right" } });
    // A game without pads lists its ticks as it always did.
    const plain = make({ clock: { ticksPerSecond: 10 }, rules: [{ on: "tick", do: [] }] });
    expect(inputsFor(plain, begin(plain))).toEqual([null, "up", "down", "left", "right"].map((dir) => ({ type: "tick", dir })));
  });

  test("a read-out and a button can be turned to face a player at the far side", () => {
    const game = make(forTwo);
    expect(hudValues(game, begin(game))).toEqual([{ label: "Far", value: "0", place: "top", turned: true }]);
    expect(game.controls.buttons!.jab).toMatchObject({ pad: "right", turned: true });
  });

  test("pads need a clock, keys of their own, and at most one button each; all of it is said when the game is loaded", () => {
    expect(problems({ ...forTwo, clock: undefined, rules: [{ on: "input.button", do: [] }] })).toEqual([
      'controls.pads: pads travel in the ticks of a clock (event.dirs.<name>): add "clock": { "ticksPerSecond": … }',
    ]);
    const controls = (extra: Record<string, unknown>) => problems({ ...forTwo, controls: { ...forTwo.controls, ...extra } });
    expect(controls({ pads: { a: { keys: "wasd", place: "top" }, b: { keys: "wasd", place: "bottom" } }, buttons: undefined })[0]).toContain(
      "controls.pads.b.keys: the keys 'wasd' are the pad 'a' already",
    );
    expect(controls({ buttons: { jab: { label: "Jab", pad: "middle" } } })).toEqual(["controls.buttons.jab.pad: unknown pad 'middle' — pads: left, right"]);
    expect(controls({ buttons: { jab: { label: "Jab", pad: "left" }, hook: { label: "Hook", pad: "left" } } })[0]).toContain(
      "controls.buttons.hook.pad: the pad 'left' has a button already",
    );
    expect(controls({ pads: { left: { place: "top", when: "nope > 1" } }, buttons: undefined })[0]).toContain("controls.pads.left.when: unknown name 'nope'");
    expect(controls({ pads: { left: { place: "top", keys: "numpad" } }, buttons: undefined })[0]).toContain("controls.pads.left.keys");
  });
});

describe("a margin beside the board", () => {
  const grown = (grow: Record<string, unknown>, map: string[] = ["d.d", "..#"]) =>
    begin(make({ rules: [{ on: "start", do: [{ "grid.grow": grow }, { set: { out: "mapWidth() * 100 + mapHeight()" } }] }] }), map);

  test("grid.grow adds empty columns and rows at the sides, and everything on the map moves along with it", () => {
    const state = grown({ left: "1 + 1", top: 1, right: 3 });
    expect([state.width, state.height, state.vars.out]).toEqual([8, 3, 803]);
    expect(state.entities.map((e) => [e.type, posOf(e)])).toEqual([
      ["dot", { x: 2, y: 1 }],
      ["dot", { x: 4, y: 1 }],
      ["wall", { x: 4, y: 2 }],
    ]);
    // Rows below and columns to the right move nothing.
    const below = grown({ bottom: 2 });
    expect([below.width, below.height]).toEqual([3, 4]);
    expect(posOf(below.entities[0]!)).toEqual({ x: 0, y: 0 });
    // What the margin is for: the script draws there, between cells if it likes, and the grid's functions see the new size.
    const game = make({
      rules: [
        {
          on: "start",
          do: [
            { "grid.grow": { left: 2 } },
            { spawn: { type: "dot", at: "{ x: 0.5, y: 0 }", with: { n: "7" } } },
            { set: { out: "inBounds(cell(4, 1)) ? 1 : 0" } },
          ],
        },
      ],
    });
    const drawn = begin(game);
    expect(drawn.vars.out).toBe(1);
    expect(posOf(drawn.entities.at(-1)!)).toEqual({ x: 0.5, y: 0 });
  });

  test("a margin is a whole number of cells, and the map stays within what a level may be", () => {
    const refused = (grow: Record<string, unknown>) => {
      try {
        grown(grow);
        return "";
      } catch (error) {
        return (error as MulmoGameScriptError).message;
      }
    };
    expect(refused({ left: "0.5" })).toMatch(/'grid.grow.left' must be a whole number of cells, 0 or more; got 0.5/);
    expect(refused({ top: "0 - 1" })).toMatch(/'grid.grow.top' must be a whole number/);
    expect(refused({ right: 38 })).toMatch(/would make the map 41 × 2; the most is 40 × 40/);
    expect(grown({ right: 37 }).width).toBe(40);
    expect(problems({ rules: [{ on: "start", do: [{ "grid.grow": { up: 1 } }] }] }).join()).toMatch(/grid.grow/);
  });
});
