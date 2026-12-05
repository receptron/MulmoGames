// Hearthfrost: a board game against an opponent whose thinking is written in the script — the legal moves, the
// evaluation of a position and the look-ahead are all `functions` of game.json, run inside one input.
import { describe, expect, test } from "vitest";
import { dispatch, hudValues, Session, startLevel, type GameState } from "../src/index.ts";
import { game, level, levels } from "./helpers.ts";

const g = game("hearthfrost");
const select = (x: number, y: number) => ({ type: "input.select", cell: { x, y } });
const move = (dir: string) => ({ type: "input.move", dir });

/** The board as rows of text again: o ember, x crystal, . an empty pane. */
function drawn(state: GameState): string[] {
  const rows = Array.from({ length: state.height }, () => Array.from({ length: state.width }, () => " "));
  for (const e of state.entities) {
    const { x, y } = e.c.pos as { x: number; y: number };
    if (e.type === "pane" && rows[y]![x] === " ") rows[y]![x] = ".";
    if (e.type === "lead") rows[y]![x] = "#";
    if (e.type === "piece") rows[y]![x] = e.c.side === 1 ? "o" : "x";
  }
  return rows.map((row) => row.join(""));
}
const readOut = (state: GameState, label: string) => hudValues(g, state).find((item) => item.label === label)?.value;

describe("hearthfrost", () => {
  test("an ember thaws every run of crystals that ends at another ember, in all eight directions at once", () => {
    const start = startLevel(g, level(g, ["o.o.o", ".xxx.", "ox.xo", ".xxx.", "o.o.o"]));
    expect(start.vars).toMatchObject({ embers: 8, frost: 8 });
    const after = dispatch(g, start, select(2, 2));
    expect(drawn(after.state)).toEqual(["o.o.o", ".ooo.", "ooooo", ".ooo.", "o.o.o"]);
    // Nothing of the Frost is left to answer with, and nothing for the player to enclose: the game is over.
    expect(after.state.outcome?.result).toBe("win");
  });

  test("a run that does not end at an ember stays as it is", () => {
    // Across, the crystal at (1,0) is enclosed; down from (2,0) the two crystals end at the edge.
    const after = dispatch(g, startLevel(g, level(g, ["ox.", "..x", "..x"])), select(2, 0)).state;
    expect(drawn(after)).toEqual(["ooo", "..x", "..x"]);
  });

  test("only a pane that encloses something may be tapped; the legal ones are listed for the picture", () => {
    const start = startLevel(g, levels(g)[0]!);
    expect(drawn(start)).toEqual(["....", ".xo.", ".ox.", "...."]);
    // (0,1), (1,0), (3,2), (2,3) as places in the padded list the script keeps.
    expect(start.vars.open).toEqual([8, 13, 22, 27]);
    const refused = dispatch(g, start, select(0, 0));
    expect(refused.changed).toBe(false);
    expect(refused.sounds).toEqual(["no"]);
    expect(dispatch(g, start, select(1, 1)).changed, "an occupied pane").toBe(false);
  });

  test("the Frost answers within the same input, and Undo takes back the move and the answer together", () => {
    const session = new Session(g, levels(g)[0]!);
    const result = session.send(select(0, 1));
    expect(result.changed).toBe(true);
    // Four pieces, plus the player's and the Frost's.
    expect(session.state.entities.filter((e) => e.type === "piece")).toHaveLength(6);
    expect(readOut(session.state, "Embers")).toBe("3");
    expect(readOut(session.state, "Frost")).toBe("3");
    expect(readOut(session.state, "Turn")).toBe("Yours");
    expect(session.send({ type: "input.undo" }).changed).toBe(true);
    expect(drawn(session.state)).toEqual(["....", ".xo.", ".ox.", "...."]);
    expect(session.state.vars).toMatchObject({ embers: 2, frost: 2, lastAt: -1 });
  });

  test("each move is shown in steps: a ring where it will land, the piece, then what it turned", () => {
    const start = startLevel(g, levels(g)[0]!);
    const { frames } = dispatch(g, start, select(0, 1), { frames: true });
    const seen = frames.map((frame) => ({
      glow: frame.state.entities.filter((e) => e.type === "glow").length,
      pieces: frame.state.entities.filter((e) => e.type === "piece").length,
      embers: frame.state.entities.filter((e) => e.type === "piece" && e.c.side === 1).length,
    }));
    expect(seen).toEqual([
      { glow: 1, pieces: 4, embers: 2 },
      { glow: 1, pieces: 5, embers: 3 },
      { glow: 0, pieces: 5, embers: 4 },
      { glow: 1, pieces: 5, embers: 4 },
      { glow: 1, pieces: 6, embers: 4 },
      { glow: 0, pieces: 6, embers: 3 },
    ]);
    expect(frames[2]!.state.vars.turn, "the read-out says whose move is being shown").toBe("frost");
  });

  // One row, cut in three by lead. After the player's only sensible tap (2,0) the Frost may take two embers at (5,0),
  // which lets the player take four crystals back at (9,0), or one ember at (11,0), which is safe.
  const trap = ["ox.#o.oox.#.ox"];

  test("a Frost that looks no further than its own move takes the most it can", () => {
    const after = dispatch(g, startLevel(g, level(g, trap, { depth: 1, keen: 0 })), select(2, 0)).state;
    expect(drawn(after)).toEqual(["ooo#oxxxx.#.ox"]);
  });

  test("a Frost that looks one move ahead sees the player's answer and declines the bait", () => {
    const after = dispatch(g, startLevel(g, level(g, trap, { depth: 2, keen: 0 })), select(2, 0)).state;
    expect(drawn(after)).toEqual(["ooo#o.oox.#xxx"]);
    // Three moves ahead it still declines.
    expect(drawn(dispatch(g, startLevel(g, level(g, trap, { depth: 3, keen: 0 })), select(2, 0)).state)).toEqual(["ooo#o.oox.#xxx"]);
  });

  test("a keen Frost values a pane that can never be turned back above a larger catch", () => {
    // After the tap at (2,0): the pane at (4,0) ends a row against lead and takes one ember; (9,0) is in the open and takes two.
    // (The last three panes leave the player a move, so that the Frost moves once.)
    const map = ["ox.#.ox#..oox#ox."];
    const plain = dispatch(g, startLevel(g, level(g, map, { depth: 1, keen: 0 })), select(2, 0)).state;
    expect(drawn(plain)).toEqual(["ooo#.ox#.xxxx#ox."]);
    const keen = dispatch(g, startLevel(g, level(g, map, { depth: 1, keen: 1 })), select(2, 0)).state;
    expect(drawn(keen)).toEqual(["ooo#xxx#..oox#ox."]);
    // What a pane is worth is worked out from the window itself: 10 where no line through it is open at both ends (a corner),
    // 3 along an edge, 1 in the open — beside lead as well, where one line is closed — and nothing for lead.
    const worth = startLevel(g, level(g, ["ox...", ".....", "..#..", "....."], { depth: 1, keen: 1 })).vars.worth as number[];
    const at = (x: number, y: number) => worth[(y + 1) * 7 + x + 1];
    expect([at(0, 0), at(2, 0), at(1, 1), at(2, 1), at(2, 2)]).toEqual([10, 3, 1, 1, 0]);
  });

  test("a side with nowhere to go waits: the Frost stuck, the player moves again and wins", () => {
    const stuck = dispatch(g, startLevel(g, level(g, ["ox.#ox."])), select(2, 0));
    expect(drawn(stuck.state)).toEqual(["ooo#ox."]);
    expect(stuck.toasts).toEqual(["The Frost has nowhere to creep — breathe again."]);
    expect(stuck.state.outcome).toBeNull();
    const end = dispatch(g, stuck.state, select(6, 0));
    expect(end.state.outcome).toEqual({ result: "win", message: "The window is yours: 6 embers to 0 crystals." });
    expect(end.sounds).toContain("thaw");
    expect(dispatch(g, end.state, select(0, 0)).changed).toBe(false);
  });

  test("the player stuck, the Frost moves again and again; with neither able to move the larger side has the window", () => {
    const result = dispatch(g, startLevel(g, level(g, ["ox.#.ox#.ox"])), select(2, 0));
    expect(drawn(result.state)).toEqual(["ooo#xxx#xxx"]);
    expect(result.toasts).toEqual(["No pane will take your breath — the Frost creeps again."]);
    expect(result.state.outcome).toEqual({ result: "lose", message: "6 crystals to 3 embers — the window ices over." });
  });

  test("the arrow keys move a mark over the panes and Space breathes there, as a tap would", () => {
    const start = startLevel(g, levels(g)[0]!);
    let state = start;
    // The first key only shows the mark; lead and the edge stop it.
    for (const dir of ["down", "up", "left", "down"]) state = dispatch(g, state, move(dir)).state;
    expect(state.vars).toMatchObject({ keyed: true, cur: 13 });
    const placed = dispatch(g, state, { type: "input.button", name: "place" }).state;
    expect(drawn(placed)).toEqual(drawn(dispatch(g, start, select(0, 1)).state));
  });

  test("a window nobody can begin on is refused", () => {
    expect(() => startLevel(g, level(g, ["o..x"]))).toThrow(/starts with a pane the player can breathe on/);
  });

  test("the deepest thinking of the bundled levels stays inside one input's allowance of work", () => {
    // Every level's whole winning game is replayed by tests/games.test.ts; this is the first answer of each, read for an error.
    for (const lv of levels(g)) {
      const start = startLevel(g, lv);
      const first = (start.vars.open as number[])[0]!;
      const pw = Number(start.vars.pw);
      const result = dispatch(g, start, select((first % pw) - 1, Math.floor(first / pw) - 1));
      expect(result.error, lv.title).toBeUndefined();
      expect(result.changed, lv.title).toBe(true);
    }
  });
});
