// The data model. Everything here is plain JSON, so state can be cloned, hashed and replayed.

export type Cell = { x: number; y: number };

/** An entity: an id, the archetype it was made from, and its components (data only). */
export type Entity = { id: number; type: string; c: Record<string, unknown> };

/** `end`: the play is over and is neither won nor lost — a score to beat next time. */
export type Outcome = { result: "win" | "lose" | "end"; message: string };
/** Words shown for a moment at a place of the map, rising and fading: "+12" where the points were made. Not state. */
export type Pop = { x: number; y: number; text: string; color: string };

/** Something the game says to the player. With `choices`, the player answers; each choice raises an event. */
export type Message = {
  who?: string;
  text: string;
  /** A face beside the words: a frame of one of the game's sheets. */
  portrait?: { sheet: string; frame: number };
  /** The words as YomiScript, for a voice to speak, and whose voice: one of the game's `voices` or a preset. */
  yomi?: string;
  voice?: string;
  /** Raised when a message without choices has been read. */
  event?: string;
  /** `with`: plain values the choice's event carries. */
  choices?: { label: string; event: string; with?: Record<string, unknown> }[];
};

/** A map the player is not on: its entities and size, kept until someone travels there. */
export type StashedMap = { entities: Entity[]; width: number; height: number };

export type GameState = {
  vars: Record<string, unknown>;
  /** The entities of the map being played. */
  entities: Entity[];
  nextId: number;
  width: number;
  height: number;
  /** The name of the map being played; "main" for a level with a single map. */
  map: string;
  /** The other maps of the level. A stashed map is never modified in place, so states may share it. */
  stash: Record<string, StashedMap>;
  /** Messages waiting to be read, first one showing. While there are any, play waits for the player to answer. */
  messages: Message[];
  /** Seeded generator state; the only source of randomness. */
  rng: number;
  outcome: Outcome | null;
  /** Events waiting for their tick (`after`). Absent while there are none. */
  timers?: Timer[];
};

/** An event to raise `left` ticks from now; with `every`, again that many ticks later, and so on. */
export type Timer = { event: string; left: number; every?: number; with?: Record<string, unknown> };

/** An event: an input from the player, or something a rule or a kit raised. */
export type GameEvent = { type: string; [key: string]: unknown };

/** A problem in a document, written for an LLM to act on. */
export type Problem = { path: string; message: string };

export class MulmoGameScriptError extends Error {
  problems: Problem[];
  constructor(message: string, problems: Problem[] = []) {
    super(problems.length > 0 ? `${message}\n${problems.map((p) => `  ${p.path || "(document)"}: ${p.message}`).join("\n")}` : message);
    this.name = "MulmoGameScriptError";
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

/**
 * An entity may cover more than one cell: the component `cells: { w, h }` makes it that many
 * cells across and down, with `pos` its top-left one. Undefined for an ordinary entity.
 */
export function extent(entity: Entity): { w: number; h: number } | undefined {
  const cells = entity.c.cells as { w?: unknown; h?: unknown } | undefined;
  if (typeof cells !== "object" || cells === null) return undefined;
  const w = typeof cells.w === "number" && cells.w >= 1 ? Math.floor(cells.w) : 1;
  const h = typeof cells.h === "number" && cells.h >= 1 ? Math.floor(cells.h) : 1;
  return w === 1 && h === 1 ? undefined : { w: Math.min(w, 16), h: Math.min(h, 16) };
}

/** Every cell an entity stands on; none for one that is not on the map. */
export function cellsOf(entity: Entity): Cell[] {
  const pos = posOf(entity);
  if (!pos) return [];
  const size = extent(entity);
  if (!size) return [pos];
  const out: Cell[] = [];
  for (let dy = 0; dy < size.h; dy++) for (let dx = 0; dx < size.w; dx++) out.push({ x: pos.x + dx, y: pos.y + dy });
  return out;
}

/** Whether an entity stands on a cell, with all of its extent. */
export function covers(entity: Entity, cell: Cell): boolean {
  const pos = posOf(entity);
  if (!pos) return false;
  const size = extent(entity);
  if (!size) return pos.x === cell.x && pos.y === cell.y;
  return cell.x >= pos.x && cell.y >= pos.y && cell.x < pos.x + size.w && cell.y < pos.y + size.h;
}

function cloneValue(value: unknown): unknown {
  if (typeof value !== "object" || value === null) return value;
  if (isCell(value) && Object.keys(value).length === 2) return { x: value.x, y: value.y };
  return JSON.parse(JSON.stringify(value));
}

export function cloneEntities(entities: Entity[]): Entity[] {
  return entities.map((e) => {
    const c: Record<string, unknown> = {};
    for (const key in e.c) c[key] = cloneValue(e.c[key]);
    return { id: e.id, type: e.type, c };
  });
}

export function cloneState(state: GameState): GameState {
  return {
    ...state,
    vars: { ...state.vars },
    entities: cloneEntities(state.entities),
    stash: { ...state.stash },
    // Messages are never changed once queued, so states share them.
    messages: [...state.messages],
    ...(state.timers ? { timers: state.timers.map((t) => ({ ...t })) } : {}),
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
