import { describe, expect, test } from "vitest";
import {
  bestOf,
  panelsOf,
  buttonsOf,
  dispatch,
  MulmoGameScriptError,
  hudValues,
  inputsFor,
  loadGame,
  loadLevel,
  musicOf,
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
import {
  chase,
  dropPairs,
  evade,
  fillNumbers,
  guessWords,
  keepUp,
  playHands,
  runAndJump,
  stackBlocks,
  sweep,
  takePairs,
  throwStones,
  driveLaps,
  turnAndShoot,
  turnPipes,
} from "./bots.ts";
import { playMarks } from "./bots-dripstone-chimes.ts";
import { playPatience } from "./bots-saltmarsh-patience.ts";
import { delve, kilnHollow } from "./bots-kiln-hollow.ts";
import { holdThePath } from "./bots-rime-road.ts";
import { stitchByNumbers, thimbleSampler } from "./bots-thimble-sampler.ts";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { game, gameDoc, gameIds, level, levels } from "./helpers.ts";
import { outplay } from "./bots-hearthfrost.ts";
import { flyAndShoot } from "./bots-stormglass-run.ts";
import { walkMaze } from "./bots-yewgate.ts";
import { racePrizes } from "./bots-scuttle-cove.ts";
import { fernwick, keepShop } from "./bots-fernwick-glasshouse.ts";
import { clearVault } from "./bots-rustvault.ts";

const where = (state: GameState, type: string) => state.entities.filter((e) => e.type === type).map((e) => e.c.pos);
const move = (dir: string) => ({ type: "input.move", dir });
const select = (x: number, y: number) => ({ type: "input.select", cell: { x, y } });
const drag = (x: number, y: number, dir: string) => ({ type: "input.drag", cell: { x, y }, dir });

describe("every bundled game", () => {
  test("thirty-six games share one engine", () =>
    expect(gameIds.sort()).toEqual([
      "backroom-blackjack",
      "backroom-poker",
      "bramble-patch",
      "dawn-bell",
      "dripstone-chimes",
      "fernwick-glasshouse",
      "foghorn-night",
      "frost-bowl",
      "glassworks",
      "glowroot",
      "grove-doubles",
      "harbour-fresco",
      "hearthfrost",
      "ivory-pairs",
      "ivy-trail",
      "juniper-hop",
      "kiln-hollow",
      "lantern-keeper",
      "larkspur-rally",
      "letter-loom",
      "millrace",
      "mosaic-drop",
      "moth-watch",
      "ninefold",
      "orchard-tumble",
      "pantry-run",
      "pebble-pop",
      "rime-road",
      "rustvault",
      "saltmarsh-patience",
      "scuttle-cove",
      "stoneloft",
      "stormglass-run",
      "thimble-sampler",
      "thistle-drift",
      "yewgate",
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
    ninefold: (g, start) => fillNumbers(g, start, { cell: "cell", value: "n", box: { w: Number(start.vars.bw), h: Number(start.vars.bh) } }),
    "letter-loom": (g, start) => guessWords(g, start, { slot: "slot", letter: "letter", mark: "mark", words: (g.data as { words: string[] }).words }),
    // Chance is in the level's seed: each bundled field is one this counting bot clears without a wrong guess.
    "bramble-patch": (g, start) => sweep(g, start, { plot: "plot", shown: "shown", count: "n", flag: "flag", total: "thorns" }),
    "ivy-trail": (g, start) => chase(g, start, { head: "head", food: "dew", dir: "dir" }),
    millrace: (g, start) =>
      turnPipes(g, start, { pipe: "pipe", kind: "kind", turns: "turns", source: "source", ends: (g.data as { kinds: Record<string, string> }).kinds }),
    // The hunters' moves can be known ahead: the simulation is exact, and the bot looks a few ticks into it.
    "pantry-run": (g, start) => evade(g, start, { hero: "mouse", food: "crumb", lives: "lives" }),
    // The deck is in the state: the bot tries every line of a hand before it plays one.
    "backroom-blackjack": (g, start) => playHands(g, start, { chips: "chips", phase: "phase", rest: "bet" }),
    "backroom-poker": (g, start) => playHands(g, start, { chips: "chips", phase: "phase", rest: "ante" }),
    "thistle-drift": (g, start) =>
      turnAndShoot(g, start, {
        craft: "glider",
        angle: "a",
        enemy: "gloom",
        // Gloom that is gathering is aimed at already; it can only be hit once it moves.
        coming: (enemy, state) => Number(state.vars.step) >= Number(enemy.c.wake) - 30,
        fire: "fire",
      }),
    // The rivals drive by the same marks; the bot wins by taking them a little faster and going round whoever is in the way.
    "larkspur-rally": (g, start) =>
      driveLaps(g, start, { car: "car", angle: "a", speed: "v", next: "next", mark: "mark", order: "n", rival: "rival", brake: "brake" }),
    "frost-bowl": (g, start) =>
      throwStones(g, start, {
        stone: "stone",
        waiting: "waiting",
        moving: "moving",
        pull: 5,
        worth: (state) => parseInt(hudValues(g, state).find((item) => item.label === "Score")!.value, 10),
      }),
    // The Frost's thinking is in the script and draws no number: the whole game is a tree of the player's own taps.
    hearthfrost: (g, start) => outplay(g, start, { mine: "Embers", theirs: "Frost" }),
    // The drops on their way are in the state, each with the tick it is due: the bot presses its lane's key on that tick.
    "dripstone-chimes": (g, start) => playMarks(g, start, { mark: "drop", lane: "lane", due: "hit", clock: "t", keys: (g.data as { keys: string[] }).keys }),
    // What may land on what is learnt by dropping cards; the deals bundled are ones this search wins quickly.
    // Walked through its own eyes: the bot finds its way by the map, turns to what it sees and fires.
    rustvault: (g, start) => clearVault(g, start, { hero: "hero", angle: "a", foe: "foe", pickup: "pickup", exit: "lift", door: "door", fire: "fire" }),
    "saltmarsh-patience": (g, start) =>
      playPatience(g, start, { card: "card", pile: "pile", order: "n", face: "value", slot: "slot", alike: "kind", home: "home", grip: 0.6 }),
    // The floor is dug from the seed and lies under fog: the bot explores it, and reads only what the lamp has shown.
    "kiln-hollow": (g, start) => delve(g, start, kilnHollow),
    // A brazier, a vent, a sling and a brazier, again and again, each where it reaches the most road; the bot reads prices and reach from play.
    "rime-road": (g, start) =>
      holdThePath(g, start, {
        path: "road",
        foe: "chill",
        ward: "ward",
        reach: "reach",
        coin: "Coal",
        plan: ["brazier", "vent", "sling", "brazier"],
        raise: "raise",
        raises: 2,
        call: "send",
      }),
    // The hail's paths can be known ahead: before it flies into anything the bot plays each way to go a third of a second on.
    "stormglass-run": (g, start) => flyAndShoot(g, start, { craft: "skiff", foe: "foe", shot: "hail", gift: "gift", lives: "lives", fire: "fire" }),
    // Where the walker has been is state (the map is drawn from it): the search leaves that memory out of what it compares.
    yewgate: (g, start) => walkMaze(g, start, { components: ["seen", "trod"], vars: ["mapOpen"], toward: "flowers" }),
    // The rival's steps are drawn from the state's seed, so each thing the bot could do now can be tried exactly before it is done.
    "scuttle-cove": (g, start) =>
      racePrizes(g, start, { pad: "one", burst: "dash1", racer: "crab", side: "side", mine: 1, prize: "pearl", score: "Coral", theirs: "Rival" }),
    // The picture is hidden: the bot reads the numbers drawn beside the grid, solves them, and fills the answer in.
    "thimble-sampler": (g, start) => stitchByNumbers(g, start, thimbleSampler),
    // A season is played through by one plan after another — what to plant, what to build first — until one of them wins.
    "fernwick-glasshouse": (g, start) => keepShop(g, start, fernwick),
    "orchard-tumble": (g, start) => dropPairs(g, start, { settled: "fruit", turn: "turn", drop: "drop", busy: "busy", chain: "best", score: "score" }),
  };

  for (const id of gameIds) {
    const g = game(id);
    // A level of several maps is an adventure, not a puzzle to search: tests/dawn-bell.test.ts plays it.
    // A game with no way to win has no end to reach: tests of its own play it on (see grove-doubles below).
    if (!g.outcomes.some((outcome) => outcome.result === "win")) continue;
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
    const state = startLevel(g, level(g, ["GR.", "RBB", "RBG"]));
    expect(dispatch(g, state, select(0, 0)).changed).toBe(false);
    const taken = dispatch(g, state, select(0, 1));
    const after = taken.state;
    expect(after.vars.score).toBe(2);
    // What the move was worth is shown where it was made, for a moment: it is not part of the state.
    expect(taken.pops).toEqual([{ x: 0, y: 1, text: "+2", color: "#fff1b8" }]);
    expect(after.entities.map((e) => `${String(e.c.color)}@${(e.c.pos as { x: number }).x},${(e.c.pos as { y: number }).y}`).sort()).toEqual([
      "blue@1,1",
      "blue@1,2",
      "blue@2,1",
      "green@0,2",
      "green@2,2",
      "red@1,0",
    ]);
    expect(after.outcome).toBeNull();
    const end = dispatch(g, after, select(1, 1)).state;
    expect(end.vars.score).toBe(8);
    // No cluster is left: the play is over, neither won nor lost, and says what it came to.
    expect(end.outcome).toEqual({ result: "end", message: "8 points — 3 left" });
    expect(where(end, "pebble")).toEqual([
      { x: 0, y: 2 },
      { x: 1, y: 2 },
      { x: 2, y: 2 },
    ]);
  });

  test("clearing the whole beach earns the bonus, and the score is what a best is kept of", () => {
    const end = dispatch(g, startLevel(g, level(g, ["RR"])), select(0, 0)).state;
    expect(end).toMatchObject({ vars: { score: 102 }, outcome: { result: "end", message: "102 points — the beach is clear" } });
    expect(bestOf(g, end)).toBe(102);
  });

  test("a beach is dealt from the seed of the play: the same seed the same beach, another seed another", () => {
    const lv = levels(g).find((l) => l.generate)!;
    const colours = (state: GameState) => state.entities.map((e) => e.c.color).join();
    expect(startLevel(g, lv)).toEqual(startLevel(g, lv));
    expect(colours(startLevel(g, lv, { seed: 7 }))).toBe(colours(startLevel(g, lv, { seed: 7 })));
    expect(colours(startLevel(g, lv, { seed: 7 }))).not.toBe(colours(startLevel(g, lv, { seed: 8 })));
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
      return (error as MulmoGameScriptError).problems;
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

  test("a picture is cut by the pixels of a cell or into so many columns and rows, one of the two", () => {
    const cut = (sheet: object) => broken((d) => (d.assets.sheets.hero = { src: d.assets.sheets.hero.src, ...sheet })).map((p) => `${p.path}: ${p.message}`);
    expect(cut({ grid: [4, 4] })).toEqual([]);
    expect(cut({ cell: 128, grid: [4, 4] })[0]).toMatch(/^assets\.sheets\.hero: a sheet says either `cell` .* or `grid`/);
    expect(cut({})[0]).toMatch(/either `cell` .* or `grid`/);
    expect(cut({ grid: [0, 1] })[0]).toMatch(/^assets\.sheets\.hero\.grid/);
    expect(cut({ grid: [17, 1] })[0]).toMatch(/^assets\.sheets\.hero\.grid/);
  });

  test("a sheet cannot point outside the game's folder", () => {
    expect(broken((d) => (d.assets.sheets.hero.src = "../glowroot/assets/hero.png")).map((p) => p.path)).toEqual(["assets.sheets.hero.src"]);
  });

  test("every sheet a game names is a file beside it, large enough for every frame used", () => {
    for (const [name, sheet] of Object.entries(g.assets!.sheets)) {
      if ("draw" in sheet) continue;
      const png = readFileSync(join(import.meta.dirname, "..", "games", g.id, sheet.src));
      const [width, height] = [png.readUInt32BE(16), png.readUInt32BE(20)];
      const cell = typeof sheet.cell === "number" ? [sheet.cell, sheet.cell] : sheet.cell;
      const cells = cell ? Math.floor(width / cell[0]!) * Math.floor(height / cell[1]!) : sheet.grid![0] * sheet.grid![1];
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
    const result = dispatch(g, startLevel(g, level(g, map)), move(dir));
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
    const state = startLevel(g, level(g, ["2.2.", "...."]));
    const after = dispatch(g, state, move("left")).state;
    expect(after.vars).toMatchObject({ score: 4, best: 4, moves: 1 });
    expect(after.entities.filter((e) => e.type === "stone")).toHaveLength(2);
    const still = dispatch(g, startLevel(g, level(g, ["24..", "...."])), move("left"));
    expect(still.changed).toBe(false);
  });

  test("the best stone is read from the board: one that was there from the start counts, and so does one that appears", () => {
    expect(startLevel(g, level(g, ["8.2.", "...."])).vars.best).toBe(8);
    // A slide without a merge: the best is still the largest stone on the board, whatever appeared.
    const after = dispatch(g, startLevel(g, level(g, [".2.4", "...."])), move("left")).state;
    expect(after.vars.best).toBe(Math.max(...after.entities.map((e) => e.c.value as number)));
    expect(after.vars.best).toBe(4);
  });

  test("there is no last stone: play goes on past any number, until the grove is full and nothing matches", () => {
    const lv = levels(g)[0]!;
    expect(levels(g), "one grove, no levels").toHaveLength(1);
    const played = playBest(g, startLevel(g, lv), "score", { maxSteps: 400 });
    expect(played.won).toBe(false);
    expect(Number(played.state.vars.best)).toBeGreaterThanOrEqual(128);
    expect(replay(g, lv, played.inputs)).toEqual(played.state);
    expect(dispatch(g, startLevel(g, level(g, ["4.4.", "...."])), move("left")).state.outcome).toBeNull();
    // Up moves the right-hand column only; wherever the new stone is a 2 or a 4, it sits between two 8s.
    const end = dispatch(g, startLevel(g, level(g, ["24.", "422", "288"])), move("up")).state;
    expect(end.entities.filter((e) => e.type === "stone")).toHaveLength(9);
    expect(end.outcome).toEqual({ result: "end", message: "The grove is full, and no two stones match." });
  });
});

describe("three games that needed almost nothing new", () => {
  test("ivory-pairs: a tile with another resting on any part of it, or shut in on both sides, cannot be taken", () => {
    const g = game("ivory-pairs");
    const start = startLevel(g, levels(g)[0]!);
    // Places are counted in half tiles (hx, hy): a layer lies half a tile across the one below, each tile on four.
    const tile = (hx: number, hy: number, z: number) => start.entities.find((e) => e.c.hx === hx && e.c.hy === hy && e.c.z === z)!;
    expect(posOf(tile(1, 1, 1)), "half a tile across and down from the corner tile").toEqual({ x: 1, y: 1.1667 });
    expect(posOf(tile(0, 0, 0))).toEqual({ x: 0.5, y: 0.5 });
    expect(tile(0, 0, 0).c, "a corner under the corner of an upper tile").toMatchObject({ cover: 1, free: false });
    expect(tile(2, 2, 0).c, "four tiles rest on it").toMatchObject({ cover: 4, free: false });
    expect(tile(3, 1, 1).c, "on top, with a neighbour on each side").toMatchObject({ cover: 0, l: 1, r: 1, free: false });
    expect(tile(1, 1, 1).c.free, "on top, open on the left").toBe(true);
    expect(tile(10, 6, 0).c.free, "nothing on it, open on the right").toBe(true);
    const at = (e: { c: Record<string, unknown> }): GameEvent => ({ type: "input.select", cell: posOf(e as never)! });
    // Clicking a shut-in tile changes nothing; clicking two open tiles that differ only moves the choice.
    expect(dispatch(g, start, at(tile(3, 1, 1))).state.entities.filter((e) => e.c.chosen === true)).toHaveLength(0);
    const open = start.entities.filter((e) => e.c.free === true);
    const [one, other] = [open[0]!, open.find((e) => e.c.kind !== open[0]!.c.kind)!];
    const two = [one, other].reduce((s, e) => dispatch(g, s, at(e)).state, start);
    expect(two.entities).toHaveLength(38);
    expect(two.entities.filter((e) => e.c.chosen === true).map((e) => e.id)).toEqual([other.id]);
    // Two alike go, and what they rested on or stood beside is opened.
    const twin = open.find((e) => e.id !== one.id && e.c.kind === one.c.kind);
    if (twin) {
      const gone = [one, twin].reduce((s, e) => dispatch(g, s, at(e)).state, start);
      expect(gone.entities).toHaveLength(36);
      for (const e of gone.entities) {
        const over = gone.entities.filter(
          (u) => u.c.z === Number(e.c.z) + 1 && Math.abs(Number(u.c.hx) - Number(e.c.hx)) < 2 && Math.abs(Number(u.c.hy) - Number(e.c.hy)) < 2,
        );
        expect(e.c.cover, "the count kept is the count there is").toBe(over.length);
      }
    }
  });

  test("ivory-pairs: a tile is taller than wide, and one lying on others is drawn lifted, by its layer", () => {
    const g = game("ivory-pairs");
    const start = startLevel(g, levels(g)[0]!);
    const upper = start.entities.find((e) => e.c.z === 1)!;
    const lower = start.entities.find((e) => e.c.z === 0)!;
    expect(resolveView(g, start, upper)).toMatchObject({ size: 1, width: 1.3333, lift: { x: -0.07, y: -0.1, z: 1 } });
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

describe("six games written as scripts alone", () => {
  const key = (k: string): GameEvent => ({ type: "input.key", key: k });
  const click = (x: number, y: number): GameEvent => ({ type: "input.select", cell: { x, y } });
  const play = (g: Game, state: GameState, inputs: GameEvent[]) => inputs.reduce((s, input) => dispatch(g, s, input).state, state);

  test("ninefold: a number that repeats in its row, column or bed is a clash; given numbers stay", () => {
    const g = game("ninefold");
    const start = startLevel(g, levels(g)[0]!);
    const cellAt = (s: GameState, x: number, y: number) => s.entities.find((e) => e.type === "cell" && posOf(e)!.x === x && posOf(e)!.y === y)!;
    const empty = start.entities.find((e) => e.type === "cell" && e.c.given !== true)!;
    const { x, y } = posOf(empty)!;
    const inRow = start.entities.find((e) => e.type === "cell" && e.c.given === true && posOf(e)!.y === y)!;
    const clashing = play(g, start, [click(x, y), key(String(inRow.c.n))]);
    expect(cellAt(clashing, x, y).c.n).toBe(inRow.c.n);
    expect(resolveView(g, clashing, cellAt(clashing, x, y)).text?.color, "drawn in red").toBe("#ff6b81");
    expect(clashing.outcome).toBeNull();
    // The same number again clears it; a given number cannot be changed.
    expect(cellAt(play(g, clashing, [key(String(inRow.c.n))]), x, y).c.n).toBe(0);
    const given = posOf(inRow)!;
    expect(cellAt(play(g, start, [click(given.x, given.y), key("1"), key("2")]), given.x, given.y).c.n).toBe(inRow.c.n);
    // Every level is nine by nine, the first included.
    expect(levels(g).every((lv) => startLevel(g, lv).entities.filter((e) => e.type === "cell").length === 81)).toBe(true);
    expect(start.entities.filter((e) => e.type === "key").map((e) => e.c.n)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });

  test("letter-loom: marks follow the letters, and a repeated letter is marked only as often as the word has it", () => {
    const g = game("letter-loom");
    const start = startLevel(g, levels(g)[0]!); // bloom
    const row = (s: GameState, y: number) =>
      s.entities
        .filter((e) => e.type === "slot" && posOf(e)!.y === y)
        .sort((a, b) => posOf(a)!.x - posOf(b)!.x)
        .map((e) => `${String(e.c.letter)}:${String(e.c.mark)}`);
    const guess = (s: GameState, word: string) => play(g, s, [...[...word].map(key), key("enter")]);
    let state = guess(start, "odour");
    // The first o is elsewhere in the word; the second is in its place; d, u and r are not in it.
    expect(row(state, 0)).toEqual(["o:near", "d:none", "o:exact", "u:none", "r:none"]);
    // Only a word of the lexicon is judged: anything else stays typed, is refused aloud, and costs no guess.
    const refused = dispatch(
      g,
      [..."ooooo"].map(key).reduce((s, input) => dispatch(g, s, input).state, state),
      key("enter"),
    );
    expect(refused.state.vars).toMatchObject({ typed: "ooooo", row: 1 });
    expect(refused).toMatchObject({ sounds: ["no"], toasts: ["OOOOO is not a word"] });
    state = guess(state, "ovolo");
    expect(row(state, 1), "bloom has two: the one in place, and one more").toEqual(["o:near", "v:none", "o:exact", "l:near", "o:none"]);
    expect(state.entities.find((e) => e.type === "key" && e.c.letter === "o")!.c.mark, "a key keeps its best mark").toBe("exact");
    // Too short a word is not judged; DEL takes a letter back.
    const short = play(g, state, [key("b"), key("l"), key("enter"), key("backspace")]);
    expect(short.vars).toMatchObject({ typed: "b", row: 2 });
    const won = guess(state, "bloom");
    expect(won.outcome?.result).toBe("win");
    expect(row(won, 2), "the winning word stays on the board").toEqual(["b:exact", "l:exact", "o:exact", "o:exact", "m:exact"]);
    const lost = ["apple", "beach", "berry", "brick"].reduce(guess, state);
    expect(lost.messages[0]?.text).toBe("The word was BLOOM.");
    expect(dispatch(g, lost, { type: "input.confirm" }).state.outcome?.result).toBe("lose");
  });

  test("bramble-patch: the first dig is safe and opens the ground around it; a flag keeps a square from being dug", () => {
    const g = game("bramble-patch");
    for (const lv of levels(g)) {
      const start = startLevel(g, lv);
      const plots = start.entities.filter((e) => e.type === "plot");
      const first = posOf(plots[Math.floor(plots.length / 2)]!)!;
      const state = dispatch(g, start, click(first.x, first.y)).state;
      const now = state.entities.filter((e) => e.type === "plot");
      expect(now.filter((e) => e.c.mine === true)).toHaveLength(Number(start.vars.thorns));
      expect(state.outcome, lv.title).toBeNull();
      expect(now.filter((e) => e.c.shown === true).length, "the dig spreads over the squares with no bramble near").toBeGreaterThanOrEqual(4);
      // Every number shown is the count of brambles around it.
      for (const e of now.filter((p) => p.c.shown === true)) {
        const near = now.filter((o) => o !== e && Math.abs(posOf(o)!.x - posOf(e)!.x) <= 1 && Math.abs(posOf(o)!.y - posOf(e)!.y) <= 1);
        expect(e.c.n).toBe(near.filter((o) => o.c.mine === true).length);
      }
      const bramble = posOf(now.find((e) => e.c.mine === true)!)!;
      const flagged = dispatch(g, state, { type: "input.hold", cell: bramble }).state;
      expect(dispatch(g, flagged, click(bramble.x, bramble.y)).changed, "a flagged square is not dug").toBe(false);
      expect(dispatch(g, state, click(bramble.x, bramble.y)).state.outcome?.result).toBe("lose");
    }
  });

  test("ivy-trail: the vine steps on its own timer, cannot turn straight back, and grows by one for each drop", () => {
    const g = game("ivy-trail");
    const lv = loadLevel(g, {
      format: "mulmogamescript-level/0",
      game: "ivy-trail",
      title: "t",
      map: ["#######", "#h.o..#", "#.....#", "#######"],
      vars: { pace: 2, goal: 2 },
    });
    let state = startLevel(g, lv);
    const head = () => posOf(state.entities.find((e) => e.type === "head")!)!;
    const tick = (dir: string | null, n = 1) => {
      for (let i = 0; i < n; i++) state = dispatch(g, state, { type: "tick", dir }).state;
    };
    tick(null);
    expect(head(), "nothing moves between steps").toEqual({ x: 1, y: 1 });
    tick("left");
    expect(head(), "left is straight back: ignored").toEqual({ x: 2, y: 1 });
    tick(null, 2);
    expect(head()).toEqual({ x: 3, y: 1 });
    expect(state.vars).toMatchObject({ eaten: 1, length: 4 });
    expect(
      state.entities.filter((e) => e.type === "dew"),
      "another drop appears",
    ).toHaveLength(1);
    tick("down", 2);
    expect(head()).toEqual({ x: 3, y: 2 });
    expect(state.entities.filter((e) => e.type === "vine").map((e) => posOf(e))).toEqual([
      { x: 1, y: 1 },
      { x: 2, y: 1 },
      { x: 3, y: 1 },
    ]);
    tick("down", 2);
    expect(state.outcome?.result, "into the wall").toBe("lose");
    expect(state.timers, "the timer stops with the vine").toBeUndefined();
  });

  test("millrace: water reaches only pipes whose ends meet, and a turn changes where it flows", () => {
    const g = game("millrace");
    const pipe = (x: number, kind: string, turns: number, source = false) => ({
      type: "pipe",
      at: [x, 0],
      with: { kind, turns, ...(source ? { source: true } : {}) },
    });
    const make = (...things: unknown[]) =>
      startLevel(g, loadLevel(g, { format: "mulmogamescript-level/0", game: "millrace", title: "t", map: ["..."], things }));
    const wet = (s: GameState) => s.entities.map((e) => e.c.wet);
    // spring (end, open right) – straight lying across – end open left
    const joined = make(pipe(0, "end", 1, true), pipe(1, "straight", 1), pipe(2, "end", 3));
    expect(wet(joined)).toEqual([true, true, true]);
    expect(joined.outcome?.result).toBe("win");
    const broken = make(pipe(0, "end", 1, true), pipe(1, "straight", 0), pipe(2, "end", 3));
    expect(wet(broken)).toEqual([true, false, false]);
    expect(broken.outcome).toBeNull();
    const turned = dispatch(g, broken, click(1, 0)).state;
    expect(wet(turned)).toEqual([true, true, true]);
    expect(turned.outcome?.result).toBe("win");
    // A hold turns the other way: three quarter turns to the right.
    expect(dispatch(g, broken, { type: "input.hold", cell: { x: 1, y: 0 } }).state.entities[1]!.c.turns).toBe(3);
    // All wet is not enough while an end is open to nothing.
    const leaking = make(pipe(0, "end", 1, true), pipe(1, "tee", 3), pipe(2, "end", 3));
    expect(wet(leaking)).toEqual([true, true, true]);
    expect(leaking.outcome).toBeNull();
  });

  test("orchard-tumble: a chain is shown a step at a time, and each step scores more", () => {
    const g = game("orchard-tumble");
    // The second strawberry falls onto three, which lets the grapes above drop beside three more.
    const map = ["......", "......", "......", "......", "g.....", "s.....", "s.....", "sggg.."];
    const lv = loadLevel(g, { format: "mulmogamescript-level/0", game: "orchard-tumble", title: "t", map, vars: { need: 2 } });
    let state = startLevel(g, lv);
    // Put a strawberry pair where the test needs it, whatever was dealt.
    state = {
      ...state,
      entities: state.entities.map((e) => (e.type === "piece" ? { ...e, c: { ...e.c, hue: "strawberry", pos: { x: 1, y: posOf(e)!.y } } } : e)),
    };
    const tick = (n = 1) => {
      for (let i = 0; i < n; i++) state = dispatch(g, state, { type: "tick", dir: null }).state;
    };
    const fruit = (hue: string) => state.entities.filter((e) => e.type === "fruit" && e.c.hue === hue).length;
    state = dispatch(g, state, { type: "input.button", name: "drop" }).state;
    expect(state.vars.busy).toBe(1);
    tick();
    expect(
      state.entities.filter((e) => e.c.popping === true),
      "the five strawberries are marked before they go",
    ).toHaveLength(5);
    expect(fruit("strawberry")).toBe(5);
    tick(5);
    expect(fruit("strawberry")).toBe(0);
    expect(state.vars).toMatchObject({ chain: 1, score: 50, busy: 1 });
    tick(3);
    expect(
      state.entities.filter((e) => e.c.popping === true),
      "the grape has tumbled down beside the other three",
    ).toHaveLength(4);
    tick(5);
    expect(state.vars).toMatchObject({ chain: 2, best: 2, score: 50 + 4 * 10 * 2 });
    tick(3);
    expect(state.outcome?.result).toBe("win");
  });
});

describe("pantry-run (a maze with hunters, in the script alone)", () => {
  const g = game("pantry-run");
  const make = (map: string[]) => startLevel(g, loadLevel(g, { format: "mulmogamescript-level/0", game: "pantry-run", title: "t", map }));
  const tick = (state: GameState, dir: string | null, n = 1) => {
    for (let i = 0; i < n; i++) state = dispatch(g, state, { type: "tick", dir }).state;
    return state;
  };
  const at = (state: GameState, type: string) => posOf(state.entities.find((e) => e.type === type)!)!;

  test("the mouse keeps running the way it faces, turns where there is a way, and gathers what it runs over", () => {
    let state = make(["#######", "#m....#", "#.###.#", "#.....#", "#######"]);
    state = tick(state, null);
    expect(at(state, "mouse"), "nothing moves before a direction is given").toEqual({ x: 1, y: 1 });
    state = tick(state, "right");
    state = tick(state, null, 2);
    expect(at(state, "mouse")).toEqual({ x: 4, y: 1 });
    expect(state.vars.score).toBe(30);
    // Down is a wall here: the wish is kept, and taken at the first cell where down is open.
    state = tick(state, "down");
    expect(at(state, "mouse")).toEqual({ x: 5, y: 1 });
    state = tick(state, null);
    expect(at(state, "mouse")).toEqual({ x: 5, y: 2 });
    expect(state.vars.dir).toBe("down");
  });

  test("a cat that reaches the mouse costs a life and sends everyone home; the last life loses", () => {
    let state = make(["##########", "#m     A.#", "##########"]);
    const lives = () => Number(state.vars.lives);
    for (let i = 0; i < 40 && lives() === 3; i++) state = tick(state, i === 0 ? "right" : null);
    expect(lives()).toBe(2);
    expect(at(state, "mouse")).toEqual({ x: 1, y: 1 });
    expect(at(state, "cat")).toEqual({ x: 7, y: 1 });
    // Standing still, it is found twice more.
    for (let i = 0; i < 200 && !state.outcome; i++) state = tick(state, null);
    expect(state.outcome?.result).toBe("lose");
  });

  test("one meeting costs one life, however the mouse and the cats came together in that tick", () => {
    let worst = 0;
    let caught = 0;
    for (let wait = 0; wait < 10; wait++) {
      let state = tick(make(["###########", "#m....AA..#", "#.#########", "###########"]), null, wait);
      for (let i = 0; i < 60 && !state.outcome; i++) {
        const before = Number(state.vars.lives);
        state = tick(state, "right");
        worst = Math.max(worst, before - Number(state.vars.lives));
      }
      caught += 3 - Number(state.vars.lives);
    }
    expect(caught, "the mouse did run into the cats").toBeGreaterThan(0);
    expect(worst).toBe(1);
  });

  test("a bell turns the hunt round: cats flee, and one that is run down goes back to its basket for points", () => {
    let state = make(["##########", "#mo...A..#", "#.########", "##########"]);
    state = tick(state, "right");
    expect(state.vars.scare).toBeGreaterThan(30);
    expect(state.entities.find((e) => e.type === "cat")!.c.scared).toBe(true);
    const before = Number(state.vars.score);
    for (let i = 0; i < 30 && Number(state.vars.score) < before + 200; i++) state = tick(state, null);
    expect(Number(state.vars.score), "the cat was cornered at the end of the passage").toBeGreaterThanOrEqual(before + 200);
    expect(state.vars.lives).toBe(3);
    expect(at(state, "cat"), "back in its basket").toEqual({ x: 6, y: 1 });
    expect(state.entities.find((e) => e.type === "cat")!.c.scared).toBe(false);
  });

  test("gathering the last crumb wins, with cats still about", () => {
    const state = tick(make(["#####", "#m.A#", "#####"]), "right");
    expect(state.outcome?.result).toBe("win");
  });
});

// A card is a number: its suit (clubs, diamonds, hearts, spades) times 13, plus ace … king as 0 … 12.
const card = (name: string) =>
  "CDHS".indexOf(name.at(-1)!) * 13 + ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"].indexOf(name.slice(0, -1));
/** A whole deck with the cards named on top, in that order. */
const stacked = (top: string) => {
  const first = top.split(" ").map(card);
  return [...first, ...Array.from({ length: 52 }, (_unused, i) => i).filter((c) => !first.includes(c))];
};
const press = (name: string) => ({ type: "input.button", name });

describe("backroom-blackjack (a deck kept as a list, and no kit)", () => {
  const g = game("backroom-blackjack");
  // The deal goes you, house, you, house (face down); what is drawn after comes next in the deck.
  const table = (top: string, vars: Record<string, unknown> = {}) => {
    const start = startLevel(g, levels(g)[0]!);
    return { ...start, vars: { ...start.vars, deck: stacked(top), ...vars } };
  };
  const play = (state: GameState, ...names: string[]) => names.reduce((s, name) => dispatch(g, s, press(name)).state, state);
  const read = (state: GameState) => dispatch(g, state, { type: "input.confirm" }).state;

  test("it uses the core alone, and deals two cards each with one of the house's face down", () => {
    expect(g.kits).toEqual([]);
    const state = play(table("10C 5D 9H KS"), "deal");
    const cards = state.entities.map((e) => [e.c.owner, e.c.face]);
    expect(cards).toEqual([
      ["you", card("10C")],
      ["dealer", card("5D")],
      ["you", card("9H")],
      ["dealer", "back"],
    ]);
    expect(state.vars).toMatchObject({ phase: "play", stake: 10, chips: 100 });
    expect((state.vars.deck as number[]).length).toBe(48);
    expect(Object.fromEntries(hudValues(g, state).map((item) => [item.label, item.value]))).toMatchObject({ You: "19", House: "5" });
  });

  test("an ace and a ten-card dealt together pay three to two", () => {
    const state = play(table("AS 5D KS 6C"), "deal");
    expect(state.messages[0]?.text).toBe("Blackjack. The house has 11. You win 15.");
    expect(read(state).vars).toMatchObject({ chips: 115, phase: "bet" });
  });

  test("going over 21 loses the stake at once; an ace counts 1 when 11 would be too many", () => {
    const bust = play(table("10C 9D 6H 7S KD"), "deal", "hit");
    expect(bust.messages[0]?.text).toMatch(/^Bust at 26\. The house has 16\. You lose 10\.$/);
    expect(bust.vars.chips).toBe(90);
    const soft = play(table("AC 9D 6H 7S 9S"), "deal", "hit");
    expect(soft.vars.phase, "ace, six and nine are 16").toBe("play");
    expect(hudValues(g, soft).find((item) => item.label === "You")?.value).toBe("16");
  });

  test("on a stand the house turns its card and draws until it has 17", () => {
    const state = play(table("10C 5D 9H 6S 2C 4D KD"), "deal", "stand");
    expect(state.entities.filter((e) => e.c.owner === "dealer").map((e) => e.c.face)).toEqual([card("5D"), card("6S"), card("2C"), card("4D")]);
    expect(state.messages[0]?.text).toBe("You have 19. The house has 17. You win 10.");
    const push = play(table("10C 10D 9H 9S"), "deal", "stand");
    expect(push.messages[0]?.text).toMatch(/A push/);
    expect(push.vars.chips).toBe(100);
  });

  test("a double doubles the stake for exactly one card, and only on the first two", () => {
    const state = play(table("5C 10D 6H 7S 10S"), "deal", "double");
    expect(state.messages[0]?.text).toBe("You have 21. The house has 17. You win 20.");
    const late = play(table("2C 10D 3H 7S 4S 5S"), "deal", "hit");
    expect(dispatch(g, late, press("double")).changed).toBe(false);
  });

  test("the stake is picked from a panel between hands, buttons are there only when they apply, and the table is won at the goal", () => {
    const start = table("AS 5D KS 6C", { chips: 140 });
    // The panel lists the stakes the chips can cover, and marks the one chosen.
    const stakes = panelsOf(g, start).find((panel) => panel.name === "stake")!;
    expect(stakes.items.map((item) => item.label)).toEqual((g.data!.bets as number[]).filter((b) => b <= 140).map((b) => (b === 10 ? "● 10" : String(b))));
    expect(buttonsOf(g, start).map((button) => [button.name, button.label])).toEqual([["deal", "Deal for 10"]]);
    let state = dispatch(g, start, { type: "input.pick", panel: "stake", index: 1 }).state;
    expect(state.vars.bet).toBe(20);
    expect(buttonsOf(g, state)[0]!.label).toBe("Deal for 20");
    expect(dispatch(g, state, { type: "input.pick", panel: "stake", index: 99 }).changed, "no such item").toBe(false);
    expect(dispatch(g, state, press("hit")).changed, "a button that is not there does nothing").toBe(false);
    const dealt = play(state, "deal");
    expect(panelsOf(g, dealt), "no panel while a message shows or a hand is played").toEqual([]);
    expect(dispatch(g, dealt, { type: "input.pick", panel: "stake", index: 0 }).changed, "not during a hand").toBe(false);
    state = read(dealt);
    expect(state.vars.chips).toBe(170);
    expect(state.outcome?.result).toBe("win");
  });

  test("a play begun from a seed of the shell's deals differently, and replays from that seed", () => {
    expect(g.random).toBe("fresh");
    const lv = levels(g)[0]!;
    const deal = (seed: number) => {
      const session = new Session(g, lv, seed);
      session.send(press("deal"));
      return session;
    };
    const faces = (state: GameState) => state.entities.map((e) => e.c.value);
    expect(faces(deal(7).state)).toEqual(faces(deal(7).state));
    expect([8, 9, 10].some((seed) => JSON.stringify(faces(deal(seed).state)) !== JSON.stringify(faces(deal(7).state)))).toBe(true);
    const session = deal(7);
    expect(replay(g, lv, session.log, session.seed)).toEqual(session.state);
  });
});

describe("backroom-poker (reading a hand, in the script)", () => {
  const g = game("backroom-poker");
  // The deal alternates: your five are the 1st, 3rd, … cards of the deck, the rival's the 2nd, 4th, …
  const table = (mine: string, theirs: string, rest = "") => {
    const [a, b] = [mine.split(" "), theirs.split(" ")];
    const start = startLevel(g, levels(g)[0]!);
    const top = [...a.flatMap((c, i) => [c, b[i]!]), ...(rest ? rest.split(" ") : [])].join(" ");
    return dispatch(g, { ...start, vars: { ...start.vars, deck: stacked(top) } }, press("deal")).state;
  };
  const hud = (state: GameState, label: string) => hudValues(g, state).find((item) => item.label === label)?.value;
  const play = (state: GameState, ...names: string[]) => names.reduce((s, name) => dispatch(g, s, press(name)).state, state);
  const dull = "2C 4D 6H 8S 10C";

  test("every kind of hand is named", () => {
    const hands: [string, string][] = [
      ["2C 5D 9H JS KC", "a high card"],
      ["2C 2D 9H JS KC", "a pair"],
      ["2C 2D 9H 9S KC", "two pair"],
      ["2C 2D 2H JS KC", "three of a kind"],
      ["5C 6D 7H 8S 9C", "a straight"],
      ["AC 2D 3H 4S 5C", "a straight"],
      ["10C JD QH KS AC", "a straight"],
      ["QC KD AH 2S 3C", "a high card"],
      ["2H 5H 9H JH KH", "a flush"],
      ["2C 2D 2H JS JC", "a full house"],
      ["2C 2D 2H 2S KC", "four of a kind"],
      ["5S 6S 7S 8S 9S", "a straight flush"],
    ];
    for (const [cards, name] of hands) expect(hud(table(cards, dull), "Hand"), cards).toBe(name);
  });

  test("the better hand takes the pot: by kind, then by the cards that make it, then by the rest", () => {
    const wins = (mine: string, theirs: string) => {
      // Keep all five, draw none, check: a rival without two pair checks behind, and the hands are shown.
      let state = table(mine, theirs);
      for (const x of [0, 2, 4, 6, 8]) state = dispatch(g, state, select(x, 5)).state;
      state = play(state, "draw", "check");
      if (state.vars.phase === "call") state = play(dispatch(g, state, { type: "input.confirm" }).state, "check");
      return Number(state.vars.chips) > 100;
    };
    expect(wins("2C 2D 9H JS KC", "3C 5D 9S JD AC"), "a pair beats ace high").toBe(true);
    expect(wins("KC KD 9H JS 2C", "AC AD 3S 4D 6C"), "aces beat kings").toBe(false);
    expect(wins("KC KD 9H JS AC", "KH KS 9S JD QC"), "the same pair: the ace beside it decides").toBe(true);
    expect(wins("5C 6D 7H 8S 9C", "AC 2D 3H 4S 5D"), "a straight to the nine beats one to the five").toBe(true);
    expect(wins("2H 5H 9H JH KH", "10C JD QH KS AC"), "a flush beats a straight").toBe(true);
    expect(wins("2C 2D 2H JS JC", "3H 6H 9D JH KD"), "a full house beats king high").toBe(true);
  });

  test("tapped cards are kept and the rest are changed for the next of the deck", () => {
    let state = table("KC KD 3H 7S 9C", dull, "AS AH 2S");
    state = dispatch(g, dispatch(g, state, select(0, 5)).state, select(3, 4)).state;
    expect(state.entities.filter((e) => e.c.held === 1).map((e) => e.c.value)).toEqual([card("KC"), card("KD")]);
    expect(dispatch(g, state, select(0, 1)).changed, "the rival's cards are not yours to keep").toBe(false);
    state = play(state, "draw");
    expect(
      state.entities
        .filter((e) => e.c.owner === "you")
        .sort((a, b) => Number(a.c.n) - Number(b.c.n))
        .map((e) => e.c.value),
    ).toEqual(["KC", "KD", "AS", "AH", "2S"].map(card));
    expect(hud(state, "Hand")).toBe("two pair");
    expect(state.vars.phase).toBe("bet");
  });

  test("the rival keeps what it has made and changes the rest, face down", () => {
    const state = play(table(dull, "QC QD 3H 7S 9C", "2S 3S 4S"), "draw");
    // You changed all five first; the rival then took three for the cards beside its queens.
    expect(state.vars.drew).toBe(3);
    const rival = state.entities.filter((e) => e.c.owner === "rival");
    expect(rival.map((e) => e.c.face)).toEqual(["back", "back", "back", "back", "back"]);
    expect(rival.filter((e) => e.c.value === card("QC") || e.c.value === card("QD"))).toHaveLength(2);
  });

  test("a raise drives out a rival with nothing, and is called by one with a pair", () => {
    const keep = (state: GameState) => [0, 2, 4, 6, 8].reduce((s, x) => dispatch(g, s, select(x, 5)).state, state);
    // Nothing, and no ace: it changes three and still has nothing (the next cards are low and unsuited).
    const weak = play(keep(table("KC KD 3H 7S 9C", "2D 4H 6S 8C 10D", "3C 5H 7D")), "draw", "raise");
    expect(weak.messages[0]?.text).toMatch(/Too rich for me/);
    expect(weak.vars.chips).toBe(110);
    const strong = play(keep(table("KC KD 3H 7S 9C", "AC AD 4S 6C 8D", "2H 3S 5D")), "draw", "raise");
    expect(strong.messages[0]?.who).toBe("Showdown");
    expect(strong.vars).toMatchObject({ chips: 70, pot: 60 });
  });

  test("checked to, a rival with two pair bets; calling shows the hands, folding gives up the pot", () => {
    const keep = (state: GameState) => [0, 2, 4, 6, 8].reduce((s, x) => dispatch(g, s, select(x, 5)).state, state);
    let state = play(keep(table("AC AD AH 7S 9C", "KC KD QH QS 2D", "3C")), "draw", "check");
    expect(state.vars.phase).toBe("call");
    state = dispatch(g, state, { type: "input.confirm" }).state;
    const folded = play(state, "fold");
    expect(folded.vars.chips).toBe(90);
    const called = play(state, "check");
    expect(called.messages[0]?.text).toMatch(/You show three of a kind; the rival shows two pair\. The pot of 60 is yours\./);
    expect(called.vars.chips).toBe(130);
  });
});

describe("foghorn-night (a story as data, with pictures and sound)", () => {
  const g = game("foghorn-night");
  const story = (g.data as { story: Record<string, { lines: unknown[] }> }).story;
  const start = () => startLevel(g, levels(g)[0]!);
  /** Reads on to the next choice, then takes the one whose label has the words given. */
  const choose = (state: GameState, words: string) => {
    while (state.messages[0] && !state.messages[0].choices) state = dispatch(g, state, { type: "input.confirm" }).state;
    const index = state.messages[0]!.choices!.findIndex((choice) => choice.label.includes(words));
    expect(index, `a choice with '${words}' among ${state.messages[0]!.choices!.map((c) => c.label).join(" / ")}`).toBeGreaterThanOrEqual(0);
    return dispatch(g, state, { type: "input.choose", index }).state;
  };
  const toEnd = (state: GameState) => {
    while (state.messages[0] && !state.messages[0].choices) state = dispatch(g, state, { type: "input.confirm" }).state;
    return state;
  };

  test("it opens on the first line, with the picture and the sound of its scene", () => {
    const state = start();
    expect(state.messages).toHaveLength(1);
    expect(state.messages[0]?.text).toMatch(/^灯ヶ崎の灯台/);
    expect(state.entities[0]?.c.picture).toBe("cape");
    expect(musicOf(g, state)).toBe("sea");
    const inside = choose(state, "当直室");
    expect(inside.entities[0]?.c.picture).toBe("desk");
    expect(musicOf(g, inside)).toBe("drone");
    expect(dispatch(g, inside, { type: "input.confirm" }).sounds, "the radio crackles on its line").toEqual([]);
    expect(dispatch(g, dispatch(g, inside, { type: "input.confirm" }).state, { type: "input.confirm" }).sounds).toEqual(["static"]);
  });

  test("every scene can be reached, and each of the four endings", () => {
    const scenes = new Set<string>();
    const endings = new Set<string>();
    const seen = new Set<string>();
    const walk = (state: GameState): void => {
      scenes.add(String(state.vars.scene));
      if (state.outcome) return void endings.add(String(state.vars.ending));
      const key = JSON.stringify([state.vars, state.messages]);
      if (seen.has(key)) return;
      seen.add(key);
      for (const input of inputsFor(g, state)) {
        const result = dispatch(g, state, input);
        expect(result.error).toBeUndefined();
        if (result.changed) walk(result.state);
      }
    };
    walk(start());
    expect([...scenes].sort()).toEqual(Object.keys(story).sort());
    expect([...endings].sort()).toEqual(["adrift", "dawn", "late", "together"]);
  });

  test("what was chosen is remembered: the oil can be poured only once it has been fetched", () => {
    let state = choose(choose(start(), "灯室へ上がる"), "かまわず上へ");
    const labels = () => toEnd(state).messages[0]!.choices!.map((choice) => choice.label);
    expect(labels().some((label) => label.includes("油を注ぐ"))).toBe(false);
    state = choose(choose(state, "油を取りに行く"), "灯室へ走る");
    expect(state.vars.flags).toEqual(["oil"]);
    expect(labels().some((label) => label.includes("油を注ぐ"))).toBe(true);
    expect(
      labels().some((label) => label.includes("油を取りに行く")),
      "and there is no going for it twice",
    ).toBe(false);
    state = toEnd(choose(state, "油を注ぐ"));
    expect(state.outcome).toMatchObject({ result: "win" });
    expect(state.vars.ending).toBe("dawn");
  });

  test("carrying the keeper first is in time only if the ship was asked to wait or the wick was trimmed", () => {
    const carry = (first: GameState) => toEnd(choose(choose(choose(first, "降りて戸を開ける"), "桟橋へ"), "源さんを先に運ぶ"));
    expect(carry(choose(start(), "灯室へ上がる")).vars.ending).toBe("late");
    const asked = carry(choose(choose(start(), "当直室"), "無線に応える"));
    expect(asked.vars.ending).toBe("together");
    expect(asked.outcome?.result).toBe("win");
  });
});

describe("the checker", () => {
  const broken = (change: (doc: Record<string, any>) => void) => {
    const doc = structuredClone(gameDoc("lantern-keeper")) as Record<string, any>;
    change(doc);
    try {
      loadGame(doc);
    } catch (error) {
      return (error as MulmoGameScriptError).problems;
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
