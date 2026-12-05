// A solver and a vetter for a picture-logic puzzle: a grid whose rows and columns carry the lengths of their runs
// of filled cells. It works from the clues as the player sees them — the numbers drawn beside the grid, read from
// the state's clue entities — and never from the picture the level hides. It fills the grid through `dispatch`.
//
// `vetLevel` is the one call a level-submission service makes for a stranger's level: it loads the document
// against the game, starts it (which runs the game's own `levelChecks`), proves from the clues alone that the
// puzzle has exactly one answer, and plays that answer to a win.
import { dispatch, loadLevel, MulmoGameScriptError, posOf, startLevel, type Game, type GameEvent, type GameState, type Level } from "../src/index.ts";

/** What the script calls its pieces: the archetype of a square and of a clue number, and the components they carry. */
export type Names = {
  /** A square of the grid; `mark` on it is 1 once filled. */
  cell: string;
  mark: string;
  /** A clue number: `axis` is `row` or `col`, `line` which one, `order` its place among the line's numbers, `value` the number. */
  clue: string;
  axis: string;
  line: string;
  order: string;
  value: string;
  row: string;
};

export const thimbleSampler: Names = { cell: "cell", mark: "mark", clue: "count", axis: "axis", line: "line", order: "order", value: "n", row: "row" };

export type Clues = { rows: number[][]; cols: number[][] };

/** The clues as they are drawn: every clue entity, gathered by line and put in order. A lone 0 is a line with no run. */
export function readClues(state: GameState, names: Names): Clues {
  const lines = { rows: [] as number[][], cols: [] as number[][] };
  const clues = state.entities.filter((e) => e.type === names.clue).sort((a, b) => Number(a.c[names.order]) - Number(b.c[names.order]));
  for (const clue of clues) {
    const side = clue.c[names.axis] === names.row ? lines.rows : lines.cols;
    (side[Number(clue.c[names.line])] ??= []).push(Number(clue.c[names.value]));
  }
  const tidy = (side: number[][]) => Array.from(side, (line) => (line ?? []).filter((n) => n > 0));
  return { rows: tidy(lines.rows), cols: tidy(lines.cols) };
}

const UNKNOWN = -1;

/**
 * One line, by logic alone: given what is known of its cells (-1 unknown, 0 empty, 1 filled) and its runs, every
 * way of placing the runs that agrees is gone through, and a cell that is the same in all of them becomes known.
 * Returns null when no placement agrees.
 */
function settleLine(cells: number[], runs: number[]): number[] | null {
  const n = cells.length;
  const canFill = new Array<boolean>(n).fill(false);
  const canEmpty = new Array<boolean>(n).fill(false);
  // The least room the runs from `k` on need.
  const need = runs.map((_, k) => runs.slice(k).reduce((sum, run) => sum + run, 0) + runs.length - k - 1);
  const placed = new Array<number>(runs.length).fill(0);
  let any = false;
  const place = (k: number, from: number): void => {
    if (k === runs.length) {
      for (let i = from; i < n; i++) if (cells[i] === 1) return;
      any = true;
      let at = 0;
      runs.forEach((run, j) => {
        for (; at < placed[j]!; at++) canEmpty[at] = true;
        for (; at < placed[j]! + run; at++) canFill[at] = true;
      });
      for (; at < n; at++) canEmpty[at] = true;
      return;
    }
    const run = runs[k]!;
    for (let start = from; start + need[k]! <= n; start++) {
      // A filled cell may not be left behind uncovered.
      if (start > from && cells[start - 1] === 1) return;
      let fits = start + run === n || cells[start + run] !== 1;
      for (let i = start; fits && i < start + run; i++) if (cells[i] === 0) fits = false;
      if (!fits) continue;
      placed[k] = start;
      place(k + 1, start + run + 1);
    }
  };
  place(0, 0);
  if (!any) return null;
  return cells.map((cell, i) => (cell !== UNKNOWN ? cell : canFill[i] && !canEmpty[i] ? 1 : canEmpty[i] && !canFill[i] ? 0 : UNKNOWN));
}

/** Line logic until nothing more follows. False when the clues contradict what is known. */
function settle(grid: number[][], clues: Clues): boolean {
  const [height, width] = [clues.rows.length, clues.cols.length];
  const dirty = new Set<string>([...clues.rows.map((_, y) => `r${y}`), ...clues.cols.map((_, x) => `c${x}`)]);
  while (dirty.size > 0) {
    const line = dirty.values().next().value!;
    dirty.delete(line);
    const at = Number(line.slice(1));
    const across = line.startsWith("r");
    const before = across ? grid[at]! : Array.from({ length: height }, (_, y) => grid[y]![at]!);
    const after = settleLine(before, across ? clues.rows[at]! : clues.cols[at]!);
    if (!after) return false;
    for (let i = 0; i < (across ? width : height); i++) {
      if (after[i] === before[i]) continue;
      if (across) grid[at]![i] = after[i]!;
      else grid[i]![at] = after[i]!;
      dirty.add(across ? `c${i}` : `r${i}`);
    }
  }
  return true;
}

export type Solved = {
  /** The answers found, as rows of 0 and 1: at most `limit` of them. */
  answers: number[][][];
  /** Whether line logic alone reached the first answer, with no guess: what a player can do without trial and error. */
  logicOnly: boolean;
  /** False when the search was cut short (`MAX_GUESSES`): the answers found are real, but there may be more. */
  decided: boolean;
};

/** How many guesses a search may make before it gives up: a vetting service must answer in bounded time for any level. */
export const MAX_GUESSES = 20000;

/**
 * Every grid that meets the clues, up to `limit` (2 is enough to know whether the answer is the only one): line
 * logic, and where that stops, a guess at one cell with both of its values followed to the end.
 */
export function solveClues(clues: Clues, limit = 2): Solved {
  const answers: number[][][] = [];
  let guesses = 0;
  const search = (grid: number[][]): void => {
    if (answers.length >= limit || guesses > MAX_GUESSES || !settle(grid, clues)) return;
    const y = grid.findIndex((row) => row.includes(UNKNOWN));
    if (y < 0) return void answers.push(grid);
    guesses++;
    const x = grid[y]!.indexOf(UNKNOWN);
    for (const value of [1, 0]) {
      const next = grid.map((row) => [...row]);
      next[y]![x] = value;
      search(next);
    }
  };
  search(clues.rows.map(() => clues.cols.map(() => UNKNOWN)));
  return { answers, logicOnly: answers.length > 0 && guesses === 0, decided: guesses <= MAX_GUESSES };
}

/**
 * The inputs that fill an answer in: a drag along each run of a row, a tap for a run of one. Squares are found by
 * where they are drawn; nothing is read from them but their place.
 */
export function fillIn(state: GameState, names: Names, answer: number[][]): GameEvent[] {
  const places = state.entities.filter((e) => e.type === names.cell).map((e) => posOf(e)!);
  const [left, top] = [Math.min(...places.map((p) => p.x)), Math.min(...places.map((p) => p.y))];
  const inputs: GameEvent[] = [];
  answer.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      if (row[x] !== 1) continue;
      let end = x;
      while (row[end + 1] === 1) end++;
      const cells = Array.from({ length: end - x + 1 }, (_, i) => ({ x: left + x + i, y: top + y }));
      inputs.push(cells.length === 1 ? { type: "input.select", cell: cells[0]! } : { type: "input.path", cells });
      x = end;
    }
  });
  return inputs;
}

/** Wins a level from its clues: reads them, solves them, fills the answer in. Empty when the clues have no answer. */
export function stitchByNumbers(_game: Game, start: GameState, names: Names): GameEvent[] {
  const { answers } = solveClues(readClues(start, names), 1);
  return answers[0] ? fillIn(start, names, answers[0]) : [];
}

export type Vetting = {
  /** True when the level may be shipped: it loads, passes the game's checks, has exactly one answer, and that answer wins. */
  ok: boolean;
  /** What is wrong, in words for whoever wrote the level; empty when `ok`. */
  problems: string[];
  /** How many answers the clues have, counted up to 2. */
  answers: number;
  /** Whether a player can reach the answer by line logic alone, never guessing. */
  logicOnly: boolean;
  /** The inputs that win it, to keep with the level. */
  inputs: GameEvent[];
};

/**
 * Vets one level document for a picture-logic game — the whole of what a submission service has to run:
 *
 *   const verdict = vetLevel(game, JSON.parse(text), thimbleSampler);
 *
 * It never throws for a bad level: it says what is wrong.
 */
export function vetLevel(game: Game, doc: unknown, names: Names = thimbleSampler): Vetting {
  const refused = (problems: string[], answers = 0): Vetting => ({ ok: false, problems, answers, logicOnly: false, inputs: [] });
  let level: Level;
  let start: GameState;
  try {
    level = loadLevel(game, doc);
    start = startLevel(game, level);
  } catch (error) {
    if (!(error instanceof MulmoGameScriptError)) throw error;
    return refused(error.problems.length > 0 ? error.problems.map((p) => (p.path ? `${p.path}: ${p.message}` : p.message)) : [error.message]);
  }
  if (start.outcome) return refused(["The level is over before anything is filled in."]);
  const clues = readClues(start, names);
  const { answers, logicOnly, decided } = solveClues(clues, 2);
  if (!decided)
    return refused([`Whether the clues have one answer could not be settled within ${MAX_GUESSES} guesses: the picture is too loose.`], answers.length);
  if (answers.length === 0) return refused(["The clues drawn have no answer at all: the game's script and its picture disagree."]);
  if (answers.length > 1) {
    const differ: string[] = [];
    answers[0]!.forEach((row, y) => row.forEach((value, x) => value !== answers[1]![y]![x] && differ.push(`column ${x + 1} of row ${y + 1}`)));
    return refused(
      [
        `The clues have more than one answer, so the picture cannot be worked out. Two answers differ in ${differ.length} squares: ${differ.slice(0, 12).join("; ")}${differ.length > 12 ? "; …" : ""}. Change the picture there so that those rows and columns can be told apart.`,
      ],
      2,
    );
  }
  const inputs = fillIn(start, names, answers[0]!);
  let state = start;
  for (const input of inputs) {
    const result = dispatch(game, state, input);
    if (result.error) return refused([`Playing the answer failed: ${result.error}`], 1);
    state = result.state;
  }
  if (state.outcome?.result !== "win") return refused(["Filling in the one answer does not win the level."], 1);
  return { ok: true, problems: [], answers: 1, logicOnly, inputs };
}
