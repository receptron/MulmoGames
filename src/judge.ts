// Says whether a game somebody wrote — usually a model — works: it loads, its levels load, and it can be
// played without a rule failing. This is the measure the language is tuned against (how often a first
// attempt passes, and how many rounds of its own problems a model needs), and it is what a model is
// shown in order to mend its script: every problem carries where it is and what is allowed there.
import { dispatch, loadGame, loadLevel, startLevel } from "./engine.ts";
import type { Game } from "./schema.ts";
import { inputsFor, solve } from "./solve.ts";
import { MulmoGameScriptError, type GameEvent, type GameState } from "./types.ts";

export type Verdict = {
  /** The game document is valid and every name in it is known. */
  loads: boolean;
  /** How many of its levels loaded and started. */
  levels: number;
  /** Inputs made while trying it out. */
  played: number;
  /** A level was won, by the solver or while trying inputs. Not needed to pass: not every game can be searched. */
  won: boolean;
  /** It loads, every level starts, inputs change something and no rule failed. */
  passed: boolean;
  /** What is wrong, in the words the author is to be given. Empty when it passed. */
  problems: string[];
};

const told = (error: unknown, where: string): string[] => {
  if (error instanceof MulmoGameScriptError)
    return error.problems.length > 0 ? error.problems.map((p) => `${where}${p.path || "(document)"}: ${p.message}`) : [`${where}${error.message}`];
  return [`${where}${error instanceof Error ? error.message : String(error)}`];
};

/** How many states the search for a win may look at: enough for a small puzzle, and over in a moment for anything else. */
const SEARCH = 3000;

/** Inputs chosen by a generator of its own, so that the same game is always tried the same way. */
function tryOut(game: Game, start: GameState, steps: number, seed: number): { played: number; changed: boolean; won: boolean; error?: string } {
  let state = start;
  let next = seed >>> 0 || 1;
  const random = (n: number) => {
    next = (Math.imul(next, 1664525) + 1013904223) >>> 0;
    return next % n;
  };
  let changed = false;
  let played = 0;
  for (; played < steps && !state.outcome; played++) {
    // Listing the inputs works out the conditions of buttons and panels, and those can fail like any rule.
    let inputs: GameEvent[];
    try {
      inputs = inputsFor(game, state);
    } catch (error) {
      return { played, changed, won: false, error: `the controls could not be worked out: ${told(error, "").join("; ")}` };
    }
    if (inputs.length === 0)
      return {
        played,
        changed,
        won: false,
        ...(played === 0 ? { error: "no input can be made: the game declares no controls the player could use here" } : {}),
      };
    const input = inputs[random(inputs.length)]!;
    const result = dispatch(game, state, input);
    if (result.error) return { played, changed, won: false, error: `after ${JSON.stringify(input)}: ${result.error}` };
    changed ||= result.changed;
    state = result.state;
  }
  return { played, changed, won: state.outcome?.result === "win" };
}

/**
 * Tries a game and its levels. `steps` inputs are made on each level; `maxStates` bounds the search for a
 * win on the first level (0 to skip it).
 */
export function judge(gameDoc: unknown, levelDocs: unknown[], options: { steps?: number; maxStates?: number } = {}): Verdict {
  const verdict: Verdict = { loads: false, levels: 0, played: 0, won: false, passed: false, problems: [] };
  let game: Game;
  try {
    game = loadGame(gameDoc);
  } catch (error) {
    return { ...verdict, problems: told(error, "game: ") };
  }
  verdict.loads = true;
  if (levelDocs.length === 0) return { ...verdict, problems: ["levels: a game needs at least one level"] };
  let changed = false;
  levelDocs.forEach((doc, index) => {
    const where = `levels[${index}]: `;
    let start: GameState;
    try {
      start = startLevel(game, loadLevel(game, doc));
    } catch (error) {
      verdict.problems.push(...told(error, where));
      return;
    }
    verdict.levels++;
    const tried = tryOut(game, start, options.steps ?? 300, index + 1);
    verdict.played += tried.played;
    changed ||= tried.changed;
    verdict.won ||= tried.won;
    if (tried.error) verdict.problems.push(`${where}${tried.error}`);
    // A game with a clock has too many states to search in a moment; trying it out is what there is.
    if (index === 0 && !verdict.won && !game.clock && (options.maxStates ?? SEARCH) > 0) {
      try {
        verdict.won = solve(game, start, { maxStates: options.maxStates ?? SEARCH }).solved;
      } catch (error) {
        verdict.problems.push(...told(error, where));
      }
    }
  });
  if (verdict.levels > 0 && !changed && verdict.problems.length === 0)
    verdict.problems.push("play: no input changed anything in any level — the rules never answer the controls");
  verdict.passed = verdict.problems.length === 0;
  return verdict;
}
