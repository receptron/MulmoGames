// Rustvault: a world walked through its own eyes in real time. What is new is all general — a heading turned by
// `event.look`, bodies that walk and slide with no gravity, `ray` for shots and for sight, models and pictures as data —
// and the game on top of it is the script's own arithmetic. These tests play it through `dispatch` alone.
import { describe, expect, test } from "vitest";
import {
  dispatch,
  hudValues,
  loadGame,
  loadLevel,
  lookingOf,
  resolveView,
  sceneOf,
  startLevel,
  type DispatchResult,
  type Entity,
  type GameEvent,
  type GameState,
} from "../src/index.ts";
import { game, gameDoc } from "./helpers.ts";

const g = game("rustvault");
/**
 * A level drawn with '.' for bare floor. `face` is the way the hero looks at the start, in quarter turns from east.
 * Every level needs a lift, so one is walled in under the map where nothing reaches it.
 */
const vault = (rows: string[], vars: Record<string, unknown> = {}): GameState =>
  startLevel(
    g,
    loadLevel(g, {
      format: "mulmogamescript-level/0",
      game: g.id,
      title: "test",
      map: [...rows, "#X#", "###"].map((row) => row.replace(/\./g, " ")),
      vars,
    }),
  );
const tick = (held: string[] = [], more: Record<string, unknown> = {}): GameEvent => ({ type: "tick", dir: held.at(-1) ?? null, held, buttons: {}, ...more });
const firing = (more: Record<string, unknown> = {}): GameEvent => tick([], { buttons: { fire: true }, ...more });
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
const hero = (state: GameState): Entity => of(state, "hero")[0]!;
const at = (entity: Entity) => entity.c.pos as { x: number; y: number };
const PI = Math.PI;

describe("rustvault: looking and walking", () => {
  const open = ["#######", "#.....#", "#..P..#", "#.....#", "#######"];

  test("a tick turns the hero by what the player looked, and by nothing when it carries none", () => {
    let state = vault(open);
    expect(hero(state).c.a).toBe(0);
    state = run(state, 1, tick([], { look: 0.25 }));
    expect(hero(state).c.a).toBeCloseTo(0.25);
    state = run(state, 3);
    expect(hero(state).c.a, "a tick without `look` (a bot's, a replay's) turns nothing").toBeCloseTo(0.25);
    state = run(state, 1, tick([], { look: -0.5 }));
    expect(hero(state).c.a).toBeCloseTo(-0.25);
  });

  test("a look is never more than half a turn, and never anything but a number", () => {
    expect(hero(run(vault(open), 1, tick([], { look: 99 }))).c.a).toBeCloseTo(3.2);
    expect(hero(run(vault(open), 1, tick([], { look: "left" }))).c.a).toBe(0);
    expect(hero(run(vault(open), 1, tick([], { look: Number.NaN }))).c.a).toBe(0);
  });

  test("the keys turn too, a little each tick they are held", () => {
    const turned = run(vault(open), 10, tick([], { buttons: { right: true } }));
    expect(hero(turned).c.a).toBeCloseTo(0.75);
    expect(hero(run(turned, 10, tick([], { buttons: { left: true } }))).c.a).toBeCloseTo(0);
  });

  test("forward is the way it faces; aside is to its right; both at once is no faster", () => {
    const start = vault(["#########", "#.......#", "#.......#", "#...P...#", "#.......#", "#.......#", "#########"]);
    const ahead = run(start, 15, tick(["up"]));
    expect(at(hero(ahead)).x).toBeCloseTo(4 + 3.4 / 2, 1);
    expect(at(hero(ahead)).y).toBeCloseTo(3, 5);
    // Facing south (a quarter turn clockwise), forward is down the map and right is west.
    const south = vault(["#########", "#.......#", "#.......#", "#...P...#", "#.......#", "#.......#", "#########"], { face: 1 });
    expect(at(hero(run(south, 10, tick(["up"])))).y).toBeGreaterThan(3.9);
    expect(at(hero(run(south, 10, tick(["right"])))).x).toBeLessThan(3.1);
    const both = run(start, 15, tick(["up", "right"]));
    const gone = Math.hypot(at(hero(both)).x - 4, at(hero(both)).y - 3);
    expect(gone).toBeCloseTo(3.4 / 2, 1);
  });

  test("a wall stops it the same distance off on every side, and it slides along a wall it walks into aslant", () => {
    const room = ["#####", "#...#", "#.P.#", "#...#", "#####"];
    const reach = (face: number) => at(hero(run(vault(room, { face }), 40, tick(["up"]))));
    // Its box is half a cell, in the middle of its place: a quarter of a cell from the wall's face, whichever wall.
    expect(reach(0).x).toBeCloseTo(3.25, 3);
    expect(reach(2).x).toBeCloseTo(0.75, 3);
    expect(reach(1).y).toBeCloseTo(3.25, 3);
    expect(reach(3).y).toBeCloseTo(0.75, 3);
    // Heading between east and south into the east wall: stopped going east, it still goes south.
    const aslant = run(run(vault(room), 1, tick([], { look: PI / 4 })), 40, tick(["up"]));
    expect(at(hero(aslant)).x).toBeCloseTo(3.25, 3);
    expect(at(hero(aslant)).y).toBeCloseTo(3.25, 3);
  });
});

describe("rustvault: shots are rays", () => {
  test("a shot stops a ticker in its line, and a second one fells it", () => {
    let state = vault(["########", "#P...1.#", "########"]);
    expect(of(state, "foe")[0]!.c.hp).toBe(3);
    state = run(state, 1, firing());
    expect(of(state, "foe")[0]!.c.hp).toBe(1);
    expect(of(state, "foe")[0]!.c.awake, "what is hit wakes").toBe(true);
    expect(of(state, "spark")).toHaveLength(1);
    expect(state.vars.cool).toBe(9);
    // Held down, the gun fires again as soon as it has cooled.
    state = run(state, 10, firing());
    expect(of(state, "foe")).toHaveLength(0);
    expect(of(state, "wreck")).toHaveLength(1);
    expect(state.vars.felled).toBe(1);
  });

  test("a wall, a crate or a shut door in the way takes the shot instead", () => {
    for (const between of ["#", "c", "D"]) {
      const state = run(vault(["#########", `#P.${between}..1.#`, "#########"]), 1, firing());
      expect(of(state, "foe")[0]!.c.hp, `behind '${between}'`).toBe(3);
      expect(at(of(state, "spark")[0]!).x, "the spark is on the near face of what stopped it").toBeCloseTo(2.5, 2);
    }
  });

  test("a shot beside it misses: the line has to cross its box", () => {
    const state = run(run(vault(["########", "#P.....#", "#....1.#", "########"]), 1, tick([], { look: 0 })), 1, firing());
    expect(of(state, "foe")[0]!.c.hp).toBe(3);
    // Turned to it, the same shot lands.
    const aimed = run(run(vault(["########", "#P.....#", "#....1.#", "########"]), 1, tick([], { look: Math.atan2(1, 4) })), 1, firing());
    expect(of(aimed, "foe")[0]!.c.hp).toBe(1);
  });

  test("a barrel shot goes up, fells what is near, lights the next barrel and burns a hero who stood close", () => {
    let state = vault(["###########", "#P....o1o.#", "#......1..#", "###########"]);
    state = run(state, 1, firing());
    expect(of(state, "barrel")).toHaveLength(1);
    expect(of(state, "foe"), "both tickers were within its reach").toHaveLength(0);
    expect(state.vars.hp, "five cells off is far enough").toBe(100);
    expect(of(state, "barrel")[0]!.c.fuse).toBeGreaterThan(0);
    state = run(state, 6);
    expect(of(state, "barrel"), "the second follows a moment later").toHaveLength(0);
    const close = run(vault(["######", "#P.o.#", "######"]), 1, firing());
    expect(close.vars.hp).toBe(72);
  });
});

describe("rustvault: what is found", () => {
  test("a scatter gun is taken up, spends a shell a shot, and gives way to the rivet gun when it is empty", () => {
    let state = run(vault(["#########", "#PS.....#", "#########"]), 12, tick(["up"]));
    expect(state.vars.gun).toBe("scatter");
    expect(state.vars.owned).toEqual(["rivet", "scatter"]);
    expect(state.vars.shells).toBe(8);
    state = run(state, 1, firing());
    expect(state.vars.shells).toBe(7);
    expect(of(state, "spark"), "seven pellets").toHaveLength(7);
    state = { ...state, vars: { ...state.vars, shells: 0, cool: 0 } };
    const dry = send(state, firing());
    expect(dry.state.vars.gun).toBe("rivet");
    expect(dry.toasts.join(" ")).toMatch(/rivet gun/);
    // The button goes round what is owned.
    const swapped = send(run(dry.state, 10), { type: "input.button", name: "swap" }).state;
    expect(swapped.vars.gun).toBe("scatter");
  });

  test("a medkit is left where it lies while there is nothing to mend", () => {
    const state = run(vault(["######", "#P+..#", "######"]), 15, tick(["up"]));
    expect(of(state, "pickup")).toHaveLength(1);
    const hurt = { ...vault(["######", "#P+..#", "######"]) };
    const mended = run({ ...hurt, vars: { ...hurt.vars, hp: 40 } }, 15, tick(["up"]));
    expect(of(mended, "pickup")).toHaveLength(0);
    expect(mended.vars.hp).toBe(70);
  });

  test("plate soaks up half of what would be taken, while there is plate", () => {
    const start = vault(["######", "#P.o.#", "######"]);
    const state = run({ ...start, vars: { ...start.vars, plate: 50 } }, 1, firing());
    expect(state.vars.hp).toBe(86);
    expect(state.vars.plate).toBe(36);
  });
});

describe("rustvault: doors", () => {
  test("a door opens as the hero comes near, and stops nothing once it is down", () => {
    let state = vault(["########", "#P..D..#", "########"]);
    const door = () => of(state, "door")[0]!;
    expect(door().c.turn, "walls above and below it: it stands across the passage").toBe(1);
    state = run(state, 8, tick(["up"]));
    expect(door().c.open, "two cells off it has not stirred").toBe(0);
    state = run(state, 30, tick(["up"]));
    expect(door().c.open).toBe(1);
    expect(door().c.solid).toBe(false);
    state = run(state, 30, tick(["up"]));
    expect(at(hero(state)).x).toBeGreaterThan(5);
  });

  test("a door across a passage that runs north and south stands the other way", () => {
    expect(of(vault(["###", "#P#", "#.#", "#D#", "#.#", "###"]), "door")[0]!.c.turn).toBe(0);
  });

  test("a banded door wants its card: it says so, stays shut, and opens once the card is held", () => {
    let state = vault(["#########", "#Pb....B#", "#########"]);
    // Past the card first, in this passage; so try the door without it by putting the hero beside one.
    const locked = vault(["######", "#P.B.#", "######"]);
    const tried = send(run(locked, 10, tick(["up"])), tick(["up"]));
    const said = [...Array(80)].reduce<{ state: GameState; toasts: string[] }>(
      (soFar) => {
        const next = send(soFar.state, tick(["up"]));
        return { state: next.state, toasts: [...soFar.toasts, ...next.toasts] };
      },
      { state: locked, toasts: [] },
    );
    expect(said.toasts.join(" ")).toMatch(/brass card/);
    expect(of(tried.state, "door")[0]!.c.open).toBe(0);
    expect(at(hero(said.state)).x).toBeLessThan(2.3);
    state = run(state, 100, tick(["up"]));
    expect(state.vars.brass).toBe(true);
    expect(of(state, "door")[0]!.c.open).toBe(1);
  });
});

describe("rustvault: the machines", () => {
  test("a ticker sleeps until it sees the hero, then comes and bites", () => {
    let state = vault(["##########", "#P......1#", "##########"]);
    state = run(state, 5);
    expect(of(state, "foe")[0]!.c.awake).toBe(true);
    const from = at(of(state, "foe")[0]!).x;
    state = run(state, 20);
    expect(at(of(state, "foe")[0]!).x).toBeLessThan(from - 1);
    state = run(state, 120);
    expect(Number(state.vars.hp)).toBeLessThan(100);
    expect(at(of(state, "foe")[0]!).x, "it stops at arm's length and does not walk through").toBeGreaterThan(1.4);
  });

  test("one behind a wall sleeps on, however near; a shot heard wakes it, and it comes round by the passages", () => {
    const rows = ["#########", "#P..#..1#", "#...#...#", "#.......#", "#########"];
    let state = run(vault(rows), 60);
    expect(of(state, "foe")[0]!.c.awake).toBe(false);
    expect(at(of(state, "foe")[0]!)).toEqual({ x: 7, y: 1 });
    state = run(state, 1, firing());
    expect(of(state, "foe")[0]!.c.awake).toBe(true);
    state = run(state, 90);
    // Round the end of the wall and into the hero's half.
    expect(at(of(state, "foe")[0]!).x).toBeLessThan(4);
  });

  test("a stoker keeps its distance and throws embers, which burn the hero they reach and die on a wall", () => {
    let state = vault(["###########", "#P.......2#", "###########"]);
    let thrown = 0;
    for (let i = 0; i < 200 && Number(state.vars.hp) === 100; i++) {
      state = send(state, tick()).state;
      thrown = Math.max(thrown, of(state, "ember").length);
    }
    expect(thrown).toBeGreaterThan(0);
    expect(state.vars.hp).toBe(90);
    expect(at(of(state, "foe")[0]!).x, "it stops well short").toBeGreaterThan(4);
    // Stepped out of its line behind a corner, the hero is safe and the ember ends on the wall.
    const corner = vault(["###########", "#........2#", "#P#########", "###########"]);
    const safe = run(corner, 200);
    expect(safe.vars.hp).toBe(100);
    expect(of(safe, "ember")).toHaveLength(0);
  });

  test("two machines do not stand in one place: each has a box, and they push apart", () => {
    const state = run(vault(["#########", "#P.....1#", "#......1#", "#########"]), 150);
    const [a, b] = of(state, "foe");
    expect(Math.max(Math.abs(at(a!).x - at(b!).x), Math.abs(at(a!).y - at(b!).y))).toBeGreaterThanOrEqual(0.5 - 1e-6);
  });
});

describe("rustvault: the end, and the same play twice", () => {
  test("stepping on to the lift wins; health gone loses", () => {
    const out = run(vault(["######", "#P.X.#", "######"]), 25, tick(["up"]));
    expect(out.outcome?.result).toBe("win");
    const start = vault(["######", "#P.o.#", "######"]);
    expect(run({ ...start, vars: { ...start.vars, hp: 20 } }, 1, firing()).outcome?.result).toBe("lose");
  });

  test("the same inputs give the same state: shots are scattered by the state's own generator", () => {
    const play = (): GameState => {
      let state = run(vault(["#########", "#PS...1.#", "#.....1.#", "#########"]), 14, tick(["up"]));
      for (let i = 0; i < 60; i++) state = send(state, firing({ look: i % 2 === 0 ? 0.01 : -0.01 })).state;
      return state;
    };
    expect(JSON.stringify(play())).toBe(JSON.stringify(play()));
  });
});

describe("rustvault: what is drawn is data", () => {
  test("the hero shows what it holds, and that it fires; a machine its own model, white for a moment when hit", () => {
    let state = vault(["########", "#P...3.#", "########"]);
    // The flash is a part of the gun's own model, there only while it fires: not there now.
    expect(resolveView(g, state, hero(state))).toMatchObject({ model: "heldRivet", hidden: ["0.5"] });
    expect(resolveView(g, state, of(state, "foe")[0]!).model).toBe("anvil");
    expect(resolveView(g, state, of(state, "foe")[0]!).hidden, "a model with no conditions hides nothing").toBeUndefined();
    state = run(state, 1, firing());
    expect(resolveView(g, state, hero(state)).model).toBe("heldRivet");
    expect(resolveView(g, state, hero(state)).hidden, "firing: every part is there").toBeUndefined();
    expect(resolveView(g, state, of(state, "foe")[0]!).color).toBe("#ffffff");
    state = run(state, 4);
    expect(resolveView(g, state, hero(state)).hidden).toEqual(["0.5"]);
    expect(resolveView(g, state, of(state, "foe")[0]!).color).not.toBe("#ffffff");
    // On the map it is a pointer.
    const mapped = send(state, { type: "input.button", name: "map" }).state;
    expect(resolveView(g, mapped, hero(mapped)).model).toBe("pointer");
  });

  test("a wall carries the picture of its skin", () => {
    const state = vault(["#%=&g", "#P..#", "#####"]);
    const frames = of(state, "wall")
      .slice(0, 5)
      .map((wall) => resolveView(g, state, wall).texture?.frame);
    expect(frames).toEqual([0, 1, 2, 10, 12]);
  });

  test("a model, a picture and a look that name nothing are refused when the game is loaded, with what there is", () => {
    const broken = (change: (doc: Record<string, any>) => void): string => {
      const doc = structuredClone(gameDoc("rustvault")) as Record<string, any>;
      change(doc);
      try {
        loadGame(doc);
      } catch (error) {
        return JSON.stringify((error as { problems?: unknown }).problems ?? String(error));
      }
      return "";
    };
    expect(broken((doc) => (doc.archetypes.barrel.view.model = "keg"))).toMatch(/unknown model 'keg' — models in assets: .*barrel/);
    expect(broken((doc) => (doc.archetypes.crate.view.texture.sheet = "wood"))).toMatch(/unknown sheet 'wood' — sheets in assets: textures/);
    expect(broken((doc) => (doc.assets.models.barrel.parts[0].texture.sheet = "wood"))).toMatch(/assets.models.barrel.parts.0.texture.sheet/);
    expect(broken((doc) => (doc.theme.ground.sheet = "wood"))).toMatch(/theme.ground.sheet/);
    expect(broken((doc) => (doc.theme.fog.far = 2))).toMatch(/'far' \(2\) must be further than 'near' \(3\)/);
    expect(broken((doc) => (doc.controls.look.button = "trigger"))).toMatch(/unknown button 'trigger' — buttons: fire, left, right, swap, map/);
    expect(broken((doc) => delete doc.clock)).toMatch(/'look' travels in the ticks of a clock/);
    expect(broken((doc) => (doc.assets.models.ticker.parts[7].swing = { axis: "z", degrees: 10, seconds: 1 }))).toMatch(/'swing' or 'spin', not both/);
  });
});

describe("what the reviews of the first version found", () => {
  const doc = (change: (document: Record<string, any>) => void): Record<string, any> => {
    const document = structuredClone(gameDoc("rustvault")) as Record<string, any>;
    change(document);
    return document;
  };
  const problemsOf = (document: unknown): string[] => {
    try {
      loadGame(document);
      return [];
    } catch (error) {
      return ((error as { problems?: { path: string; message: string }[] }).problems ?? []).map((p) => `${p.path}: ${p.message}`);
    }
  };

  test("a game with pads and a look gets both set right in a tick", () => {
    const padded = loadGame(
      doc((d) => {
        delete d.controls.dpad;
        d.controls.pads = { walk: { keys: "wasd", place: "bottom-left" } };
      }),
    );
    const start = startLevel(
      padded,
      loadLevel(padded, { format: "mulmogamescript-level/0", game: padded.id, title: "test", map: ["#####", "#P X#", "#####"] }),
    );
    const turned = (input: GameEvent): unknown => {
      const result = dispatch(padded, start, input);
      expect(result.error).toBeUndefined();
      return result.state.entities.find((e) => e.type === "hero")!.c.a;
    };
    expect(turned({ type: "tick" }), "no look sent: none, not a rule that fails").toBe(0);
    expect(turned({ type: "tick", look: 99 }), "still never more than half a turn").toBeCloseTo(3.2);
    expect(turned({ type: "tick", look: 0.5, dirs: { walk: "sideways" } }), "and the pad's nonsense is still put right").toBeCloseTo(0.5);
  });

  test("parts may lie in groups that move as one, and a part may glow", () => {
    const arm = {
      at: [0, 0.2, 0.9],
      swing: { axis: "y", degrees: 20, seconds: 1 },
      parts: [
        { shape: "box", at: [0, 0, -0.2], size: [0.1, 0.1, 0.4], color: "tint" },
        { at: [0, 0, -0.4], spin: { axis: "z", seconds: 2 }, parts: [{ shape: "sphere", at: [0, 0, 0], size: [0.1, 0.1, 0.1], color: "#ff5a4a", glow: true }] },
      ],
    };
    expect(problemsOf(doc((d) => (d.assets.models.ticker = { parts: [arm] })))).toEqual([]);
    // The game's own models use both: what is held sways as one group, and eyes and fire glow.
    const models = JSON.stringify(gameDoc("rustvault").assets);
    expect(models).toContain('"glow":true');
    expect((gameDoc("rustvault") as any).assets.models.heldRivet.parts[0].parts.length).toBeGreaterThan(3);
  });

  test("a group is checked like the rest: its pictures, its depth, how many solids in all, one way of moving", () => {
    const solid = { shape: "box", at: [0, 0, 0], size: [0.1, 0.1, 0.1], color: "#ffffff" };
    const nested = (deep: number): unknown => (deep === 0 ? solid : { parts: [nested(deep - 1)] });
    expect(problemsOf(doc((d) => (d.assets.models.ticker = { parts: [nested(4)] })))).toEqual([]);
    expect(problemsOf(doc((d) => (d.assets.models.ticker = { parts: [nested(5)] }))).join("\n")).toContain("groups lie at most 4 deep");
    const many = { parts: Array.from({ length: 5 }, () => ({ parts: Array.from({ length: 13 }, () => solid) })) };
    expect(problemsOf(doc((d) => (d.assets.models.ticker = many))).join("\n")).toContain("at most 64 solid parts");
    const pictured = { parts: [{ parts: [{ ...solid, texture: { sheet: "nowhere", frame: 0 } }] }] };
    expect(problemsOf(doc((d) => (d.assets.models.ticker = pictured))).join("\n")).toContain("assets.models.ticker.parts.0.parts.0.texture");
    const both = { parts: [{ parts: [solid], swing: { axis: "x", degrees: 5, seconds: 1 }, spin: { axis: "z", seconds: 1 } }] };
    expect(problemsOf(doc((d) => (d.assets.models.ticker = both))).length).toBeGreaterThan(0);
    expect(problemsOf(doc((d) => (d.assets.models.ticker = { parts: [{ ...solid, glow: false }] }))).length).toBeGreaterThan(0);
  });
});

describe("what a wider look at the language asked for", () => {
  const doc = (change: (document: Record<string, any>) => void): Record<string, any> => {
    const document = structuredClone(gameDoc("rustvault")) as Record<string, any>;
    change(document);
    return document;
  };
  const problemsOf = (load: () => unknown): string => {
    try {
      load();
      return "";
    } catch (error) {
      return ((error as { problems?: { path: string; message: string }[] }).problems ?? []).map((p) => `${p.path}: ${p.message}`).join("\n");
    }
  };

  test("glass stops feet and shots, and eyes see through it", () => {
    // A ticker behind a pane: it sees the hero and wakes, where one behind a wall sleeps on.
    const behind = (char: string) => run(vault(["#########", `#P..${char}..1#`, "#########"]), 6);
    expect(of(behind("w"), "foe")[0]!.c.awake).toBe(true);
    expect(of(behind("#"), "foe")[0]!.c.awake).toBe(false);
    // The shot stops at the glass all the same.
    const shot = run(vault(["#########", "#P..w..1#", "#########"]), 1, firing());
    expect(of(shot, "foe")[0]!.c.hp).toBe(3);
    expect(at(of(shot, "spark")[0]!).x).toBeLessThan(4);
    // And nobody walks through it.
    expect(at(hero(run(vault(["#########", "#P..w...#", "#########"]), 90, tick(["up"])))).x).toBeLessThan(3.6);
  });

  test("ray passes the solid things it is told to and no others", () => {
    // Read through a read-out: how far a line from the hero goes, east.
    const far = (through: string, row = "#P w c  ##", what = "'foe'"): number => {
      const game = loadGame(doc((d) => d.hud.push({ label: "Far", value: `ray(me(), 0, 20, ${what}, ${through}).distance` })));
      const state = startLevel(
        game,
        loadLevel(game, { format: "mulmogamescript-level/0", game: game.id, title: "t", map: ["##########", row, "##########", "#X#"] }),
      );
      return Number(hudValues(game, state).find((item) => item.label === "Far")!.value);
    };
    expect(far("null"), "glass is solid: the line ends there").toBeCloseTo(1.5);
    expect(far("'pane'"), "through glass, as far as the crate").toBeCloseTo(3.5, 1);
    expect(far("['pane', 'crate']"), "through both, to the wall").toBeCloseTo(6.5);
    // A body is passed the same way: every body stops the line, but for the ones named.
    expect(far("null", "#P  1   ##", "null")).toBeLessThan(3);
    expect(far("'foe'", "#P  1   ##", "null"), "past the ticker, to the wall").toBeCloseTo(6.5);
  });

  test("nobody looks round while the game says so: the map is open", () => {
    let state = vault(["####", "#P.#", "####"]);
    expect(lookingOf(g, state)).toBe(true);
    state = send(state, { type: "input.button", name: "map" }).state;
    expect(lookingOf(g, state)).toBe(false);
    expect(hero(run(state, 1, tick([], { look: 0.5 }))).c.a, "a look sent all the same turns nothing").toBe(0);
    expect(problemsOf(() => loadGame(doc((d) => (d.controls.look.second = "nothing"))))).toContain("controls.look.second: unknown button");
    expect(problemsOf(() => loadGame(doc((d) => (d.controls.look.when = "mapOpne"))))).toContain("controls.look.when");
  });

  test("each tool in the hand is its own model with its flash, and not the one lying on the floor", () => {
    for (const [gun, model] of [
      ["rivet", "heldRivet"],
      ["scatter", "heldScatter"],
      ["arc", "heldArc"],
    ] as const) {
      const quiet = vault(["####", "#P.#", "####"], { gun, shells: 9, cells: 9 });
      const shown = resolveView(g, quiet, hero(quiet));
      expect(shown.model).toBe(model);
      expect(shown.hidden?.length, `${gun}: the flash is a part of it, not there until it fires`).toBe(1);
      const fired = run(quiet, 1, firing());
      expect(resolveView(g, fired, hero(fired)).hidden, `${gun}: and there while it does`).toBeUndefined();
    }
  });

  test("a part's condition is checked when the game is loaded", () => {
    expect(problemsOf(() => loadGame(doc((d) => (d.assets.models.heldRivet.parts[0].parts[5].when = "flsh > 0"))))).toContain(
      "assets.models.heldRivet.parts.0.parts.5.when",
    );
    const game = loadGame(doc((d) => (d.assets.models.heldRivet.parts[0].when = "it.a > 1")));
    const state = startLevel(game, loadLevel(game, { format: "mulmogamescript-level/0", game: game.id, title: "t", map: ["####", "#P #", "####", "#X#"] }));
    expect(resolveView(game, state, hero(state)).hidden, "a group that is not there takes its parts with it, unasked").toEqual(["0"]);
  });

  test("a level says what its own place looks like, over the game's theme", () => {
    const level = (more: Record<string, unknown>) => ({
      format: "mulmogamescript-level/0",
      game: g.id,
      title: "t",
      map: ["####", "#P #", "####", "#X#"],
      ...more,
    });
    const dark = loadLevel(g, level({ scene: { sky: "#000000", fog: { color: "#000000", near: 1, far: 9 }, ceiling: null } }));
    expect(sceneOf(dark, startLevel(g, dark))).toEqual({ sky: "#000000", fog: { color: "#000000", near: 1, far: 9 }, ceiling: null });
    const plain = loadLevel(g, level({}));
    expect(sceneOf(plain, startLevel(g, plain))).toBeUndefined();
    expect(problemsOf(() => loadLevel(g, level({ scene: { ground: { sheet: "nowhere", frame: 0 } } })))).toContain(
      "scene.ground.sheet: unknown sheet 'nowhere'",
    );
    expect(problemsOf(() => loadLevel(g, level({ scene: { fog: { color: "#000000", near: 9, far: 3 } } })))).toContain("scene.fog.far");
    expect(problemsOf(() => loadLevel(g, level({ scene: { rules: [] } })))).not.toBe("");
    // The game's own levels use it, and it changes nothing of the play: a scene is not in the state.
    expect(JSON.stringify(startLevel(g, dark))).toBe(JSON.stringify(startLevel(g, plain)));
  });
});
