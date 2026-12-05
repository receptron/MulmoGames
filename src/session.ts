// One play of one level: the current state, the history that undo walks back, and the input log
// a replay (or a leaderboard check) can run again.
import { dispatch, startLevel } from "./engine.ts";
import type { Game, Level } from "./schema.ts";
import type { Frame, Tuned } from "./registry.ts";
import type { GameEvent, GameState, Pop } from "./types.ts";

export class Session {
  readonly game: Game;
  readonly level: Level;
  state: GameState;
  /** Inputs that changed the state, in order, since the last restart. */
  log: GameEvent[] = [];
  private readonly initial: GameState;
  private history: GameState[] = [];

  /** The seed this play began from, when the shell chose one (a game with `random: 'fresh'`); a replay needs it. */
  readonly seed: number | undefined;

  constructor(game: Game, level: Level, seed?: number) {
    this.game = game;
    this.level = level;
    this.seed = seed;
    this.initial = startLevel(game, level, seed === undefined ? {} : { seed });
    this.state = this.initial;
  }

  send(input: GameEvent): {
    changed: boolean;
    sounds: string[];
    tuned?: Tuned[];
    toasts: string[];
    pops: Pop[];
    shake: number;
    warped: number[];
    frames: Frame[];
    error?: string;
  } {
    const result = dispatch(this.game, this.state, input, { frames: true });
    const tuned = result.tuned ? { tuned: result.tuned } : {};
    if (result.request === "undo") {
      const previous = this.history.pop();
      if (previous) {
        this.state = previous;
        this.log.pop();
      }
      return { changed: previous !== undefined, sounds: result.sounds, ...tuned, toasts: [], pops: [], shake: 0, warped: [], frames: [] };
    }
    if (result.request === "restart") {
      const changed = this.state !== this.initial;
      this.state = this.initial;
      this.history = [];
      this.log = [];
      return { changed, sounds: result.sounds, ...tuned, toasts: [], pops: [], shake: 0, warped: [], frames: [] };
    }
    if (result.changed) {
      // A real-time game without undo would otherwise keep a state per tick for nothing.
      if (this.game.controls.undo) this.history.push(this.state);
      this.log.push(input);
      this.state = result.state;
    }
    return {
      changed: result.changed,
      sounds: result.sounds,
      ...tuned,
      toasts: result.toasts,
      pops: result.pops,
      shake: result.shake,
      warped: result.warped,
      frames: result.frames,
      ...(result.error ? { error: result.error } : {}),
    };
  }
}

/** Runs an input log from the start of a level; what a leaderboard uses to confirm a result. */
export function replay(game: Game, level: Level, inputs: GameEvent[], seed?: number): GameState {
  let state = startLevel(game, level, seed === undefined ? {} : { seed });
  for (const input of inputs) state = dispatch(game, state, input).state;
  return state;
}
