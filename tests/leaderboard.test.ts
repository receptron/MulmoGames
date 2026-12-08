// The boards of scores, run as the site runs them but with SQLite in memory: a play is sent, played again by the
// service, and kept only as what it really ended with.
import { readdirSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { handle, type Env } from "../share/api.ts";
import { MOST_RUNS_A_DAY, MOST_RUN_BYTES } from "../share/leaderboard.ts";
import { award, targetOf } from "../share/points.ts";
import { ranked } from "../share/ranked.ts";
import { RANKED } from "../share/ranked-ids.ts";
import { MOST_INPUTS, load, verify } from "../share/replay.ts";
import { dailySeed } from "../src/daily.ts";
import { bestOf, dispatch, startLevel, type GameEvent } from "../src/index.ts";
import { pack, unpack } from "../src/replay.ts";
import { solve } from "../src/solve.ts";
import { game as sample, levelDocs, gameDoc, levels as sampleLevels } from "./helpers.ts";
import { database } from "./sqlite.ts";

const NOW = Date.parse("2026-12-08T10:00:00Z");
const TODAY = "2026-12-08";
const { game, levels } = load(ranked["pebble-pop"]!);

/** A whole play of a beach: a cluster found, again and again. `from` chooses which of those there are, for plays that differ. */
function played(level: number, seed: number, from = 0): { log: GameEvent[]; score: number } {
  let state = startLevel(game, levels[level]!, { seed });
  const log: GameEvent[] = [];
  while (!state.outcome) {
    const cells = [];
    for (let y = 0; y < state.height; y++) for (let x = 0; x < state.width; x++) cells.push({ x, y });
    const able = cells.map((cell) => ({ type: "input.select", cell })).filter((tried) => dispatch(game, state, tried).changed);
    if (able.length === 0) throw new Error("no cluster, and no end");
    const input = able[from % able.length]!;
    log.push(input);
    state = dispatch(game, state, input).state;
  }
  return { log, score: bestOf(game, state)! };
}

let env: Env;
const ask = async (method: string, path: string, body?: unknown, key?: string, ip = "203.0.113.7") => {
  const response = await handle(
    new Request(`https://example.test${path}`, {
      method,
      headers: { "cf-connecting-ip": ip, ...(key ? { authorization: `Bearer ${key}` } : {}) },
      ...(body === undefined ? {} : { body: typeof body === "string" ? body : JSON.stringify(body) }),
    }),
    env,
  );
  return { status: response.status, body: (await response.json()) as any };
};
const YESTERDAY = "2026-12-07";
const daily = (from = 0, day = TODAY) => played(game.daily!.level, dailySeed("pebble-pop", day), from);
const sent = (run: { log: GameEvent[] }, more: Record<string, unknown> = {}) => ({ game: "pebble-pop", daily: TODAY, log: pack(run.log), ...more });

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  env = { SCORES: database(), ranked, ADMIN_TOKEN: "keeper-of-the-site" };
});
afterEach(() => void vi.useRealTimers());

describe("a play written down", () => {
  test("a run of one input is written once, and read back as it was", () => {
    const tick = { type: "tick", dir: "left" };
    const log = [tick, tick, tick, { type: "tick", dir: null }, { type: "input.button", name: "jump" }, tick, tick];
    expect(pack(log)).toEqual([[tick, 3], { type: "tick", dir: null }, { type: "input.button", name: "jump" }, [tick, 2]]);
    expect(unpack(pack(log), 100)).toEqual(log);
    expect(pack([])).toEqual([]);
  });
  test("what is not a log is refused, and so is one too long — before it is written out", () => {
    expect(unpack({}, 10)).toMatch(/list/);
    expect(unpack([5], 10)).toMatch(/input/);
    expect(unpack([[{ type: "tick" }, 0.5]], 10)).toMatch(/whole number/);
    expect(unpack([[{ type: "tick" }, 1e12]], MOST_INPUTS)).toMatch(/at most 20000/);
  });
});

describe("playing a play again", () => {
  test("the score is what the play ends with", () => {
    const run = daily();
    expect(verify(ranked["pebble-pop"]!, { daily: TODAY, log: pack(run.log) }, NOW)).toEqual({
      level: game.daily!.level,
      daily: TODAY,
      seed: dailySeed("pebble-pop", TODAY),
      score: run.score,
      inputs: run.log.length,
      // What the play ended with, for the milestones a game gives points for.
      vars: expect.objectContaining({ score: run.score }),
    });
    const free = played(2, 77);
    expect(verify(ranked["pebble-pop"]!, { level: 2, seed: 77, log: free.log }, NOW)).toMatchObject({ level: 2, daily: "", seed: 77, score: free.score });
  });
  test("a play that did not happen does not stand", () => {
    const bundle = ranked["pebble-pop"]!;
    const run = daily();
    const refusal = (sent: Parameters<typeof verify>[1]) => verify(bundle, sent, NOW);
    // Not finished; an input that does nothing; a rule's own event; a move taken back; more after the end.
    expect(refusal({ daily: TODAY, log: run.log.slice(0, -1) })).toMatch(/not ended/);
    expect(refusal({ daily: TODAY, log: [run.log[0]!, run.log[0]!, run.log[0]!, ...run.log.slice(1)] })).toMatch(/input \d+: /);
    expect(refusal({ daily: TODAY, log: [{ type: "score.add", by: 1000 }, ...run.log] })).toMatch(/not something a player does/);
    expect(refusal({ daily: TODAY, log: [run.log[0]!, { type: "input.restart" }, ...run.log] })).toMatch(/not part of a play/);
    // Neither game can take a move back at all: there it is an input that does nothing.
    expect(refusal({ daily: TODAY, log: [run.log[0]!, { type: "input.undo" }, ...run.log] })).toMatch(/does nothing/);
    expect(refusal({ daily: TODAY, log: [...run.log, run.log[0]!] })).toMatch(/already ended/);
    expect(refusal({ daily: TODAY, log: [] })).toMatch(/at least one/);
    // Another board's play: the same inputs on a beach dealt from another seed.
    expect(refusal({ level: game.daily!.level, seed: 12345, log: run.log })).toBeTypeOf("string");
  });
  test("the day's board is today's or yesterday's, dealt from the date and nothing else", () => {
    const bundle = ranked["pebble-pop"]!;
    const yesterday = played(game.daily!.level, dailySeed("pebble-pop", "2026-12-07"));
    expect(verify(bundle, { daily: "2026-12-07", log: yesterday.log }, NOW)).toMatchObject({ daily: "2026-12-07" });
    const tomorrow = played(game.daily!.level, dailySeed("pebble-pop", "2026-12-09"));
    expect(verify(bundle, { daily: "2026-12-09", log: tomorrow.log }, NOW)).toMatch(/not today's/);
    expect(verify(bundle, { daily: "2026-12-06", log: yesterday.log }, NOW)).toMatch(/not today's/);
    expect(verify(bundle, { daily: TODAY, level: 3, log: daily().log }, NOW)).toMatch(/not that level/);
    expect(verify(bundle, { level: 0, log: daily().log }, NOW)).toMatch(/seed/);
    expect(verify(bundle, { level: 9, seed: 1, log: daily().log }, NOW)).toMatch(/level/);
  });
  test("a play that takes too long to play again is given up", () => {
    let time = 0;
    expect(verify(ranked["pebble-pop"]!, { daily: TODAY, log: daily().log }, NOW, () => (time += 1000))).toBe("the play takes too long to play again");
  });
});

describe("the boards", () => {
  test("the games given to the service are the ones on disk, whole", () => {
    for (const id of RANKED) {
      expect(ranked[id]!.levels, id).toHaveLength(readdirSync(new URL(`../games/${id}/levels/`, import.meta.url)).length);
      expect(ranked[id]!.levels, id).toEqual(levelDocs(id));
      expect(ranked[id]!.game, id).toEqual(gameDoc(id));
    }
    // And the page offers a board for exactly those.
    expect([...RANKED].sort()).toEqual(Object.keys(ranked).sort());
  });

  test("Grove Doubles: a grove of the day played to its end stands, with the score its slides made; each game has its own boards", async () => {
    const grove = load(ranked["grove-doubles"]!);
    const seed = dailySeed("grove-doubles", TODAY);
    let state = startLevel(grove.game, grove.levels[0]!, { seed });
    const log: GameEvent[] = [];
    // Whichever way moves something, in a fixed order of trying, until the grove is full and nothing matches.
    while (!state.outcome) {
      const input = ["left", "down", "right", "up"].map((dir) => ({ type: "input.move", dir })).find((tried) => dispatch(grove.game, state, tried).changed)!;
      log.push(input);
      state = dispatch(grove.game, state, input).state;
    }
    expect(state.outcome.result).toBe("end");
    const score = bestOf(grove.game, state)!;
    expect(score).toBeGreaterThan(0);
    // Another day's stones come differently: the same slides do not make the same play.
    expect(verify(ranked["grove-doubles"]!, { daily: "2026-12-07", log: pack(log) }, NOW)).not.toMatchObject({ score });
    const posted = await ask("POST", "/api/scores", { game: "grove-doubles", daily: TODAY, log: pack(log), name: "Sato" });
    expect(posted).toMatchObject({ status: 201, body: { score, daily: { rank: 1, of: 1 }, all: { rank: 1, of: 1 } } });
    expect((await ask("GET", `/api/scores/grove-doubles?daily=${TODAY}`)).body.top).toMatchObject([{ name: "Sato", score }]);
    expect((await ask("GET", `/api/scores/pebble-pop?daily=${TODAY}`)).body.of).toBe(0);
  });

  test("a first score takes a name and gives a key; the board shows it", async () => {
    const run = daily();
    const nameless = await ask("POST", "/api/scores", sent(run));
    expect(nameless).toMatchObject({ status: 400, body: { field: "name" } });
    const first = await ask("POST", "/api/scores", sent(run, { name: "Sato" }));
    expect(first.status).toBe(201);
    expect(first.body).toMatchObject({
      score: run.score,
      name: "Sato",
      daily: { date: TODAY, rank: 1, of: 1, best: run.score, improved: true },
      all: { rank: 1, of: 1, best: run.score, improved: true },
    });
    expect(first.body.key).toMatch(/^[A-Za-z0-9]{32}$/);

    const day = await ask("GET", `/api/scores/pebble-pop?level=${game.daily!.level}&daily=${TODAY}`);
    expect(day.body).toMatchObject({ game: "pebble-pop", daily: TODAY, of: 1, top: [{ rank: 1, name: "Sato", score: run.score }] });
    expect(day.body.name).toBeUndefined();
    const mine = await ask("GET", `/api/scores/pebble-pop?level=${game.daily!.level}`, undefined, first.body.key);
    expect(mine.body).toMatchObject({ of: 1, name: "Sato", you: { rank: 1, score: run.score } });
    // Neither the key nor its hash is anywhere in what a board tells.
    expect(JSON.stringify([day.body, mine.body])).not.toContain(first.body.key);
    expect(Object.keys(day.body.top[0]).sort()).toEqual(["at", "name", "rank", "run", "score"]);
  });

  test("a claimed score counts for nothing: only the play does", async () => {
    const run = daily();
    const lied = await ask("POST", "/api/scores", sent(run, { name: "Sato", score: 999_999, metric: 999_999 }));
    expect(lied.body.score).toBe(run.score);
    const forged = await ask("POST", "/api/scores", {
      ...sent(run, { name: "Mallory" }),
      log: [...pack(run.log), { type: "input.select", cell: { x: 0, y: 0 } }],
    });
    expect(forged.status).toBe(422);
    expect(forged.body.error).toMatch(/does not stand/);
    // A play that did not stand takes no name either.
    expect((await ask("GET", "/api/scores/pebble-pop")).body.of).toBe(1);
    expect((await ask("POST", "/api/scores", sent(run, { name: "Mallory" }))).status).toBe(201);
  });

  test("a player has one place on a board, and only a better play takes it", async () => {
    const plays = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((from) => daily(from)).sort((a, b) => a.score - b.score);
    const [low, high] = [plays[0]!, plays[plays.length - 1]!];
    expect(high.score).toBeGreaterThan(low.score);
    const first = await ask("POST", "/api/scores", sent(high, { name: "Sato" }));
    const key = first.body.key as string;
    const worse = await ask("POST", "/api/scores", sent(low), key);
    expect(worse.body).toMatchObject({ score: low.score, daily: { best: high.score, improved: false, of: 1 }, all: { best: high.score, improved: false } });
    expect(worse.body.key).toBeUndefined();

    vi.setSystemTime(NOW + 60_000);
    const other = await ask("POST", "/api/scores", sent(low, { name: "Lark" }));
    expect(other.body.daily).toMatchObject({ rank: 2, of: 2, improved: true });
    const better = await ask("POST", "/api/scores", sent(high), other.body.key);
    // The same score, made later: behind whoever made it first.
    expect(better.body.daily).toMatchObject({ rank: 2, of: 2, best: high.score, improved: true });
    const board = await ask("GET", `/api/scores/pebble-pop?level=${game.daily!.level}&daily=${TODAY}`, undefined, other.body.key);
    expect(board.body.top.map((row: { name: string }) => row.name)).toEqual(["Sato", "Lark"]);
    expect(board.body.you).toEqual({ rank: 2, score: high.score });

    // The play that is kept can be read, and played again by anybody.
    const run = await ask("GET", `/api/runs/${board.body.top[0].run}`);
    expect(run.body).toMatchObject({ game: "pebble-pop", daily: TODAY, name: "Sato", score: high.score, seed: dailySeed("pebble-pop", TODAY) });
    expect(verify(ranked["pebble-pop"]!, { daily: run.body.daily, log: run.body.log }, NOW)).toMatchObject({ score: high.score });
    expect((await ask("GET", "/api/runs/nothinghere12")).status).toBe(404);
  });

  test("a free play is on the board of all time alone, whatever its seed", async () => {
    const run = played(1, 4242);
    const posted = await ask("POST", "/api/scores", { game: "pebble-pop", level: 1, seed: 4242, log: pack(run.log), name: "Sato" });
    expect(posted.body.daily).toBeUndefined();
    expect(posted.body.all).toMatchObject({ rank: 1, of: 1, best: run.score });
    expect((await ask("GET", `/api/scores/pebble-pop?level=1&daily=${TODAY}`)).body.of).toBe(0);
    expect((await ask("GET", "/api/scores/pebble-pop?level=1")).body.top[0]).toMatchObject({ name: "Sato", score: run.score });
    expect((await ask("GET", "/api/scores/pebble-pop?level=0")).body.of).toBe(0);
  });

  test("a name is one player's: taken once, kept names refused, another's key unknown", async () => {
    const run = daily();
    await ask("POST", "/api/scores", sent(run, { name: "Sato" }));
    expect(await ask("POST", "/api/scores", sent(run, { name: "ｓａｔｏ" }))).toMatchObject({ status: 409, body: { field: "name" } });
    expect(await ask("POST", "/api/scores", sent(run, { name: "Claude Official" }))).toMatchObject({ status: 400, body: { field: "name" } });
    expect((await ask("POST", "/api/scores", sent(run), "not-a-key")).status).toBe(403);
    // A key this site has not seen, of the right shape (one a maker holds from sharing a game), is taken with a name.
    const held = "a".repeat(32);
    expect((await ask("POST", "/api/scores", sent(run), held)).status).toBe(400);
    expect((await ask("POST", "/api/scores", sent(run, { name: "Maker" }), held)).body).toMatchObject({ name: "Maker" });
    // The name chosen first stays: a second is not taken in its place.
    expect((await ask("POST", "/api/scores", sent(run, { name: "Other" }), held)).body.name).toBe("Maker");
  });

  test("the key and the name of the boards are the same person's where games are shared", async () => {
    const kept = new Map<string, string>();
    env.GAMES = {
      get: async (key) => kept.get(key) ?? null,
      put: async (key, value) => void kept.set(key, value),
      delete: async (key) => void kept.delete(key),
      list: async ({ prefix }) => ({ keys: [...kept.keys()].filter((name) => name.startsWith(prefix)).map((name) => ({ name })) }),
    };
    const lantern = { game: JSON.parse(JSON.stringify(sample("lantern-keeper"))), levels: sampleLevels(sample("lantern-keeper")).slice(0, 1) };
    const scored = await ask("POST", "/api/scores", sent(daily(), { name: "Sato" }));
    // The key a first score gave shares a game, under the name the score stands under.
    const shared = await ask("POST", "/api/games", lantern, scored.body.key);
    expect(shared).toMatchObject({ status: 201, body: { author: "Sato" } });
    expect(shared.body.key).toBeUndefined();
    expect((await ask("GET", "/api/owner", undefined, scored.body.key)).body).toMatchObject({ name: "Sato", games: [{ id: shared.body.id }] });
    // Nobody else takes that name by sharing a game, and a key known nowhere is still unknown.
    expect(await ask("POST", "/api/games", { ...lantern, name: "sato" })).toMatchObject({ status: 409, body: { field: "name" } });
    expect((await ask("POST", "/api/games", lantern, "b".repeat(32))).status).toBe(403);
    // And a name first taken by sharing a game is not another's on the boards.
    const maker = await ask("POST", "/api/games", { ...lantern, name: "Lark" });
    expect(await ask("POST", "/api/scores", sent(daily(), { name: "Lark" }))).toMatchObject({ status: 409, body: { field: "name" } });
    // Its holder is told the name before any score, and has it on the boards whatever name is sent, or none.
    expect((await ask("GET", "/api/scores/pebble-pop", undefined, maker.body.key)).body).toMatchObject({ name: "Lark", of: 1 });
    expect((await ask("POST", "/api/scores", sent(daily(), { name: "Somebody Else" }), maker.body.key)).body).toMatchObject({ name: "Lark" });
    expect(
      (await ask("POST", "/api/scores", { ...sent(daily(), { name: "Somebody Else" }), daily: undefined, level: 0, seed: 1, log: pack(played(0, 1).log) }))
        .status,
    ).toBe(201);
  });

  test("what is asked wrongly is told so", async () => {
    expect((await ask("POST", "/api/scores", { ...sent(daily(), { name: "Sato" }), game: "dawn-bell" })).status).toBe(404);
    expect((await ask("POST", "/api/scores", { ...sent(daily(), { name: "Sato" }), game: "__proto__" })).status).toBe(404);
    expect((await ask("GET", "/api/scores/dawn-bell")).status).toBe(404);
    expect((await ask("GET", "/api/scores/pebble-pop?daily=today")).status).toBe(400);
    expect((await ask("POST", "/api/scores", "{")).status).toBe(400);
    expect((await ask("POST", "/api/scores", " ".repeat(MOST_RUN_BYTES + 1))).status).toBe(413);
    env = { ranked };
    // A site with no database: asked for a board it says there is none, and a play sent to it cannot be kept.
    expect(await ask("GET", "/api/scores/pebble-pop")).toEqual({ status: 200, body: { kept: false } });
    expect((await ask("POST", "/api/scores", sent(daily(), { name: "Sato" }))).status).toBe(503);
  });

  test("one place sends only so many plays a day", async () => {
    const run = sent(daily(), { name: "Sato" });
    (env.SCORES as ReturnType<typeof database>).raw.prepare("INSERT INTO sent (key, day, count) VALUES ('old', '2026-12-01', 5)").run();
    const key = (await ask("POST", "/api/scores", run)).body.key as string;
    const raw = (env.SCORES as ReturnType<typeof database>).raw;
    // Yesterday's counts are forgotten with the day's first play.
    expect(raw.prepare("SELECT COUNT(*) AS n FROM sent").get()).toEqual({ n: 1 });
    raw.prepare("UPDATE sent SET count = ?").run(MOST_RUNS_A_DAY);
    expect((await ask("POST", "/api/scores", run, key)).status).toBe(429);
    expect((await ask("POST", "/api/scores", run, key, "198.51.100.9")).status).toBe(201);
  });

  test("the keeper takes a name away, with its scores", async () => {
    const posted = await ask("POST", "/api/scores", sent(daily(), { name: "Rude Name" }));
    expect((await ask("DELETE", "/api/players/Rude%20Name", undefined, posted.body.key)).status).toBe(403);
    expect((await ask("DELETE", "/api/players/Rude%20Name", undefined, "keeper-of-the-site")).status).toBe(200);
    expect((await ask("GET", "/api/scores/pebble-pop")).body).toMatchObject({ of: 0, top: [] });
    expect((await ask("DELETE", "/api/players/Rude%20Name", undefined, "keeper-of-the-site")).status).toBe(404);
  });
});

describe("a board where the lowest is best (a puzzle's moves)", () => {
  const keeper = { game: gameDoc("lantern-keeper"), levels: levelDocs("lantern-keeper") };
  const puzzle = load(keeper);
  const start = () => startLevel(puzzle.game, puzzle.levels[0]!);
  const short = solve(puzzle.game, start()).inputs;
  /** A solution that begins with a step the shortest does not: longer by a move or more. */
  const long = (() => {
    for (const dir of ["left", "right", "up", "down"]) {
      const step = { type: "input.move", dir };
      const stepped = dispatch(puzzle.game, start(), step);
      if (!stepped.changed) continue;
      const rest = solve(puzzle.game, stepped.state);
      if (rest.solved && rest.inputs.length + 1 > short.length) return [step, ...rest.inputs];
    }
    throw new Error("every first step is the shortest way");
  })();
  const moves = (log: GameEvent[]) => ({ game: "lantern-keeper", level: 0, log: pack(log) });
  beforeEach(() => void (env = { SCORES: database(), ranked: { "lantern-keeper": keeper } }));

  test("the play is measured in its moves, and only when it was won", () => {
    expect(puzzle.game.bestIs).toBe("lowest");
    // The way a best is better is said only of a game that has one.
    expect(() => load({ game: { ...gameDoc("lantern-keeper"), best: undefined }, levels: [] })).toThrow(/bestIs/);
    expect(verify(keeper, { level: 0, log: pack(short) }, NOW)).toMatchObject({ level: 0, daily: "", seed: null, score: short.length });
    expect(verify(keeper, { level: 0, log: pack(long) }, NOW)).toMatchObject({ score: long.length });
    expect(verify(keeper, { level: 0, log: pack(short.slice(0, -1)) }, NOW)).toMatch(/has not ended/);
    // A puzzle is not dealt from a seed.
    expect(verify(keeper, { level: 0, seed: 5, log: pack(short) }, NOW)).toMatch(/not dealt from a seed/);
  });

  test("its board of the day is one of its levels, each in its turn: the date says which, nobody else", () => {
    expect(puzzle.game.daily).toMatchObject({ levels: "each", epoch: TODAY });
    // The first day is the first level; the day before it was the last one's turn, where this solution solves nothing.
    expect(verify(keeper, { daily: TODAY, log: pack(short) }, NOW)).toMatchObject({ level: 0, daily: TODAY, seed: null, score: short.length });
    expect(verify(keeper, { daily: TODAY, level: 3, log: pack(short) }, NOW)).toMatch(/not that level/);
    expect(typeof verify(keeper, { daily: YESTERDAY, log: pack(short) }, NOW)).toBe("string");
    const last = puzzle.levels.length - 1;
    const ending = solve(puzzle.game, startLevel(puzzle.game, puzzle.levels[last]!)).inputs;
    expect(verify(keeper, { daily: YESTERDAY, log: pack(ending) }, NOW)).toMatchObject({ level: last, daily: YESTERDAY, score: ending.length });
    // And round again when every level has had its day.
    const round = NOW + puzzle.levels.length * 86_400_000;
    expect(verify(keeper, { daily: new Date(round).toISOString().slice(0, 10), log: pack(short) }, round)).toMatchObject({ level: 0 });
  });

  test("fewer moves stand ahead, a longer play does not replace a shorter, and a shorter one does", async () => {
    const first = await ask("POST", "/api/scores", { ...moves(long), name: "Sato" });
    expect(first.body).toMatchObject({ score: long.length, all: { rank: 1, of: 1, best: long.length, improved: true } });
    vi.setSystemTime(NOW + 60_000);
    const other = await ask("POST", "/api/scores", { ...moves(short), name: "Lark" });
    expect(other.body.all).toMatchObject({ rank: 1, of: 2, best: short.length, improved: true });
    // Lark's longer play afterwards changes nothing of theirs.
    const worse = await ask("POST", "/api/scores", moves(long), other.body.key);
    expect(worse.body).toMatchObject({ score: long.length, all: { rank: 1, of: 2, best: short.length, improved: false } });
    let board = await ask("GET", "/api/scores/lantern-keeper?level=0", undefined, first.body.key);
    expect(board.body.top.map((row: { name: string; score: number }) => [row.name, row.score])).toEqual([
      ["Lark", short.length],
      ["Sato", long.length],
    ]);
    expect(board.body.you).toEqual({ rank: 2, score: long.length });
    // Sato finds the shortest way too: the same moves, made later, stand behind.
    vi.setSystemTime(NOW + 120_000);
    const better = await ask("POST", "/api/scores", moves(short), first.body.key);
    expect(better.body.all).toMatchObject({ rank: 2, of: 2, best: short.length, improved: true });
    board = await ask("GET", "/api/scores/lantern-keeper?level=0");
    expect(board.body.top.map((row: { name: string }) => row.name)).toEqual(["Lark", "Sato"]);
  });
});

describe("the boards for somebody signed in", () => {
  const TOKEN = "t".repeat(40);
  const here = "https://example.test";
  /** A user and a term kept as the sign-in keeps them, and requests that carry the term's cookie. */
  const signedIn = async (id: string, named: string, token = TOKEN) => {
    const db = env.SCORES as ReturnType<typeof database>;
    const at = new Date(NOW).toISOString();
    db.raw
      .prepare("INSERT INTO users (id, handle, handle_lower, display_name, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)")
      .run(id, named, named.toLowerCase(), named, at, at);
    const hash = Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token))).toString("hex");
    db.raw.prepare("INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)").run(hash, id, NOW / 1000 + 86_400, at);
    return async (method: string, path: string, body?: unknown, origin: string | null = here) => {
      const response = await handle(
        new Request(`${here}${path}`, {
          method,
          headers: { cookie: `__Host-mg_session=${token}`, ...(origin ? { origin } : {}) },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        }),
        env,
      );
      return { status: response.status, body: (await response.json()) as any };
    };
  };

  test("a score stands under their handle with no name asked and no key told, and follows the handle", async () => {
    const as = await signedIn("user000000000001", "Sato_K");
    const run = daily();
    // Before any score, the board already knows who they are.
    expect((await as("GET", `/api/scores/pebble-pop?level=0&daily=${TODAY}`)).body.name).toBe("@Sato_K");
    const posted = await as("POST", "/api/scores", sent(run));
    expect(posted.status).toBe(201);
    expect(posted.body).toMatchObject({ score: run.score, name: "@Sato_K", daily: { rank: 1, of: 1 } });
    expect(posted.body.key).toBeUndefined();
    const board = await as("GET", `/api/scores/pebble-pop?level=0&daily=${TODAY}`);
    expect(board.body).toMatchObject({ name: "@Sato_K", you: { rank: 1 }, top: [{ name: "@Sato_K", score: run.score }] });
    // Renamed at X and signed in again: the same scores, under the handle as it is now — on the board at once, with
    // no new score, and on the play as it is read.
    (env.SCORES as ReturnType<typeof database>).raw.prepare("UPDATE users SET handle = 'sato_new', handle_lower = 'sato_new'").run();
    const after = await ask("GET", `/api/scores/pebble-pop?level=0&daily=${TODAY}`);
    expect(after.body).toMatchObject({ of: 1, top: [{ name: "@sato_new" }] });
    expect((await ask("GET", `/api/runs/${after.body.top[0].run}`)).body.name).toBe("@sato_new");
    await as("POST", "/api/scores", sent(run));
    expect((await ask("GET", `/api/scores/pebble-pop?level=0&daily=${TODAY}`)).body).toMatchObject({ of: 1, top: [{ name: "@sato_new" }] });
    // Somebody else has the old handle now: theirs is another place, under that name.
    const other = await signedIn("user000000000002", "SATO_k", "u".repeat(40));
    expect((await other("POST", "/api/scores", sent(daily(1)))).body.name).toBe("@SATO_k");
    expect((await ask("GET", `/api/scores/pebble-pop?level=0&daily=${TODAY}`)).body.top.map((row: { name: string }) => row.name).sort()).toEqual([
      "@SATO_k",
      "@sato_new",
    ]);
  });

  test("a handle that changed hands leaves the earlier scores under no name, and a name typed can never be a handle", async () => {
    const first = await signedIn("user000000000001", "Sato_K");
    await first("POST", "/api/scores", sent(daily()));
    // The handle goes to another account before its first holder signs in again (as the sign-in leaves it).
    (env.SCORES as ReturnType<typeof database>).raw.prepare("UPDATE users SET handle = '!' || id, handle_lower = '!' || id").run();
    // At once, before anybody posts again: the score is nobody's by name.
    expect((await ask("GET", `/api/scores/pebble-pop?level=0&daily=${TODAY}`)).body.top.map((row: { name: string }) => row.name)).toEqual(["—"]);
    const second = await signedIn("user000000000002", "sato_k", "u".repeat(40));
    expect((await second("POST", "/api/scores", sent(daily(1)))).status).toBe(201);
    const names = (await ask("GET", `/api/scores/pebble-pop?level=0&daily=${TODAY}`)).body.top.map((row: { name: string }) => row.name).sort();
    expect(names).toEqual(["@sato_k", "—"]);
    // The first holder, with no handle at the moment, is asked to sign in again, and is told no name.
    expect(await first("POST", "/api/scores", sent(daily()))).toMatchObject({ status: 403, body: { error: expect.stringMatching(/sign in again/) } });
    expect((await first("GET", `/api/scores/pebble-pop?level=0&daily=${TODAY}`)).body.name).toBeUndefined();
    expect(await ask("POST", "/api/scores", sent(daily(), { name: "@sato_k" }))).toMatchObject({ status: 400, body: { field: "name" } });
  });

  test("a cookie alone posts nothing from another site, an account set aside posts nothing, and a key still says who it is", async () => {
    const as = await signedIn("user000000000001", "Sato_K");
    const run = daily();
    expect((await as("POST", "/api/scores", sent(run), "https://elsewhere.test")).status).toBe(403);
    expect((await as("POST", "/api/scores", sent(run), null)).status).toBe(403);
    (env.SCORES as ReturnType<typeof database>).raw.prepare("UPDATE users SET blocked = 1").run();
    expect((await as("POST", "/api/scores", sent(run))).status).toBe(403);
    expect((await ask("GET", `/api/scores/pebble-pop?level=0&daily=${TODAY}`)).body.of).toBe(0);
    // The keeper takes a signed-in player off the boards by the name the boards show.
    (env.SCORES as ReturnType<typeof database>).raw.prepare("UPDATE users SET blocked = 0").run();
    expect((await as("POST", "/api/scores", sent(run))).status).toBe(201);
    expect((await ask("DELETE", "/api/players/%40nobody_here", undefined, "keeper-of-the-site")).status).toBe(404);
    expect((await ask("DELETE", "/api/players/%40sato_k", undefined, "keeper-of-the-site")).status).toBe(200);
    expect((await ask("GET", `/api/scores/pebble-pop?level=0&daily=${TODAY}`)).body.of).toBe(0);
    // With a key, as ever: a name is chosen and a key told.
    const keyed = await ask("POST", "/api/scores", sent(run, { name: "Lark" }));
    expect(keyed.body).toMatchObject({ name: "Lark", key: expect.stringMatching(/^[A-Za-z0-9]{32}$/) });
    // Once the site has signing in, a score is put there by somebody signed in and nobody else: no name, no key.
    env.X_CLIENT_ID = "client-id";
    expect(await ask("POST", "/api/scores", sent(run, { name: "Wren" }))).toMatchObject({ status: 401, body: { signIn: true } });
    expect(await ask("POST", "/api/scores", sent(run), keyed.body.key)).toMatchObject({ status: 401 });
    expect((await ask("GET", `/api/scores/pebble-pop?level=0&daily=${TODAY}`)).body).toMatchObject({ signInNeeded: true, top: [{ name: "Lark" }] });
    expect((await as("POST", "/api/scores", sent(run))).status).toBe(201);
  });
});

describe("points for playing", () => {
  const here = "https://example.test";
  const db = () => (env.SCORES as ReturnType<typeof database>).raw;
  const signedIn = async (id: string, named: string, token: string) => {
    const at = new Date(NOW).toISOString();
    db()
      .prepare("INSERT INTO users (id, handle, handle_lower, display_name, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)")
      .run(id, named, named.toLowerCase(), named, at, at);
    const hash = Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token))).toString("hex");
    db()
      .prepare("INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)")
      .run(hash, id, NOW / 1000 + 86_400, at);
    return async (method: string, path: string, body?: unknown) => {
      const response = await handle(
        new Request(`${here}${path}`, {
          method,
          headers: { cookie: `__Host-mg_session=${token}`, origin: here },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        }),
        env,
      );
      return { status: response.status, body: (await response.json()) as any };
    };
  };

  test("today's board has a target, the same for everybody: a play that passes it earns the day's point, once", async () => {
    const as = await signedIn("user000000000001", "Sato_K", "t".repeat(40));
    const board = await ask("GET", `/api/scores/pebble-pop?level=0&daily=${TODAY}`);
    const target = targetOf(ranked["pebble-pop"]!, TODAY)!;
    expect(target).toBeGreaterThan(0);
    expect(board.body.target).toBe(target);
    // Not on a day that is past, nor on a board that is nobody's day.
    expect((await ask("GET", `/api/scores/pebble-pop?level=0&daily=${YESTERDAY}`)).body.target).toBeUndefined();
    expect((await ask("GET", "/api/scores/pebble-pop?level=0")).body.target).toBeUndefined();

    // A play that does not pass the target earns nothing.
    const plays = Array.from({ length: 12 }, (_, from) => daily(from));
    const short = plays.find((play) => play.score <= target)!;
    const better = plays.find((play) => play.score > target)!;
    expect((await as("POST", "/api/scores", sent(short))).body.points).toEqual({ earned: 0, total: 0, for: [] });
    expect((await as("POST", "/api/scores", sent(better))).body.points).toEqual({ earned: 1, total: 1, for: [`daily:${TODAY}`] });
    // Sent again, and bettered: the day's point is earned once.
    expect((await as("POST", "/api/scores", sent(better))).body.points).toEqual({ earned: 0, total: 1, for: [] });
    expect(db().prepare("SELECT user_id, bucket, kind, source_key, delta, status FROM point_ledger").all()).toEqual([
      {
        user_id: "user000000000001",
        bucket: "player",
        kind: "earn_achievement",
        source_key: `achieve:pebble-pop:daily:${TODAY}:user000000000001`,
        delta: 1,
        status: "confirmed",
      },
    ]);
    expect(db().prepare("SELECT player_points, creator_points FROM users").get()).toEqual({ player_points: 1, creator_points: 0 });
  });

  test("yesterday's board and a free play earn nothing, and neither does anybody who is not signed in", async () => {
    const as = await signedIn("user000000000001", "Sato_K", "t".repeat(40));
    expect((await as("POST", "/api/scores", { ...sent(daily(1, YESTERDAY)), daily: YESTERDAY })).body.points).toEqual({ earned: 0, total: 0, for: [] });
    expect((await as("POST", "/api/scores", { game: "pebble-pop", level: 2, seed: 77, log: pack(played(2, 77).log) })).body.points).toEqual({
      earned: 0,
      total: 0,
      for: [],
    });
    const target = targetOf(ranked["pebble-pop"]!, TODAY)!;
    const better = Array.from({ length: 12 }, (_, from) => daily(from)).find((play) => play.score > target)!;
    const keyed = await ask("POST", "/api/scores", sent(better, { name: "Lark" }));
    expect(keyed.status).toBe(201);
    expect(keyed.body.points).toBeUndefined();
    expect(db().prepare("SELECT COUNT(*) AS n FROM point_ledger").get()).toEqual({ n: 0 });
  });

  test("a puzzle of the day solved earns the day's point, once, however many moves it took", async () => {
    const as = await signedIn("user000000000001", "Sato_K", "t".repeat(40));
    const puzzle = load(ranked["lantern-keeper"]!);
    const solved = solve(puzzle.game, startLevel(puzzle.game, puzzle.levels[0]!)).inputs;
    const first = await as("POST", "/api/scores", { game: "lantern-keeper", daily: TODAY, log: pack(solved) });
    expect(first.body).toMatchObject({ score: solved.length, daily: { rank: 1, of: 1 }, all: { rank: 1, of: 1 } });
    expect(first.body.points).toEqual({ earned: 1, total: 1, for: [`daily:${TODAY}`] });
    expect((await as("POST", "/api/scores", { game: "lantern-keeper", daily: TODAY, log: pack(solved) })).body.points).toEqual({
      earned: 0,
      total: 1,
      for: [],
    });
    // The same level played as itself, on no day, is on its board of all time and earns nothing.
    expect((await as("POST", "/api/scores", { game: "lantern-keeper", level: 0, log: pack(solved) })).body.points).toEqual({ earned: 0, total: 1, for: [] });
    // The day's board is asked for by its level, and has no target: solving it is the whole of it.
    const board = await ask("GET", `/api/scores/lantern-keeper?level=0&daily=${TODAY}`);
    expect(board.body.top).toHaveLength(1);
    expect(board.body.target).toBeUndefined();
  });

  test("a milestone of a game is earned by the first play that ends with it, and never again", async () => {
    const at = new Date(NOW).toISOString();
    db()
      .prepare("INSERT INTO users (id, handle, handle_lower, display_name, created_at, updated_at) VALUES ('user000000000001', 'a', 'a', 'A', ?, ?)")
      .run(at, at);
    const run = { level: 0, daily: "", seed: 1, score: 9000, inputs: 10, vars: { best: 1024 } };
    const give = (vars: Record<string, unknown>) =>
      award(env.SCORES!, "user000000000001", ranked["grove-doubles"]!, { ...run, vars }, TODAY, at, () => crypto.randomUUID().slice(0, 16));
    expect(await give({ best: 1024 })).toEqual({ earned: 0, total: 0, for: [] });
    expect(await give({ best: 2048 })).toEqual({ earned: 5, total: 5, for: ["stone-2048"] });
    expect(await give({ best: 4096 })).toEqual({ earned: 0, total: 5, for: [] });
  });
});
