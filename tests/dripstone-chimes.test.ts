// Dripstone Chimes: a tune kept as data, sounded and shown by the same ticks, and presses judged by how near in
// ticks they were to a mark's moment.
import { describe, expect, test } from "vitest";
import { bestOf, dispatch, hudValues, replay, startLevel, type GameEvent, type GameState } from "../src/index.ts";
import { playMarks } from "./bots-dripstone-chimes.ts";
import { game, levels } from "./helpers.ts";

const g = game("dripstone-chimes");
const all = levels(g);
const data = g.data as {
  keys: string[];
  line: number;
  see: number;
  lag: number;
  perfectWithin: number;
  goodWithin: number;
  songs: Record<string, { pace: number; fall: number; need: number; end: number; notes: [number, string | null, number | null][] }>;
};
const names = { mark: "drop", lane: "lane", due: "hit", clock: "t", keys: data.keys };
const tick: GameEvent = { type: "tick", dir: null };
const key = (k: string): GameEvent => ({ type: "input.key", key: k });
const play = (level: number, options?: Parameters<typeof playMarks>[3]): GameState => {
  const start = startLevel(g, all[level]!);
  return replay(g, all[level]!, playMarks(g, start, names, options));
};
/** Ticks until the first drop of the first song is `before` ticks from its moment. */
const toFirstDrop = (before: number): GameState => {
  let state = startLevel(g, all[0]!);
  for (let n = 0; n < 2000; n++) {
    state = dispatch(g, state, tick).state;
    const drop = state.entities.find((e) => e.type === "drop");
    if (drop && Number(drop.c.hit) - Number(state.vars.t) === before) return state;
  }
  throw new Error("no drop came");
};

describe("dripstone-chimes", () => {
  test("every song is heard on the ticks its chart says, and each drop crosses the line on its note's tick", () => {
    for (const lv of all) {
      const song = data.songs[String(lv.vars!.song)]!;
      let state = startLevel(g, lv);
      const heard: [number, string][] = [];
      const crossed: number[] = [];
      while (!state.outcome) {
        const result = dispatch(g, state, tick);
        state = result.state;
        const t = Number(state.vars.t);
        for (const name of result.sounds) if (name !== "slip" && name !== "hush") heard.push([t, name]);
        for (const e of state.entities) if (e.type === "drop" && (e.c.pos as { y: number }).y === data.line) crossed.push(t);
      }
      // A note of step n sounds on tick n × pace + 1, whatever else that tick does.
      expect(heard).toEqual(song.notes.filter((n) => n[1] !== null).map((n) => [n[0] * song.pace + 1, n[1]]));
      // Its drop is drawn on the line `see` ticks later (the picture is that far behind the sound), in the chart's lane.
      expect(crossed).toEqual(song.notes.filter((n) => n[2] !== null).map((n) => n[0] * song.pace + 1 + data.see));
      expect(state.outcome?.result).toBe("lose");
      expect(state.vars.score).toBe(0);
      expect(state.vars.missed).toBe(song.notes.filter((n) => n[2] !== null).length);
    }
  });

  test("a press on the moment is Perfect, a few ticks off is Good and worth half, further off hits nothing", () => {
    const judged = (offset: number) => {
      const before = toFirstDrop(-offset);
      const lane = Number(before.entities.find((e) => e.type === "drop")!.c.lane);
      const result = dispatch(g, before, key(data.keys[lane]!));
      const drops = (state: GameState) => state.entities.filter((e) => e.type === "drop").length;
      return { vars: result.state.vars, taken: drops(before) - drops(result.state), pops: result.pops.map((p) => p.text) };
    };
    for (const offset of [-data.perfectWithin, 0, data.perfectWithin]) {
      expect(judged(offset)).toMatchObject({ vars: { score: 100, perfect: 1, good: 0, combo: 1, streak: 1 }, taken: 1, pops: ["Perfect"] });
    }
    expect(judged(-data.goodWithin)).toMatchObject({ vars: { score: 50, perfect: 0, good: 1, combo: 1 }, taken: 1, pops: ["Early"] });
    expect(judged(data.perfectWithin + 1)).toMatchObject({ vars: { score: 50, good: 1 }, pops: ["Late"] });
    expect(judged(data.goodWithin)).toMatchObject({ vars: { score: 50, good: 1 }, pops: ["Late"] });
    // Too early: nothing is hit, the drop is still on its way, and a run would be broken.
    expect(judged(-data.goodWithin - 1)).toMatchObject({ vars: { score: 0, perfect: 0, good: 0, combo: 0 }, taken: 0, pops: [] });
  });

  test("a press in another lane hits nothing and breaks the run; a tap on the lane counts as its key does", () => {
    const first = toFirstDrop(0);
    const lane = Number(first.entities.find((e) => e.type === "drop")!.c.lane);
    const tapped = dispatch(g, first, { type: "input.select", cell: { x: lane * 2 + 1, y: 3 } });
    expect(tapped.state.vars).toMatchObject({ score: 100, combo: 1 });
    expect(tapped.sounds).toEqual(["tap"]);
    expect(tapped.state).toEqual(dispatch(g, first, key(data.keys[lane]!)).state);
    const stray = dispatch(g, tapped.state, key(data.keys[(lane + 1) % 3]!));
    expect(stray.sounds).toEqual(["stray"]);
    expect(stray.state.vars).toMatchObject({ score: 100, combo: 0, streak: 1 });
    // A key of a lane this song does not have, and any other letter, do nothing at all.
    expect(dispatch(g, first, key("l")).changed).toBe(false);
    expect(dispatch(g, first, key("q")).changed).toBe(false);
  });

  test("the press that starts the clock is not judged, and a drop that gets past is a Miss", () => {
    const start = startLevel(g, all[0]!);
    expect(dispatch(g, start, key("d")).changed).toBe(false);
    let state = toFirstDrop(0);
    for (let n = 0; n < data.goodWithin; n++) state = dispatch(g, state, tick).state;
    expect(state.vars.missed).toBe(0);
    const late = dispatch(g, state, tick);
    expect(late.state.vars).toMatchObject({ missed: 1, combo: 0 });
    expect(late.pops.map((p) => p.text)).toEqual(["Miss"]);
    expect(late.sounds).toContain("slip");
  });

  test("hits in a row are worth more, up to a cap; pressing every drop a few ticks off passes with far less", () => {
    const exact = play(0);
    const marks = data.songs["first-drops"]!.notes.filter((n) => n[2] !== null).length;
    expect(exact.vars).toMatchObject({ perfect: marks, good: 0, missed: 0, streak: marks, combo: marks });
    expect(exact.vars.score).toBe(Array.from({ length: marks }, (_, i) => 100 + 2 * Math.min(i, 25)).reduce((a, b) => a + b, 0));
    expect(bestOf(g, exact)).toBe(exact.vars.score);
    expect(hudValues(g, exact).map((item) => `${item.label} ${item.value}`)).toEqual([`Score ${String(exact.vars.score)}`, "To pass 1600", `Run ${marks}`]);
    for (const offset of [-4, 4]) {
      const off = play(0, { offset });
      expect(off.vars).toMatchObject({ perfect: 0, good: marks, missed: 0 });
      expect(Number(off.vars.score)).toBe(Number(exact.vars.score) - 50 * marks);
      expect(off.outcome?.result).toBe("win");
    }
    // Further off than a Good allows, nothing is hit at all.
    expect(play(0, { offset: data.goodWithin + 1 }).vars).toMatchObject({ score: 0, missed: marks });
  });

  test("a song is lost by pressing nothing, and by hitting too few; every other drop missed is not enough", () => {
    for (const [index, lv] of all.entries()) {
      const idle = play(index, { only: () => false });
      expect(idle.outcome?.result).toBe("lose");
      expect(idle.vars.score).toBe(0);
      const half = play(index, { only: (mark) => mark % 2 === 0 });
      expect(half.outcome?.result).toBe("lose");
      expect(Number(half.vars.score)).toBeGreaterThan(0);
      expect(Number(half.vars.score)).toBeLessThan(data.songs[String(lv.vars!.song)]!.need);
    }
  });

  test("the songs rise: each is faster and asks for more than the one before, and the lanes grow from three to five", () => {
    const songs = all.map((lv) => data.songs[String(lv.vars!.song)]!);
    for (let i = 1; i < songs.length; i++) {
      expect(songs[i]!.pace).toBeLessThan(songs[i - 1]!.pace);
      expect(songs[i]!.need).toBeGreaterThan(songs[i - 1]!.need);
    }
    expect(all.map((lv) => startLevel(g, lv).entities.filter((e) => e.type === "lane").length)).toEqual([3, 3, 4, 4, 5]);
    // A song lasts between twenty and forty seconds.
    for (const song of songs) {
      const seconds = (song.end * song.pace) / g.clock!.ticksPerSecond;
      expect(seconds).toBeGreaterThan(20);
      expect(seconds).toBeLessThan(40);
    }
  });
});
