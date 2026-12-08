// The board of the day: the date arithmetic (no clock is read in the simulation), the seed everyone's play of a day
// begins from, and what a player hands on of a play that ended.
import { describe, expect, test } from "vitest";
import { dailyLevel, dailySeed, dayCount, dayNumber, dayOf } from "../src/daily.ts";
import { bestOf, dispatch, loadGame, shareOf, startLevel } from "../src/engine.ts";
import { MulmoGameScriptError } from "../src/types.ts";
import { game, gameDoc, levels } from "./helpers.ts";

describe("the board of the day", () => {
  test("a date is found from a moment, and a count of days from a date, as the calendar has them", () => {
    // Every day of twelve years, leap days and a century's end among them, against the platform's own calendar.
    for (const from of [Date.UTC(1999, 0, 1), Date.UTC(2023, 0, 1), Date.UTC(2099, 0, 1)]) {
      for (let i = 0; i < 366 * 4; i++) {
        const ms = from + i * 86_400_000;
        const date = new Date(ms).toISOString().slice(0, 10);
        expect(dayOf(ms)).toBe(date);
        expect(dayOf(ms + 86_399_999)).toBe(date);
        expect(dayCount(date)).toBe(ms / 86_400_000);
      }
    }
    expect(dayCount("2026-13-01")).toBeNull();
    expect(dayCount("tomorrow")).toBeNull();
  });

  test("the days are numbered from the game's first, and there is none before it", () => {
    expect(dayNumber("2026-12-01", "2026-12-01")).toBe(1);
    expect(dayNumber("2026-12-01", "2026-12-08")).toBe(8);
    expect(dayNumber("2026-12-01", "2027-12-01")).toBe(366);
    expect(dayNumber("2026-12-01", "2026-11-30")).toBeNull();
  });

  test("the day's level is the one dealt anew, or each level in its turn and round again", () => {
    expect(dailyLevel({ level: 2, epoch: "2026-12-01" }, 5, "2026-12-08")).toBe(2);
    const each = { level: 0, levels: "each" as const, epoch: "2026-12-08" };
    expect(["2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11", "2026-12-12"].map((day) => dailyLevel(each, 3, day))).toEqual([0, 1, 2, 0, 1]);
    // A day before the first has a level too (a play begun before midnight is yesterday's): the round runs backwards.
    expect(dailyLevel(each, 3, "2026-12-07")).toBe(2);
    expect(dailyLevel(each, 3, "no day")).toBe(0);
  });

  test("a day's seed is the same wherever it is worked out, and another for another day or game", () => {
    expect([dailySeed("pebble-pop", "2026-12-08"), dailySeed("pebble-pop", "2026-12-09"), dailySeed("grove-doubles", "2026-12-08")]).toMatchInlineSnapshot(`
      [
        -1892335425,
        -704831463,
        363355083,
      ]
    `);
    const seeds = new Set(Array.from({ length: 400 }, (_, i) => dailySeed("pebble-pop", dayOf(Date.UTC(2026, 11, 1) + i * 86_400_000))));
    expect(seeds.size).toBe(400);
  });

  test("Pebble Pop has a board of the day: the same beach for the same day, another the next", () => {
    const g = game("pebble-pop");
    expect(g.daily).toEqual({ level: 0, epoch: "2026-12-01" });
    const beach = levels(g)[g.daily!.level]!;
    const on = (date: string) => JSON.stringify(startLevel(g, beach, { seed: dailySeed(g.id, date) }));
    expect(on("2026-12-08")).toBe(on("2026-12-08"));
    expect(on("2026-12-08")).not.toBe(on("2026-12-09"));
  });

  test("what is handed on of a play is the game's own line, filled from the state at the end", () => {
    const g = game("pebble-pop");
    let state = startLevel(g, levels(g)[1]!, { seed: 5 });
    expect(shareOf(g, state)).toBe(`0 points — ${state.entities.length} left`);
    // Any cluster taken: the line follows the score.
    for (const entity of state.entities) {
      const pos = entity.c.pos as { x: number; y: number };
      const next = dispatch(g, state, { type: "input.select", cell: { x: pos.x, y: pos.y } });
      if (next.changed) {
        state = next.state;
        break;
      }
    }
    expect(state.vars.score).toBeGreaterThan(0);
    expect(shareOf(g, state)).toBe(`${state.vars.score} points — ${state.entities.length} left`);
    expect(shareOf(game("harbour-fresco"), startLevel(game("harbour-fresco"), levels(game("harbour-fresco"))[0]!))).toBeNull();
    // Where the lowest is best, a play that ended without being won is not measured, and nothing is said of it.
    const doc = gameDoc("lantern-keeper") as { outcomes: unknown[] };
    const lost = loadGame({
      ...doc,
      best: "moves",
      bestIs: "lowest",
      outcomes: [{ result: "lose", when: "moves >= 1", message: "Out of oil." }, ...doc.outcomes],
    });
    const keeper = dispatch(lost, startLevel(lost, levels(lost)[0]!), { type: "input.move", dir: "right" }).state;
    expect(keeper.outcome?.result).toBe("lose");
    expect(shareOf(lost, keeper)).toBeNull();
    expect(bestOf(lost, keeper)).toBeNull();
    expect(shareOf(lost, startLevel(lost, levels(lost)[0]!))).toBe("Every lantern lit in 0 moves (0 pushes)");
  });

  test("a board of the day needs a game dealt from the play's seed, and a share line is checked like any text", () => {
    const problems = (change: (doc: Record<string, unknown>) => void): string => {
      const doc = structuredClone(gameDoc("pebble-pop"));
      change(doc);
      try {
        loadGame(doc);
        return "";
      } catch (error) {
        if (!(error instanceof MulmoGameScriptError)) throw error;
        return error.problems.map((problem) => `${problem.path}: ${problem.message}`).join("\n");
      }
    };
    expect(problems(() => undefined)).toBe("");
    expect(problems((doc) => delete doc.random)).toMatch(/daily: a board of the day is dealt from the play's seed/);
    expect(problems((doc) => (doc.share = "{scor} points"))).toMatch(/share/);
    expect(problems((doc) => (doc.daily = { level: 0, epoch: "December" }))).toMatch(/daily\.epoch/);
  });
});
