// One play of one level: the current state, the history that undo walks back, and the input log
// a replay (or a leaderboard check) can run again.
import { dispatch, startLevel } from "./engine.ts";
import type { Game, Level } from "./schema.ts";
import type { Frame } from "./registry.ts";
import type { GameEvent, GameState } from "./types.ts";

export class Session {
  readonly game: Game;
  readonly level: Level;
  state: GameState;
  /** Inputs that changed the state, in order, since the last restart. */
  log: GameEvent[] = [];
  private readonly initial: GameState;
  private history: GameState[] = [];

  constructor(game: Game, level: Level) {
    this.game = game;
    this.level = level;
    this.initial = startLevel(game, level);
    this.state = this.initial;
  }

  send(input: GameEvent): { changed: boolean; sounds: string[]; warped: number[]; frames: Frame[]; error?: string } {
    const result = dispatch(this.game, this.state, input, { frames: true });
    if (result.request === "undo") {
      const previous = this.history.pop();
      if (previous) {
        this.state = previous;
        this.log.pop();
      }
      return { changed: previous !== undefined, sounds: result.sounds, warped: [], frames: [] };
    }
    if (result.request === "restart") {
      const changed = this.state !== this.initial;
      this.state = this.initial;
      this.history = [];
      this.log = [];
      return { changed, sounds: result.sounds, warped: [], frames: [] };
    }
    if (result.changed) {
      // A real-time game without undo would otherwise keep a state per tick for nothing.
      if (this.game.controls.undo) this.history.push(this.state);
      this.log.push(input);
      this.state = result.state;
    }
    return { changed: result.changed, sounds: result.sounds, warped: result.warped, frames: result.frames, ...(result.error ? { error: result.error } : {}) };
  }
}

/** Runs an input log from the start of a level; what a leaderboard uses to confirm a result. */
export function replay(game: Game, level: Level, inputs: GameEvent[]): GameState {
  let state = startLevel(game, level);
  for (const input of inputs) state = dispatch(game, state, input).state;
  return state;
}
