import { describe, expect, test } from "vitest";
import {
  dispatch,
  GameScriptError,
  loadGame,
  playBest,
  posOf,
  replay,
  resolveView,
  Session,
  solve,
  startLevel,
  type Game,
  type GameEvent,
  type GameState,
} from "../src/index.ts";
import { keepUp, runAndJump, stackBlocks, takePairs } from "./bots.ts";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { game, gameDoc, gameIds, level, levels } from "./helpers.ts";

const where = (state: GameState, type: string) => state.entities.filter((e) => e.type === type).map((e) => e.c.pos);
const move = (dir: string) => ({ type: "input.move", dir });
const select = (x: number, y: number) => ({ type: "input.select", cell: { x, y } });
const drag = (x: number, y: number, dir: string) => ({ type: "input.drag", cell: { x, y }, dir });

describe("every bundled game", () => {
  test("twelve games share one engine", () =>
    expect(gameIds.sort()).toEqual([
      "dawn-bell",
      "glassworks",
      "glowroot",
      "grove-doubles",
      "harbour-fresco",
      "ivory-pairs",
      "juniper-hop",
      "lantern-keeper",
      "mosaic-drop",
      "moth-watch",
      "pebble-pop",
      "stoneloft",
    ]));

  // Games no search can play are played by a bot that knows the genre (tests/bots.ts).
  const bots: Record<string, (g: Game, start: GameState) => GameEvent[]> = {
    stoneloft: (g, start) => stackBlocks(g, start, { settled: "stone", cleared: "courses", turn: "turn", drop: "drop" }),
    "juniper-hop": (g, start) => runAndJump(g, start, { hero: "hare", jump: "jump" }),
    "moth-watch": (g, start) => playBest(g, start, "score", { maxSteps: 1500 }).inputs,
    glassworks: (g, start) => keepUp(g, start, { ball: "marble", paddle: "tray", serve: "serve", served: "served" }),
    "ivory-pairs": (g, start) => takePairs(g, start, { tile: "tile", open: "free", kind: "kind" }),
    // A deep shuffle is far beyond a breadth-first search: follow the count of pieces in place, by the arrow keys alone.
    "harbour-fresco": (g, start) => solve(g, start, { prefer: "placed", inputs: (input) => input.type === "input.move" }).inputs,
    // A long game of chance: the search follows the score for as many moves as the great stone takes.
    "grove-doubles": (g, start) => playBest(g, start, "score", { maxSteps: 3000 }).inputs,
  };

  for (const id of gameIds) {
    const g = game(id);
    // A level of several maps is an adventure, not a puzzle to search: tests/dawn-bell.test.ts plays it.
    for (const lv of levels(g).filter((level) => !level.maps)) {
      test(`${id} — "${lv.title}" can be won, and its winning inputs replay to the same win`, () => {
        const start = startLevel(g, lv);
        expect(start.outcome).toBeNull();
        // Turn-based puzzles are searched exhaustively; a score game by beam search; a real-time game
        // progress-first with its countdowns blurred, since its states are far too many to list.
        const bot = bots[id];
        const inputs = bot
          ? bot(g, start)
          : g.clock
            ? solve(g, start, { prefer: "seeds", blur: { components: ["timer", "home"] } }).inputs
            : g.state.score !== undefined
              ? playBest(g, start, "score").inputs
              : solve(g, start).inputs;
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

describe("glowroot (real time)", () => {
  const g = game("glowroot");
  const tick = (dir: string | null = null) => ({ type: "tick", dir });
  const dig = (side: "Left" | "Right") => ({ type: "input.button", name: `dig${side}` });
  const run = (state: GameState, ...inputs: { type: string }[]) => inputs.reduce((s, input) => dispatch(g, s, input).state, state);
  const at = (state: GameState, type: string) => where(state, type)[0];

  test("the sprite walks, climbs only on vines, hangs from tendrils and falls a cell a tick", () => {
    let state = startLevel(g, level(g, ["......", "..H--.", "s*H..*", "######"]));
    expect(dispatch(g, state, tick("up")).changed).toBe(true); // time passes even when the move is refused
    state = run(state, tick("up"), tick("right"), tick("right"));
    expect(at(state, "sprite")).toEqual({ x: 2, y: 2 });
    expect(state.vars.seeds).toBe(1);
    state = run(state, tick("up"), tick("right"), tick("right"));
    expect(at(state, "sprite")).toEqual({ x: 4, y: 1 });
    state = run(state, tick("right"));
    expect(at(state, "sprite")).toEqual({ x: 5, y: 1 });
    state = run(state, tick("left"));
    expect(at(state, "sprite"), "in the air there is no steering").toEqual({ x: 5, y: 2 });
    expect(state.vars.seeds).toBe(2);
  });

  test("gathering the last seed grows the vine out, and the top row wins", () => {
    let state = startLevel(g, level(g, ["..^", "s*^", "###"]));
    state = run(state, tick("right"));
    expect(state.entities.filter((e) => e.type === "vine")).toHaveLength(2);
    expect(state.entities.filter((e) => e.type === "sprout")).toHaveLength(0);
    state = run(state, tick("right"), tick("up"));
    expect(state.outcome).toEqual({ result: "win", message: "Every seed gathered, and out of the burrow." });
  });

  test("digging opens a pit beside the feet; soil grows back and buries what is in it", () => {
    const start = startLevel(g, level(g, ["....", "s..*", "####", "===="]));
    expect(dispatch(g, start, dig("Left")).changed, "nothing to dig at the edge").toBe(false);
    let state = run(start, dig("Right"));
    expect(at(state, "pit")).toEqual({ x: 1, y: 2 });
    expect(state.entities.filter((e) => e.type === "soil")).toHaveLength(3);
    state = run(state, tick("right"), tick());
    expect(at(state, "sprite")).toEqual({ x: 1, y: 2 });
    for (let i = 0; i < 37; i++) state = run(state, tick());
    expect(state.outcome).toBeNull();
    state = run(state, tick());
    expect(state.outcome).toEqual({ result: "lose", message: "The soil grew back over you." });
    expect(state.entities.filter((e) => e.type === "pit")).toHaveLength(0);
  });

  test("a beetle hunts at half speed, falls into a pit, and returns home when the soil grows back", () => {
    let state = startLevel(g, level(g, [".......", "s....b*", "#######", "======="]));
    state = run(state, tick(), tick());
    expect(at(state, "beetle"), "one step for two ticks").toEqual({ x: 4, y: 1 });
    state = run(state, dig("Right"), tick(), tick(), tick(), tick(), tick(), tick(), tick(), tick());
    expect(at(state, "beetle"), "it walks onto the pit it does not see, and drops in").toEqual({ x: 1, y: 2 });
    expect(state.outcome).toBeNull();
    state = run(state, tick("right"));
    expect(at(state, "sprite"), "a trapped beetle is something to stand on").toEqual({ x: 1, y: 1 });
    const beetle = () => at(state, "beetle") as { x: number; y: number };
    const jumped: number[] = [];
    for (let i = 0; i < 40 && beetle().y === 2; i++) {
      const result = dispatch(g, state, tick());
      jumped.push(...result.warped);
      state = result.state;
    }
    expect(jumped, "the return home is reported as a jump, so a renderer does not glide it across the board").toEqual([
      state.entities.find((e) => e.type === "beetle")!.id,
    ]);
    expect(beetle().y, "back on its own level").toBe(1);
    expect(beetle().x, "at home, or one step into the hunt again").toBeGreaterThanOrEqual(4);
    expect(state.entities.filter((e) => e.type === "pit")).toHaveLength(0);
  });

  test("hiding in a pit does not stop the hunt", () => {
    let state = startLevel(g, level(g, [".......", "s....b*", "#######", "======="]));
    state = run(state, dig("Right"), tick("right"), tick());
    expect(at(state, "sprite")).toEqual({ x: 1, y: 2 });
    for (let i = 0; i < 12 && !state.outcome; i++) state = run(state, tick());
    expect(state.outcome).toEqual({ result: "lose", message: "A beetle caught you." });
  });

  test("being reached by a beetle loses", () => {
    let state = startLevel(g, level(g, ["....", "s.b*", "####"]));
    state = run(state, tick(), tick(), tick());
    expect(state.outcome).toBeNull();
    state = run(state, tick());
    expect(state.outcome).toEqual({ result: "lose", message: "A beetle caught you." });
  });
});

describe("sprites", () => {
  const g = game("dawn-bell");
  const state = startLevel(g, levels(g)[0]!);
  const viewOf = (type: string, s = state) =>
    resolveView(
      g,
      s,
      s.entities.find((e) => e.type === type)!,
    );
  const broken = (change: (doc: Record<string, any>) => void) => {
    const doc = structuredClone(gameDoc("dawn-bell")) as Record<string, any>;
    change(doc);
    try {
      loadGame(doc);
    } catch (error) {
      return (error as GameScriptError).problems;
    }
    return [];
  };

  test("a view names its picture, and keeps its shape for when there are no pictures", () => {
    expect(viewOf("elder")).toMatchObject({ shape: "circle", sprite: { sheet: "things", frames: [0], fps: 4, animate: "always" } });
    const water = state.stash.valley!.entities.find((e) => e.type === "water")!;
    expect(resolveView(g, state, water).sprite).toEqual({ sheet: "terrain", frames: [4, 10], fps: 1.5, animate: "always" });
  });

  test("frames chosen by a component follow it: the hero faces the way it last tried to go", () => {
    expect(viewOf("hero").sprite).toEqual({ sheet: "hero", frames: [1, 2, 3, 0], fps: 8, animate: "moving" });
    const turned = dispatch(g, state, { type: "input.move", dir: "left" }).state;
    expect(viewOf("hero", turned).sprite!.frames).toEqual([5, 6, 7, 4]);
    const looks = state.entities.filter((e) => e.type === "villager").map((e) => resolveView(g, state, e).sprite!.frames[0]);
    expect(looks.sort()).toEqual([2, 3, 4]);
  });

  test("a sprite must name a declared sheet, and frames by name need 'by'", () => {
    const problems = broken((d) => {
      d.archetypes.elder.view.sprite = { sheet: "people", frames: 0 };
      d.archetypes.hero.view.sprite = { sheet: "hero", frames: { down: [0, 1] } };
      d.archetypes.wall.view.sprite = { sheet: "terrain", frames: 6, by: "look" };
    });
    expect(problems).toContainEqual({
      path: "archetypes.elder.view.sprite.sheet",
      message: "unknown sheet 'people' — sheets in assets: terrain, hero, things",
    });
    expect(problems.map((p) => p.path)).toEqual(expect.arrayContaining(["archetypes.hero.view.sprite.by", "archetypes.wall.view.sprite.frames"]));
  });

  test("a sheet cannot point outside the game's folder", () => {
    expect(broken((d) => (d.assets.sheets.hero.src = "../glowroot/assets/hero.png")).map((p) => p.path)).toEqual(["assets.sheets.hero.src"]);
  });

  test("every sheet a game names is a file beside it, large enough for every frame used", () => {
    for (const [name, sheet] of Object.entries(g.assets!.sheets)) {
      const png = readFileSync(join(import.meta.dirname, "..", "games", g.id, sheet.src));
      const [width, height] = [png.readUInt32BE(16), png.readUInt32BE(20)];
      const cell = typeof sheet.cell === "number" ? [sheet.cell, sheet.cell] : sheet.cell;
      const cells = Math.floor(width / cell[0]!) * Math.floor(height / cell[1]!);
      const used = Object.values(g.archetypes)
        .flatMap((a) => [a.view.sprite, ...(a.view.states ?? []).map((v) => v.sprite)])
        .filter((s) => s?.sheet === name)
        .flatMap((s) => (typeof s!.frames === "object" && !Array.isArray(s!.frames) ? Object.values(s!.frames).flat() : [s!.frames].flat()));
      expect(Math.max(...used), `${name}: highest frame used, of ${cells} cells`).toBeLessThan(cells);
    }
  });
});

describe("grove-doubles", () => {
  const g = game("grove-doubles");
  const row = (state: GameState, y = 0) =>
    Array.from({ length: state.width }, (_, x) => {
      const here = state.entities.find((e) => e.c.pos && (e.c.pos as { x: number; y: number }).x === x && (e.c.pos as { y: number }).y === y);
      return here ? (here.type === "pillar" ? "#" : String(here.c.value)) : ".";
    }).join(" ");
  /** The top row after a slide, leaving out the stone that then appears somewhere (the newest one). */
  const slid = (map: string[], dir: string) => {
    const result = dispatch(g, startLevel(g, level(g, map, { goal: 64 })), move(dir));
    const newest = Math.max(...result.state.entities.map((e) => e.id));
    return { ...result, row: row({ ...result.state, entities: result.state.entities.filter((e) => e.id !== newest) }) };
  };

  test("stones slide as far as they go, and equal stones that meet become one of double the number", () => {
    expect(slid(["2.2.", "...."], "left").row).toBe("4 . . .");
    expect(slid(["2.2.", "...."], "right").row).toBe(". . . 4");
    expect(slid(["2.4.", "...."], "left").row).toBe("2 4 . .");
  });

  test("a stone joins once a slide: three equal stones leave two, four leave two doubles", () => {
    expect(slid(["222.", "...."], "left").row).toBe("4 2 . .");
    expect(slid(["222.", "...."], "right").row).toBe(". . 2 4");
    expect(slid(["2222", "...."], "left").row).toBe("4 4 . .");
    expect(slid(["4222", "...."], "left").row).toBe("4 4 2 .");
  });

  test("a standing stone stops a slide and keeps equal stones apart", () => {
    expect(slid(["2#.2", "...."], "left").row).toBe("2 # 2 .");
    expect(slid(["2#22", "...."], "left").row).toBe("2 # 4 .");
  });

  test("every slide scores its merges and brings one new stone; a slide that moves nothing brings none", () => {
    const state = startLevel(g, level(g, ["2.2.", "...."], { goal: 64 }));
    const after = dispatch(g, state, move("left")).state;
    expect(after.vars).toMatchObject({ score: 4, best: 4, moves: 1 });
    expect(after.entities.filter((e) => e.type === "stone")).toHaveLength(2);
    const still = dispatch(g, startLevel(g, level(g, ["24..", "...."], { goal: 64 })), move("left"));
    expect(still.changed).toBe(false);
  });

  test("the best stone is read from the board: one that was there from the start counts, and so does one that appears", () => {
    expect(startLevel(g, level(g, ["8.2.", "...."], { goal: 64 })).vars.best).toBe(8);
    expect(startLevel(g, level(g, ["8.2.", "...."], { goal: 8 })).outcome?.result).toBe("win");
    // A slide without a merge: the best is still the largest stone on the board, whatever appeared.
    const after = dispatch(g, startLevel(g, level(g, [".2.4", "...."], { goal: 64 })), move("left")).state;
    expect(after.vars.best).toBe(Math.max(...after.entities.map((e) => e.c.value as number)));
    expect(after.vars.best).toBe(4);
  });

  test("reaching the goal wins; a full grove with no two equal neighbours loses", () => {
    expect(dispatch(g, startLevel(g, level(g, ["4.4.", "...."], { goal: 8 })), move("left")).state.outcome?.result).toBe("win");
    // Up moves the right-hand column only; wherever the new stone is a 2 or a 4, it sits between two 8s.
    const end = dispatch(g, startLevel(g, level(g, ["24.", "422", "288"], { goal: 64 })), move("up")).state;
    expect(end.entities.filter((e) => e.type === "stone")).toHaveLength(9);
    expect(end.outcome).toEqual({ result: "lose", message: "The grove is full, and no two stones match." });
  });
});

describe("three games that needed almost nothing new", () => {
  test("ivory-pairs: a tile under another, or shut in on both sides, cannot be taken", () => {
    const g = game("ivory-pairs");
    const start = startLevel(g, levels(g)[0]!);
    const tile = (x: number, y: number, z: number) => start.entities.find((e) => posOf(e)!.x === x && posOf(e)!.y === y && e.c.z === z)!;
    expect(tile(2, 2, 0).c.free, "covered").toBe(false);
    expect(tile(3, 1, 0).c.free, "a neighbour on each side").toBe(false);
    expect(tile(1, 1, 0).c.free, "open on the left").toBe(true);
    expect(tile(2, 2, 1).c.free, "on top, open on the left").toBe(true);
    // Clicking a shut-in tile changes nothing; clicking two open tiles that differ only moves the choice.
    const shut = dispatch(g, start, { type: "input.select", cell: { x: 3, y: 1 } });
    expect(shut.state.entities.filter((e) => e.c.chosen === true)).toHaveLength(0);
    const two = [
      { x: 1, y: 1 },
      { x: 1, y: 2 },
    ].reduce((s, cell) => dispatch(g, s, { type: "input.select", cell }).state, start);
    expect(two.entities).toHaveLength(32);
    expect(two.entities.filter((e) => e.c.chosen === true).map((e) => posOf(e))).toEqual([{ x: 1, y: 2 }]);
  });

  test("ivory-pairs: a tile lying on others is drawn lifted, by its layer", () => {
    const g = game("ivory-pairs");
    const start = startLevel(g, levels(g)[0]!);
    const upper = start.entities.find((e) => e.c.z === 1)!;
    const lower = start.entities.find((e) => e.c.z === 0)!;
    expect(resolveView(g, start, upper).lift).toEqual({ x: -0.1, y: -0.14, z: 1 });
    expect(resolveView(g, start, lower).lift).toEqual({ x: -0, y: -0, z: 0 });
  });

  test("harbour-fresco: only a piece beside the gap moves, and the count of pieces in place follows", () => {
    const g = game("harbour-fresco");
    const start = startLevel(g, levels(g)[2]!);
    const gap = { x: 0, y: 0 };
    for (let y = 0; y < 4; y++)
      for (let x = 0; x < 4; x++) if (!start.entities.some((e) => posOf(e)!.x === x && posOf(e)!.y === y)) Object.assign(gap, { x, y });
    const far = start.entities.find((e) => Math.abs(posOf(e)!.x - gap.x) + Math.abs(posOf(e)!.y - gap.y) > 1)!;
    expect(dispatch(g, start, { type: "input.select", cell: posOf(far)! }).changed).toBe(false);
    const near = start.entities.find((e) => Math.abs(posOf(e)!.x - gap.x) + Math.abs(posOf(e)!.y - gap.y) === 1)!;
    const moved = dispatch(g, start, { type: "input.select", cell: posOf(near)! }).state;
    expect(posOf(moved.entities.find((e) => e.id === near.id)!)).toEqual(gap);
    expect(moved.vars.moves).toBe(1);
    const home = moved.entities.filter((e) => posOf(e)!.x + posOf(e)!.y * 4 + 1 === e.c.n).length;
    expect(moved.vars.placed).toBe(home);
  });

  test("glassworks: the marble rides the tray until it is served, and a lost marble comes back to it", () => {
    const g = game("glassworks");
    let state = startLevel(g, levels(g)[0]!);
    const marble = () => posOf(state.entities.find((e) => e.type === "marble")!)!;
    const middle = () => posOf(state.entities.find((e) => e.type === "tray" && e.c.slot === 1)!)!;
    for (let i = 0; i < 20; i++) state = dispatch(g, state, { type: "tick", dir: "left", buttons: {} }).state;
    expect(middle().x).toBeLessThan(4);
    expect(marble()).toEqual({ x: middle().x, y: middle().y - 1 });
    for (let i = 0; i < 60; i++) state = dispatch(g, state, { type: "tick", dir: "left", buttons: {} }).state;
    expect(middle().x, "the tray stops at the wall").toBe(1);
    // With no key held the tray goes to where the pointer is, and stops there.
    for (let i = 0; i < 60; i++) state = dispatch(g, state, { type: "tick", dir: null, buttons: {}, pointer: { x: 6.5, y: 10 } }).state;
    expect(middle().x).toBeCloseTo(6.5, 5);
    for (let i = 0; i < 60; i++) state = dispatch(g, state, { type: "tick", dir: null, buttons: {}, pointer: { x: 99, y: 10 } }).state;
    expect(middle().x, "the wall still stops it").toBe(11);
    for (let i = 0; i < 80; i++) state = dispatch(g, state, { type: "tick", dir: "left", buttons: {}, pointer: { x: 99, y: 10 } }).state;
    expect(middle().x, "a held key wins over the pointer").toBe(1);
    state = dispatch(g, state, { type: "input.button", name: "serve" }).state;
    for (let i = 0; i < 400 && state.vars.marbles === 3; i++) state = dispatch(g, state, { type: "tick", dir: "right", buttons: {} }).state;
    expect(state.vars.marbles, "nobody caught it").toBe(2);
    expect(state.vars.served).toBe(0);
    state = dispatch(g, state, { type: "tick", dir: null, buttons: {} }).state;
    expect(marble()).toEqual({ x: middle().x, y: middle().y - 1 });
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
