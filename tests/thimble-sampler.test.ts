// Thimble Sampler: a picture-logic puzzle whose level is only the picture. The clues are worked out by the script,
// the margin they are drawn in is derived from them, and a level is vetted completely: the game's own checks, then
// a proof from the clues as drawn that the picture is the only answer.
import { describe, expect, test } from "vitest";
import { dispatch, hudValues, resolveView, Session, startLevel, type GameEvent, type GameState } from "../src/index.ts";
import { fillIn, readClues, solveClues, thimbleSampler, vetLevel } from "./bots-thimble-sampler.ts";
import { game, level, levelDocs, levels } from "./helpers.ts";

const g = game("thimble-sampler");
const doc = (map: string[], vars?: Record<string, unknown>) => ({
  format: "mulmogamescript-level/0",
  game: g.id,
  title: "test",
  map,
  ...(vars ? { vars } : {}),
});
const BOAT = ["..w..", ".ww..", "www..", "..n..", "nnnnn"];
/** A square of the picture, counted from its own corner: the margin is the script's business. */
const at = (state: GameState, x: number, y: number) => ({ x: Number(state.vars.ox) + x, y: Number(state.vars.oy) + y });
const select = (state: GameState, x: number, y: number) => ({ type: "input.select", cell: at(state, x, y) });
const hold = (state: GameState, x: number, y: number) => ({ type: "input.hold", cell: at(state, x, y) });
const path = (state: GameState, cells: [number, number][]) => ({ type: "input.path", cells: cells.map(([x, y]) => at(state, x, y)) });
const button = (name: string) => ({ type: "input.button", name });
const move = (dir: string) => ({ type: "input.move", dir });
/** What the player has put on the linen, as rows of text: # a stitch, x marked bare, . untouched. */
const worked = (state: GameState): string[] => {
  const rows = Array.from({ length: Number(state.vars.h) }, () => Array.from({ length: Number(state.vars.w) }, () => "."));
  for (const e of state.entities) if (e.type === "cell") rows[Number(e.c.gy)]![Number(e.c.gx)] = [".", "#", "x"][Number(e.c.mark)]!;
  return rows.map((row) => row.join(""));
};
const cellAt = (state: GameState, x: number, y: number) => state.entities.find((e) => e.type === "cell" && e.c.gx === x && e.c.gy === y)!;
const readOut = (state: GameState, label: string) => hudValues(g, state).find((item) => item.label === label)?.value;
const play = (state: GameState, ...inputs: GameEvent[]) => inputs.reduce((now, input) => dispatch(g, now, input).state, state);

describe("thimble-sampler", () => {
  test("a level is only the picture: the script counts its runs and draws them in a margin it sizes itself", () => {
    const start = startLevel(g, level(g, BOAT));
    expect(readClues(start, thimbleSampler)).toEqual({ rows: [[1], [2], [3], [1], [5]], cols: [[1, 1], [2, 1], [5], [1], [1]] });
    // One number beside a row needs one column; two above a column need two rows.
    expect(start.vars).toMatchObject({ w: 5, h: 5, ox: 1, oy: 2 });
    expect([start.width, start.height]).toEqual([6, 7]);
    // A wider picture with more runs in a line gets a wider margin, by the same rule.
    const wide = startLevel(g, level(g, ["#.#.#.#.#", ".........", "#########", ".........", "#.#.#.#.#"]));
    expect(wide.vars).toMatchObject({ w: 9, h: 5, ox: 4, oy: 2 });
    expect(wide.width).toBe(13);
    // A line with no stitch at all is drawn as a 0 and is met from the start.
    expect(readClues(wide, thimbleSampler).rows[1]).toEqual([]);
    expect(wide.entities.filter((e) => e.type === "count" && e.c.axis === "row" && e.c.line === 1).map((e) => e.c.n)).toEqual([0]);
    expect(readOut(wide, "Lines")).toBe("2/14");
    // Every number lies inside the margin, clear of the squares.
    for (const e of wide.entities.filter((e) => e.type === "count")) {
      const pos = e.c.pos as { x: number; y: number };
      if (e.c.axis === "row") expect(pos.x >= -0.25 && pos.x <= 3.05, `row clue at ${pos.x}`).toBe(true);
      else expect(pos.y >= -0.25 && pos.y <= 1.08, `column clue at ${pos.y}`).toBe(true);
    }
  });

  test("nothing drawn tells a stitch of the picture from bare linen until the sampler is finished", () => {
    const start = startLevel(g, level(g, BOAT, { paper: "b" } as never));
    const look = (state: GameState, x: number, y: number) => {
      const view = resolveView(g, state, cellAt(state, x, y));
      return `${view.shape} ${view.color} ${view.size} ${view.text?.value ?? ""}`;
    };
    // (2,0) is of the picture and (0,0) is not; untouched they look the same.
    expect(look(start, 2, 0)).toBe(look(start, 0, 0));
    // A stitch in the wrong place looks like one in the right place, and is not refused.
    const both = play(start, select(start, 2, 0), select(start, 0, 0));
    expect(look(both, 0, 0)).toBe(look(both, 2, 0));
    expect(worked(both)[0]).toBe("#.#..");
  });

  test("a tap stitches, a second marks the square bare, a third clears it; Skip and a hold mark bare at once", () => {
    const start = startLevel(g, level(g, BOAT));
    let state = start;
    const marks = [];
    for (let i = 0; i < 3; i++) {
      const result = dispatch(g, state, select(start, 1, 1));
      marks.push([worked(result.state)[1], result.sounds[0]]);
      state = result.state;
    }
    expect(marks).toEqual([
      [".#...", "stitch"],
      [".x...", "skip"],
      [".....", "pull"],
    ]);
    // A hold (a right click) marks bare, and takes the mark away again.
    state = play(state, hold(start, 4, 0));
    expect(worked(state)[0]).toBe("....x");
    expect(worked(play(state, hold(start, 4, 0)))[0]).toBe(".....");
    // With the Skip brush a tap marks bare; nothing is at the hoop while the pointer plays, so the button itself changes no square.
    state = play(state, button("skip"));
    expect(state.vars.brush).toBe(2);
    expect(worked(state).join("")).toBe("....x" + ".".repeat(20));
    state = play(state, select(start, 3, 0));
    expect(worked(state)[0]).toBe("...xx");
    // A tap on the clues does nothing.
    expect(dispatch(g, state, { type: "input.select", cell: { x: 0, y: 0 } }).changed).toBe(false);
  });

  test("a drag works a whole run in one move: the same mark along the row or column it began in, over nothing else", () => {
    const start = startLevel(g, level(g, BOAT));
    // The bottom row, wobbling up into the row above on the way: the run stays in its row.
    let state = play(
      start,
      path(start, [
        [0, 4],
        [1, 4],
        [1, 3],
        [2, 3],
        [2, 4],
        [3, 4],
        [4, 4],
      ]),
    );
    expect(worked(state)).toEqual([".....", ".....", ".....", ".....", "#####"]);
    expect(readOut(state, "Stitches")).toBe("5");
    // Down a column: the drag begins on an untouched square, so it stitches the untouched ones and leaves the stitch it meets.
    state = play(
      state,
      hold(start, 2, 1),
      path(start, [
        [2, 0],
        [2, 1],
        [2, 2],
        [2, 3],
        [2, 4],
      ]),
    );
    expect(worked(state).map((row) => row[2])).toEqual(["#", "x", "#", "#", "#"]);
    // Begun on a stitch, the same drag marks the stitches bare — what a second tap does — and it is one move to take back.
    const session = new Session(g, level(g, BOAT));
    session.send(
      path(start, [
        [0, 4],
        [4, 4],
      ]),
    );
    session.send(
      path(start, [
        [4, 4],
        [1, 4],
      ]),
    );
    expect(worked(session.state)[4]).toBe("#xxxx");
    session.send({ type: "input.undo" });
    expect(worked(session.state)[4]).toBe("#####");
    // A drag that ends on the clues stops at the edge of the linen.
    const out = play(start, { type: "input.path", cells: [at(start, 1, 0), at(start, 0, 0), { x: 0, y: Number(start.vars.oy) }] });
    expect(worked(out)[0]).toBe("##...");
  });

  test("with keys the arrows move a hoop, Space stitches under it and X marks bare", () => {
    const start = startLevel(g, level(g, BOAT));
    const hoop = (state: GameState) => state.entities.find((e) => e.type === "hoop")!;
    expect(resolveView(g, start, hoop(start)).opacity).toBe(0);
    // The first arrow shows the hoop where it is; the next ones move it, and it stops at the edge.
    let state = play(start, move("right"));
    expect(resolveView(g, state, hoop(state)).opacity).toBe(1);
    expect(hoop(state).c.pos).toEqual(at(start, 0, 0));
    state = play(state, move("right"), move("right"), move("up"));
    expect(hoop(state).c.pos).toEqual(at(start, 2, 0));
    state = play(state, button("stitch"), move("left"), button("skip"));
    expect(worked(state)[0]).toBe(".x#..");
    // The same key again takes the mark away.
    expect(worked(play(state, button("skip")))[0]).toBe("..#..");
    // A tap puts the hoop away again: the buttons then only choose what a tap does.
    state = play(state, select(start, 4, 4));
    expect(resolveView(g, state, hoop(state)).opacity).toBe(0);
  });

  test("a line whose stitches match its numbers fades, and one that is spoiled comes back", () => {
    const start = startLevel(g, level(g, BOAT));
    const clue = (state: GameState, axis: string, line: number) =>
      resolveView(
        g,
        state,
        state.entities.find((e) => e.type === "count" && e.c.axis === axis && e.c.line === line)!,
      ).text?.color;
    const done = dispatch(
      g,
      start,
      path(start, [
        [0, 4],
        [4, 4],
      ]),
    );
    expect(done.sounds).toEqual(["stitch", "line"]);
    expect(done.state.vars.rowDone).toEqual([0, 0, 0, 0, 1]);
    // Columns 3 and 4 hold their one stitch already.
    expect(done.state.vars.colDone).toEqual([0, 0, 0, 1, 1]);
    expect(clue(done.state, "row", 4)).not.toBe(clue(start, "row", 4));
    expect(clue(done.state, "row", 3)).toBe(clue(start, "row", 3));
    // The numbers are met wherever the stitches are: a run in the wrong squares fades its row too, and tells nothing.
    const wrong = play(start, select(start, 4, 0));
    expect((wrong.vars.rowDone as number[])[0]).toBe(1);
    const spoiled = play(done.state, select(start, 0, 4));
    expect(spoiled.vars.rowDone).toEqual([0, 0, 0, 0, 0]);
  });

  test("the last stitch shows the picture in its threads, on the level's paper, and the marks are gone", () => {
    const lv = level(g, BOAT, { paper: "b" } as never);
    const start = startLevel(g, lv);
    const { answers } = solveClues(readClues(start, thimbleSampler));
    expect(answers).toHaveLength(1);
    const inputs = fillIn(start, thimbleSampler, answers[0]!);
    const almost = play(start, hold(start, 0, 0), ...inputs.slice(0, -1));
    expect(almost.outcome).toBeNull();
    const last = dispatch(g, almost, inputs.at(-1)!);
    expect(last.sounds.at(-1)).toBe("finished");
    const end = last.state;
    expect(end.outcome).toEqual({ result: "win", message: "Every count is met: the sampler is finished." });
    const colour = (x: number, y: number) => resolveView(g, end, cellAt(end, x, y)).color;
    expect([colour(2, 0), colour(2, 3), colour(0, 0)]).toEqual(["#fffaf0", "#7b4c2c", "#3f82c9"]);
    expect(resolveView(g, end, cellAt(end, 0, 0)).text).toBeUndefined();
    expect(worked(end).map((row) => row.replace(/x/g, "."))).toEqual(BOAT.map((row) => row.replace(/[a-z]/g, "#")));
  });

  test("the game's own checks refuse a level that cannot be a puzzle, in words its author can act on", () => {
    expect(() => startLevel(g, level(g, [".....", ".....", ".....", ".....", "....."]))).toThrow(/at least one stitch/);
    expect(() => startLevel(g, level(g, ["##..", "##..", "....", "...#"]))).toThrow(/from 5 to 15 squares wide/);
    expect(() =>
      startLevel(
        g,
        level(
          g,
          Array.from({ length: 5 }, () => "#".repeat(16)),
        ),
      ),
    ).toThrow(/from 5 to 15 squares wide/);
    expect(() => startLevel(g, level(g, ["#####", "###", "#####", "#####", "#####"]))).toThrow(/every row of `map` has the same number of characters/);
    expect(() => startLevel(g, level(g, BOAT, { paper: "z" } as never))).toThrow(/one thread letter/);
    expect(() => level(g, ["#####", "#?###", "#####", "#####", "#####"])).toThrow(/'\?' \(column 2\) is not in the game's legend/);
    // The cheapest sign of a second answer, caught by the script itself: two lone stitches corner to corner.
    expect(() => startLevel(g, level(g, ["#####", ".....", ".#...", "..#..", "....."]))).toThrow(/could sit on the other diagonal/);
    // Joined to something, the same two are no longer free to swap.
    expect(startLevel(g, level(g, ["#####", ".#...", ".#...", "..#..", "....."])).vars.loose).toBe(0);
  });

  test("vetLevel is the whole of what a submission needs: it proves the answer is the only one, from the clues as drawn", () => {
    const good = vetLevel(g, doc(BOAT));
    expect(good).toMatchObject({ ok: true, problems: [], answers: 1, logicOnly: true });
    expect(good.inputs).toHaveLength(5);
    // Passes every check of the script, and still has two answers: only the solver can tell.
    const anchor = ["....#....", "...#.#...", "....#....", "..#####..", "....#....", "#...#...#", "#...#...#", ".#..#..#.", "..#####.."];
    expect(startLevel(g, level(g, anchor)).vars.loose).toBe(0);
    const ambiguous = vetLevel(g, doc(anchor));
    expect(ambiguous.ok).toBe(false);
    expect(ambiguous.answers).toBe(2);
    expect(ambiguous.problems[0]).toMatch(/more than one answer.*Two answers differ in \d+ squares: column \d+ of row \d+/);
    // Whatever is wrong is said, never thrown: a document of the wrong shape, a level the script's checks refuse.
    expect(vetLevel(g, { format: "mulmogamescript-level/0", game: g.id, title: "t" }).problems[0]).toMatch(/exactly one of 'map'/);
    expect(vetLevel(g, doc(BOAT, { rows: 3 })).ok).toBe(true);
    expect(vetLevel(g, doc(BOAT, { cheat: 1 })).problems[0]).toMatch(/'cheat' is not declared/);
    expect(vetLevel(g, doc(["#####", ".....", ".#...", "..#..", "....."])).problems[0]).toMatch(/levelChecks\.\d: Two lone stitches/);
    // What a level sets cannot stand in for the picture: the script works everything out again at the start.
    const forged = startLevel(g, level(g, BOAT, { rows: [[5]], won: 1, ox: 9 } as never));
    expect(forged.vars).toMatchObject({ won: 0, ox: 1 });
    expect(forged.outcome).toBeNull();
  });

  test("every bundled picture has exactly one answer, found by line logic alone, and sizes run from 5 × 5 to 15 × 15", () => {
    const docs = levelDocs(g.id);
    expect(docs.length).toBeGreaterThanOrEqual(12);
    const sizes: number[] = [];
    for (const each of docs) {
      const { title, map } = each as { title: string; map: string[] };
      const verdict = vetLevel(g, each);
      expect(verdict.problems, title).toEqual([]);
      expect(verdict, title).toMatchObject({ ok: true, answers: 1, logicOnly: true });
      sizes.push(map[0]!.length * map.length);
    }
    expect(sizes[0]).toBe(25);
    expect(Math.max(...sizes)).toBe(225);
    // They grow: no picture is smaller than the one before it.
    expect(sizes).toEqual([...sizes].sort((a, b) => a - b));
    // The largest margin still leaves the board within what a level may be.
    for (const lv of levels(g)) {
      const start = startLevel(g, lv);
      expect(start.width).toBeLessThanOrEqual(20);
      expect(start.height).toBeLessThanOrEqual(20);
    }
  });
});
