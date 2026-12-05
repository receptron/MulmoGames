// A bot for a board game against an opponent the script itself plays. The opponent answers inside the
// same input and never draws a number, so the whole game is a tree of the bot's own taps: it is searched
// through `dispatch` alone, keeping the few lines in which the bot is furthest ahead.
import { dispatch, hudValues, inputsFor, stateKey, type Game, type GameEvent, type GameState } from "../src/index.ts";

type Line = { state: GameState; inputs: GameEvent[]; lead: number };

/**
 * Wins a two-sided game by tapping cells. `mine` and `theirs` are the labels of the two read-outs that count
 * each side's pieces. Tries a narrow search first and widens it only when every line it kept was lost.
 */
export function outplay(game: Game, start: GameState, names: { mine: string; theirs: string }, beams: number[] = [3, 8, 24, 80]): GameEvent[] {
  const read = (state: GameState, label: string) => Number(hudValues(game, state).find((item) => item.label === label)?.value ?? 0);
  const lead = (state: GameState) => read(state, names.mine) - read(state, names.theirs);
  for (const beam of beams) {
    let frontier: Line[] = [{ state: start, inputs: [], lead: lead(start) }];
    while (frontier.length > 0) {
      const next: Line[] = [];
      const seen = new Set<string>();
      for (const line of frontier) {
        for (const input of inputsFor(game, line.state)) {
          if (input.type !== "input.select") continue;
          const result = dispatch(game, line.state, input);
          if (!result.changed) continue;
          const inputs = [...line.inputs, input];
          if (result.state.outcome?.result === "win") return inputs;
          if (result.state.outcome) continue;
          const key = stateKey(game, result.state);
          if (seen.has(key)) continue;
          seen.add(key);
          next.push({ state: result.state, inputs, lead: lead(result.state) });
        }
      }
      // Stable: lines equally far ahead keep the order they were found in, so the bot plays the same game every time.
      frontier = next
        .map((line, i) => ({ line, i }))
        .sort((a, b) => b.line.lead - a.line.lead || a.i - b.i)
        .slice(0, beam)
        .map((entry) => entry.line);
    }
  }
  return [];
}
