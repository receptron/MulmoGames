// A scripted pilot for a shooter whose view scrolls by itself: things come down at a craft, throw shots at it and
// leave pick-ups, and the craft shoots straight up. Like the bots in tests/bots.ts it knows how the genre is played,
// not how the engine works: where things are it reads from the state, and whether a way to go is safe it finds out
// by playing a few ticks ahead through `dispatch` — the simulation is exact, so the shots' paths are known.
import { dispatch, posOf, type Cell, type Game, type GameEvent, type GameState } from "../src/index.ts";

type Dir = "up" | "down" | "left" | "right" | null;

export type ShooterNames = {
  /** The archetypes of the player's craft, of what it shoots at, of what is thrown at it, and of what it may gather. */
  craft: string;
  foe: string;
  shot: string;
  gift: string;
  /** The variable that counts what the craft has left to lose, and the button that fires. */
  lives: string;
  fire: string;
};

/**
 * Flies up a scrolling course: it keeps under the lowest thing it can shoot (or goes to a pick-up), low in the picture,
 * and holds fire all the way. While anything that could hurt is near, each way to go is played `ahead` ticks into the
 * future and the first that keeps every life is taken; it then flies that way for `keep` ticks before it thinks again.
 */
export function flyAndShoot(game: Game, start: GameState, names: ShooterNames, maxTicks = 4000, ahead = 10, keep = 3): GameEvent[] {
  const view = game.camera?.view ?? { width: start.width, height: start.height };
  const tick = (dir: Dir): GameEvent => ({ type: "tick", dir, buttons: { [names.fire]: true } });
  const lives = (state: GameState) => Number(state.vars[names.lives]);
  const placed = (state: GameState, type: string): Cell[] => state.entities.filter((e) => e.type === type).map((e) => posOf(e)!);
  /** The middle of what is seen: the entity the camera follows, held inside the map as the camera is. */
  const middle = (state: GameState): number => {
    const followed = state.entities.find((e) => e.type === game.camera?.follow);
    const y = followed ? posOf(followed)!.y : (state.height - 1) / 2;
    return Math.min(Math.max(y, (view.height - 1) / 2), state.height - 1 - (view.height - 1) / 2);
  };

  /** The way the craft would like to go, were nothing in its way. */
  const wish = (state: GameState, n: number): Dir => {
    const craft = placed(state, names.craft)[0];
    if (!craft) return null;
    const mid = middle(state);
    const seen = (at: Cell) => Math.abs(at.y - mid) <= view.height / 2;
    const gifts = placed(state, names.gift).filter(seen);
    const foes = placed(state, names.foe).filter((at) => seen(at) && at.y < craft.y - 0.5);
    const far = (at: Cell) => Math.hypot(at.x - craft.x, at.y - craft.y);
    // A pick-up first; else under the thing nearest overhead, in the lower part of the picture.
    const gift = gifts.sort((a, b) => far(a) - far(b))[0];
    const foe = foes.sort((a, b) => b.y - a.y || Math.abs(a.x - craft.x) - Math.abs(b.x - craft.x))[0];
    const to = gift ?? { x: foe?.x ?? (state.width - 1) / 2, y: mid + view.height * 0.3 };
    const [dx, dy] = [to.x - craft.x, to.y - craft.y];
    const across: Dir = Math.abs(dx) < 0.12 ? null : dx < 0 ? "left" : "right";
    const along: Dir = Math.abs(dy) < 0.3 ? null : dy < 0 ? "up" : "down";
    // Both at once is not possible with one direction held: they take turns.
    if (across && along) return n % 2 === 0 ? across : along;
    return across ?? along;
  };

  /** Whether anything that hurts could reach the craft within the ticks looked ahead. */
  const threatened = (state: GameState): boolean => {
    const craft = placed(state, names.craft)[0];
    if (!craft) return false;
    return [...placed(state, names.shot), ...placed(state, names.foe)].some((at) => Math.hypot(at.x - craft.x, at.y - craft.y) < 4.5);
  };

  /** Plays one direction held for some ticks: the states on the way, and how many ticks went by with every life kept. */
  const fly = (from: GameState, dir: Dir, ticks: number): { states: GameState[]; safe: number } => {
    const states: GameState[] = [];
    let state = from;
    const had = lives(from);
    for (let i = 0; i < ticks && !state.outcome; i++) {
      state = dispatch(game, state, tick(dir)).state;
      if (lives(state) < had) return { states, safe: i };
      states.push(state);
    }
    return { states, safe: state.outcome?.result === "lose" ? states.length - 1 : ticks };
  };

  const played: GameEvent[] = [];
  let state = start;
  for (let n = 0; played.length < maxTicks && !state.outcome; n++) {
    const first = wish(state, n);
    let chosen: { dir: Dir; states: GameState[] };
    if (!threatened(state)) chosen = { dir: first, states: fly(state, first, keep).states };
    else {
      const ways: Dir[] = [first, ...([null, "left", "right", "down", "up"] as Dir[]).filter((dir) => dir !== first)];
      let best: { dir: Dir; states: GameState[]; safe: number } | undefined;
      for (const dir of ways) {
        const tried = { dir, ...fly(state, dir, ahead) };
        if (!best || tried.safe > best.safe) best = tried;
        if (tried.safe >= ahead) break;
      }
      chosen = best!;
    }
    // A life lost whatever is done: the tick is played all the same.
    const steps = chosen.states.slice(0, keep);
    if (steps.length === 0) steps.push(dispatch(game, state, tick(chosen.dir)).state);
    for (const step of steps) {
      played.push(tick(chosen.dir));
      state = step;
      if (state.outcome) break;
    }
  }
  return played;
}
