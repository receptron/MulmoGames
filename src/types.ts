// The data model. Everything here is plain JSON, so state can be cloned, hashed and replayed.

export type Cell = { x: number; y: number };

/** An entity: an id, the archetype it was made from, and its components (data only). */
export type Entity = { id: number; type: string; c: Record<string, unknown> };

export type Outcome = { result: "win" | "lose"; message: string };

export type GameState = {
  vars: Record<string, unknown>;
  entities: Entity[];
  nextId: number;
  width: number;
  height: number;
  /** Seeded generator state; the only source of randomness. */
  rng: number;
  outcome: Outcome | null;
};

/** An event: an input from the player, or something a rule or a kit raised. */
export type GameEvent = { type: string; [key: string]: unknown };

/** A problem in a document, written for an LLM to act on. */
export type Problem = { path: string; message: string };

export class GameScriptError extends Error {
  problems: Problem[];
  constructor(message: string, problems: Problem[] = []) {
    super(problems.length > 0 ? `${message}\n${problems.map((p) => `  ${p.path || "(document)"}: ${p.message}`).join("\n")}` : message);
    this.name = "GameScriptError";
    this.problems = problems;
  }
}

export function isEntity(value: unknown): value is Entity {
  return typeof value === "object" && value !== null && "id" in value && "type" in value && "c" in value;
}

export function isCell(value: unknown): value is Cell {
  return typeof value === "object" && value !== null && typeof (value as Cell).x === "number" && typeof (value as Cell).y === "number";
}

export function posOf(entity: Entity): Cell | undefined {
  const pos = entity.c.pos;
  return isCell(pos) ? pos : undefined;
}

function cloneValue(value: unknown): unknown {
  if (typeof value !== "object" || value === null) return value;
  if (isCell(value) && Object.keys(value).length === 2) return { x: value.x, y: value.y };
  return JSON.parse(JSON.stringify(value));
}

export function cloneState(state: GameState): GameState {
  return {
    ...state,
    vars: { ...state.vars },
    entities: state.entities.map((e) => {
      const c: Record<string, unknown> = {};
      for (const key in e.c) c[key] = cloneValue(e.c[key]);
      return { id: e.id, type: e.type, c };
    }),
    outcome: state.outcome ? { ...state.outcome } : null,
  };
}

/** mulberry32: integer-only, so it gives the same numbers on every machine. Returns [0, n). */
export function randomInt(state: GameState, n: number): number {
  state.rng = (state.rng + 0x6d2b79f5) | 0;
  let t = Math.imul(state.rng ^ (state.rng >>> 15), 1 | state.rng);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  const unit = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  return Math.floor(unit * n);
}
