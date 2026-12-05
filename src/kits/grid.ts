// The grid kit: entities live on cells (component `pos`), move a cell at a time, block and push
// each other (`solid`, `pushable`), and fall (`falls`). y grows downward, as in a level map.
//
// An entity with `cells: { w, h }` covers that many cells across and down from `pos`, its top-left
// one. `at`, `on`, `emptyCells`, `grid.step` (blocking and pushing), `grid.fall` and `grid.shift`
// go by all of its cells; the actions made for single pieces (`grid.slide`, `grid.turn`,
// `grid.closeGaps`, `grid.clearLines`) go by `pos` alone.
import { z } from "zod";
import { createEntity, select } from "../core.ts";
import { beat, beginKit, defineAction, defineEvents, defineFunction, emit, evalExpr, expr, queryIndex, type Ctx } from "../registry.ts";
import { cellsOf, covers, MulmoGameScriptError, isCell, isEntity, posOf, type Cell, type Entity, type GameState } from "../types.ts";

beginKit("grid");
defineEvents(
  "grid.blocked",
  "grid.pushed",
  "grid.moved",
  "grid.fell",
  "grid.closed",
  "grid.shifted",
  "grid.turned",
  "grid.cleared",
  "grid.merged",
  "grid.slid",
);

export const DIRS: Record<string, Cell> = { up: { x: 0, y: -1 }, down: { x: 0, y: 1 }, left: { x: -1, y: 0 }, right: { x: 1, y: 0 } };
const dirName = z.enum(["up", "down", "left", "right"]);

function asDir(value: unknown): Cell {
  const dir = typeof value === "string" ? DIRS[value] : undefined;
  if (!dir) throw new MulmoGameScriptError(`expected a direction ('up', 'down', 'left' or 'right'), got ${JSON.stringify(value)}`);
  return dir;
}

function asCell(value: unknown): Cell {
  if (isEntity(value)) {
    const pos = posOf(value);
    if (pos) return pos;
  }
  if (isCell(value)) return value;
  throw new MulmoGameScriptError(`expected a cell or an entity on the grid, got ${JSON.stringify(value)}`);
}

const key = (cell: Cell) => cell.x * 1000 + cell.y;
const inBounds = (state: GameState, cell: Cell) => cell.x >= 0 && cell.y >= 0 && cell.x < state.width && cell.y < state.height;

export function entitiesAt(state: GameState, cell: Cell): Entity[] {
  return state.entities.filter((e) => covers(e, cell));
}

function cellIndex(entities: Entity[]): Map<number, Entity[]> {
  const index = new Map<number, Entity[]>();
  for (const e of entities) {
    for (const cell of cellsOf(e)) {
      const list = index.get(key(cell));
      if (list) list.push(e);
      else index.set(key(cell), [e]);
    }
  }
  return index;
}

/** The entities joined to `start` through side-by-side neighbours of the same type and the same value of `comp`. */
function floodFrom(start: Entity, comp: string, index: Map<number, Entity[]>): Entity[] {
  const group = [start];
  const seen = new Set([start.id]);
  for (let i = 0; i < group.length; i++) {
    const pos = posOf(group[i]!)!;
    for (const d of Object.values(DIRS)) {
      for (const other of index.get(key({ x: pos.x + d.x, y: pos.y + d.y })) ?? []) {
        if (seen.has(other.id) || other.type !== start.type || other.c[comp] !== start.c[comp]) continue;
        seen.add(other.id);
        group.push(other);
      }
    }
  }
  return group;
}

/**
 * The entities on a cell, as `entitiesAt` gives them, for an expression that may ask about many cells
 * (every neighbour of every cell): from the third question on, they are looked up, not searched for.
 */
function standingOn(ctx: Ctx, cell: Cell): Entity[] {
  const index = queryIndex(ctx);
  // A cell off the board, or a board too wide for the index's keys, is searched for as before.
  const whole = Number.isInteger(cell.x) && Number.isInteger(cell.y) && inBounds(ctx.state, cell) && ctx.state.height <= 1000;
  if (++index.asked.cell < 3 || ctx.evaluating === 0 || !whole || index.byCell === null) return entitiesAt(ctx.state, cell);
  if (index.byCell === undefined) {
    // Only entities on whole cells can be looked up by cell; one body between cells and the search stays as it was.
    const offGrid = (e: Entity) => cellsOf(e).some((c) => !Number.isInteger(c.x) || !Number.isInteger(c.y) || !inBounds(ctx.state, c));
    if (ctx.state.entities.some(offGrid)) {
      index.byCell = null;
      return entitiesAt(ctx.state, cell);
    }
    index.byCell = cellIndex(ctx.state.entities);
  }
  return [...(index.byCell.get(key(cell)) ?? [])];
}

defineFunction("at", (ctx, [cell, type]) => {
  const found = standingOn(ctx, asCell(cell));
  return typeof type === "string" ? found.filter((e) => e.type === type) : found;
});
defineFunction(
  "on",
  (ctx, [entity, type]) => isEntity(entity) && cellsOf(entity).some((cell) => standingOn(ctx, cell).some((e) => e.type === type && e.id !== entity.id)),
);
defineFunction("neighbor", (_ctx, [cell, dir]) => {
  const from = asCell(cell);
  const d = asDir(dir);
  return { x: from.x + d.x, y: from.y + d.y };
});
defineFunction("cell", (_ctx, [x, y]) => {
  if (typeof x !== "number" || typeof y !== "number") throw new MulmoGameScriptError(`cell(x, y) needs two numbers, got ${JSON.stringify([x, y])}`);
  return { x, y };
});
defineFunction("inBounds", (ctx, [cell]) => inBounds(ctx.state, asCell(cell)));
defineFunction("connected", (ctx, [start, comp]) => {
  if (typeof comp !== "string")
    throw new MulmoGameScriptError("connected(start, component) needs the component name in quotes, e.g. connected(event.cell, 'color')");
  const from = isEntity(start) ? start : entitiesAt(ctx.state, asCell(start)).find((e) => e.c[comp] !== undefined);
  return from ? floodFrom(from, comp, cellIndex(ctx.state.entities)) : [];
});
defineFunction("groups", (ctx, [what, comp, min]) => {
  if (typeof comp !== "string") throw new MulmoGameScriptError("groups(what, component, minSize) needs the component name in quotes");
  const candidates = select(ctx, what).filter((e) => posOf(e) !== undefined);
  const index = cellIndex(candidates);
  const seen = new Set<number>();
  const out: Entity[] = [];
  for (const e of candidates) {
    if (seen.has(e.id)) continue;
    const group = floodFrom(e, comp, index);
    group.forEach((g) => seen.add(g.id));
    if (group.length >= (typeof min === "number" ? min : 2)) out.push(...group);
  }
  return out;
});

/**
 * Moves one entity one cell, pushing up to `push` pushable solids ahead of it. An entity of
 * several cells (`cells`) pushes with its whole leading side, and is pushed as one piece.
 */
function step(ctx: Ctx, entity: Entity, dir: string, push: number): void {
  const d = asDir(dir);
  const from = posOf(entity);
  if (!from) throw new MulmoGameScriptError(`grid.step: the ${entity.type} is not on the grid (it has no 'pos')`);
  const moving = [entity];
  const taken = new Set([entity.id]);
  let free = true;
  let blocker: Entity | null = null;
  for (let i = 0; i < moving.length && free; i++) {
    for (const cell of cellsOf(moving[i]!)) {
      const next = { x: cell.x + d.x, y: cell.y + d.y };
      const ahead = inBounds(ctx.state, next) ? entitiesAt(ctx.state, next).filter((o) => o.c.solid === true && !taken.has(o.id)) : null;
      if (ahead === null) free = false;
      else if (ahead.length > 0) {
        blocker ??= ahead[0]!;
        if (ahead.some((o) => o.c.pushable !== true) || moving.length - 1 + ahead.length > push) free = false;
        else {
          for (const o of ahead) {
            taken.add(o.id);
            moving.push(o);
          }
        }
      }
      if (!free) break;
    }
  }
  // `blocker` is what stood in the way (null at the edge of the map): bumping into someone is how a game starts a talk.
  if (!free) return emit(ctx, { type: "grid.blocked", entity, dir, blocker });
  for (const pushed of moving.slice(1).reverse()) {
    const pos = posOf(pushed)!;
    pushed.c.pos = { x: pos.x + d.x, y: pos.y + d.y };
    emit(ctx, { type: "grid.pushed", entity: pushed, by: entity, dir });
  }
  const to = { x: from.x + d.x, y: from.y + d.y };
  entity.c.pos = to;
  emit(ctx, { type: "grid.moved", entity, dir, from, to });
  beat(ctx);
}

defineAction("grid.step", z.object({ entity: expr, dir: expr, push: z.number().int().min(0).optional() }).strict(), (ctx, params, scope) => {
  const dir = evalExpr(ctx, params.dir, scope);
  for (const entity of select(ctx, evalExpr(ctx, params.entity, scope))) step(ctx, entity, dir as string, params.push ?? 0);
});

defineAction("grid.fall", z.object({ dir: dirName.optional() }).strict(), (ctx, params) => {
  const d = DIRS[params.dir ?? "down"]!;
  const occupied = new Set(ctx.state.entities.filter((e) => e.c.solid === true).flatMap((e) => cellsOf(e).map(key)));
  // An entity of several cells falls while every cell under it is free.
  const fits = (e: Entity, at: Cell) => {
    const pos = posOf(e)!;
    return cellsOf(e).every((c) => {
      const cell = { x: c.x - pos.x + at.x, y: c.y - pos.y + at.y };
      return inBounds(ctx.state, cell) && !occupied.has(key(cell));
    });
  };
  const mark = (e: Entity, at: Cell, there: boolean) => {
    const pos = posOf(e)!;
    for (const c of cellsOf(e)) {
      const k = key({ x: c.x - pos.x + at.x, y: c.y - pos.y + at.y });
      if (there) occupied.add(k);
      else occupied.delete(k);
    }
  };
  const fallers = ctx.state.entities.filter((e) => e.c.falls === true && posOf(e));
  fallers.sort((a, b) => posOf(b)!.x * d.x + posOf(b)!.y * d.y - (posOf(a)!.x * d.x + posOf(a)!.y * d.y));
  let count = 0;
  for (const e of fallers) {
    let pos = posOf(e)!;
    const start = pos;
    if (e.c.solid === true) mark(e, pos, false);
    for (let next = { x: pos.x + d.x, y: pos.y + d.y }; fits(e, next); next = { x: pos.x + d.x, y: pos.y + d.y }) pos = next;
    if (e.c.solid === true) mark(e, pos, true);
    if (pos !== start) {
      e.c.pos = pos;
      count++;
    }
  }
  if (count === 0) return;
  emit(ctx, { type: "grid.fell", count });
  beat(ctx);
});

defineAction("grid.closeGaps", z.object({ toward: dirName, type: z.string().optional() }).strict(), (ctx, params) => {
  const axis = params.toward === "left" || params.toward === "right" ? "x" : "y";
  const span = axis === "x" ? ctx.state.width : ctx.state.height;
  const moving = ctx.state.entities.filter((e) => posOf(e) && (params.type ? e.type === params.type : e.c.falls === true));
  const used = [...new Set(moving.map((e) => posOf(e)![axis]))].sort((a, b) => a - b);
  const target = new Map(used.map((line, i) => [line, params.toward === "left" || params.toward === "up" ? i : span - used.length + i]));
  let count = 0;
  for (const e of moving) {
    const pos = posOf(e)!;
    const to = target.get(pos[axis])!;
    if (to !== pos[axis]) {
      e.c.pos = { ...pos, [axis]: to };
      count++;
    }
  }
  if (count === 0) return;
  emit(ctx, { type: "grid.closed", count });
  beat(ctx);
});

function onGrid(ctx: Ctx, value: unknown): Entity[] {
  return select(ctx, value).filter((e) => posOf(e) !== undefined);
}

/** Whether a group may stand on these cells: all inside the map, none on a solid that is not of the group. */
function roomFor(state: GameState, group: Entity[], cells: Cell[]): Entity | null | true {
  const own = new Set(group.map((e) => e.id));
  const solids = cellIndex(state.entities.filter((e) => e.c.solid === true && !own.has(e.id)));
  for (const cell of cells) {
    if (!inBounds(state, cell)) return null;
    const hit = solids.get(key(cell));
    if (hit) return hit[0]!;
  }
  return true;
}

// A group moves as one piece or not at all: a falling piece of several cells, a formation marching.
// With `far` it keeps going until something stops it — a piece dropped all the way.
defineAction("grid.shift", z.object({ entity: expr, dir: expr, far: z.literal(true).optional() }).strict(), (ctx, params, scope) => {
  const group = onGrid(ctx, evalExpr(ctx, params.entity, scope));
  const dir = evalExpr(ctx, params.dir, scope);
  if (group.length === 0 || dir === null) return;
  const d = asDir(dir);
  for (let moved = false; ; moved = true) {
    const cells = group.map((e) => ({ x: posOf(e)!.x + d.x, y: posOf(e)!.y + d.y }));
    const room = roomFor(
      ctx.state,
      group,
      group.flatMap((e) => cellsOf(e).map((c) => ({ x: c.x + d.x, y: c.y + d.y }))),
    );
    if (room !== true) {
      if (moved) beat(ctx);
      return emit(ctx, { type: "grid.blocked", entity: group[0]!, entities: group, dir, blocker: room });
    }
    group.forEach((e, i) => (e.c.pos = cells[i]!));
    emit(ctx, { type: "grid.shifted", entities: group, dir });
    if (!params.far) return beat(ctx);
  }
});

// A quarter turn of a group about the middle of the box around it. With `nudge`, a turn that does
// not fit where it is may land one cell to either side instead.
defineAction(
  "grid.turn",
  z.object({ entity: expr, turn: z.enum(["right", "left"]).optional(), nudge: z.literal(true).optional() }).strict(),
  (ctx, params, scope) => {
    const group = onGrid(ctx, evalExpr(ctx, params.entity, scope));
    if (group.length === 0) return;
    const xs = group.map((e) => posOf(e)!.x);
    const ys = group.map((e) => posOf(e)!.y);
    const [x0, y0] = [Math.min(...xs), Math.min(...ys)];
    const [w, h] = [Math.max(...xs) - x0 + 1, Math.max(...ys) - y0 + 1];
    // Rounding toward zero both ways keeps a piece from creeping as it is turned round and round.
    const [nx, ny] = [x0 + Math.trunc((w - h) / 2), y0 + Math.trunc((h - w) / 2)];
    const turned = group.map((e) => {
      const [dx, dy] = [posOf(e)!.x - x0, posOf(e)!.y - y0];
      return params.turn === "left" ? { x: nx + dy, y: ny + (w - 1 - dx) } : { x: nx + (h - 1 - dy), y: ny + dx };
    });
    for (const slide of params.nudge ? [0, -1, 1] : [0]) {
      const cells = turned.map((cell) => ({ x: cell.x + slide, y: cell.y }));
      if (roomFor(ctx.state, group, cells) !== true) continue;
      group.forEach((e, i) => (e.c.pos = cells[i]!));
      emit(ctx, { type: "grid.turned", entities: group });
      return beat(ctx);
    }
    emit(ctx, { type: "grid.blocked", entity: group[0]!, entities: group, dir: null, blocker: null });
  },
);

// Draws a shape onto the grid: one entity for every mark in rows of text such as ["##.", ".##"]
// ('.' and spaces are gaps), its top-left corner at `at`. Shapes usually live in the game's `data`.
defineAction(
  "grid.stamp",
  z.object({ type: z.string(), shape: expr, at: expr, with: z.record(z.string(), expr).optional() }).strict(),
  (ctx, params, scope) => {
    const shape = evalExpr(ctx, params.shape, scope);
    const at = asCell(evalExpr(ctx, params.at, scope));
    if (!Array.isArray(shape) || shape.some((row) => typeof row !== "string"))
      throw new MulmoGameScriptError(`'grid.stamp.shape' must be rows of text, e.g. ["##.", ".##"]; got ${JSON.stringify(shape)}`);
    const overrides: Record<string, unknown> = {};
    for (const [name, src] of Object.entries(params.with ?? {})) overrides[name] = evalExpr(ctx, src, scope);
    (shape as string[]).forEach((row, dy) =>
      [...row].forEach((mark, dx) => {
        if (mark !== "." && mark !== " ") createEntity(ctx.game, ctx.state, params.type, { x: at.x + dx, y: at.y + dy }, { ...overrides });
      }),
    );
    beat(ctx);
  },
);

/** The most cells a map may be across or down, as a level's own `board` and `generate` have it. */
const MAX_SPAN = 40;

// Adds empty columns and rows at the sides of the map — a margin for what the script draws beside the board (the
// clues of a puzzle, a row of keys). Everything on the map keeps its place in the picture: it moves along with it.
const span = expr.optional();
defineAction("grid.grow", z.object({ left: span, right: span, top: span, bottom: span }).strict(), (ctx, params, scope) => {
  const by = (side: "left" | "right" | "top" | "bottom"): number => {
    const src = params[side];
    const value = src === undefined ? 0 : evalExpr(ctx, src, scope);
    if (typeof value !== "number" || !Number.isInteger(value) || value < 0)
      throw new MulmoGameScriptError(`'grid.grow.${side}' must be a whole number of cells, 0 or more; got ${JSON.stringify(value)}`);
    return value;
  };
  const [left, right, top, bottom] = [by("left"), by("right"), by("top"), by("bottom")];
  const [width, height] = [ctx.state.width + left + right, ctx.state.height + top + bottom];
  if (width > MAX_SPAN || height > MAX_SPAN)
    throw new MulmoGameScriptError(`'grid.grow' would make the map ${width} × ${height}; the most is ${MAX_SPAN} × ${MAX_SPAN}`);
  if (width === ctx.state.width && height === ctx.state.height) return;
  ctx.state.width = width;
  ctx.state.height = height;
  if (left > 0 || top > 0) {
    for (const e of ctx.state.entities) {
      const pos = posOf(e);
      if (!pos) continue;
      e.c.pos = { ...pos, x: pos.x + left, y: pos.y + top };
      // It has not moved in the picture: nothing should be seen to glide.
      ctx.warped.push(e.id);
    }
  }
  beat(ctx);
});

// Removes every row that is full of one archetype from side to side, and lowers what was above it.
defineAction("grid.clearLines", z.object({ type: z.string() }).strict(), (ctx, params) => {
  const { width } = ctx.state;
  const rows = new Map<number, Set<number>>();
  for (const e of ctx.state.entities) {
    const pos = posOf(e);
    if (e.type !== params.type || !pos) continue;
    const row = rows.get(pos.y);
    if (row) row.add(pos.x);
    else rows.set(pos.y, new Set([pos.x]));
  }
  const full = [...rows].filter(([, xs]) => xs.size >= width).map(([y]) => y);
  if (full.length === 0) return;
  ctx.state.entities = ctx.state.entities.filter((e) => e.type !== params.type || !full.includes(posOf(e)?.y ?? -1));
  beat(ctx);
  for (const e of ctx.state.entities) {
    const pos = posOf(e);
    if (e.type !== params.type || !pos) continue;
    const drop = full.filter((y) => y > pos.y).length;
    if (drop > 0) e.c.pos = { x: pos.x, y: pos.y + drop };
  }
  emit(ctx, { type: "grid.cleared", lines: full.length });
  beat(ctx);
});

defineFunction("emptyCells", (ctx) => {
  const taken = new Set(ctx.state.entities.flatMap((e) => cellsOf(e).map(key)));
  const out: Cell[] = [];
  for (let y = 0; y < ctx.state.height; y++) for (let x = 0; x < ctx.state.width; x++) if (!taken.has(key({ x, y }))) out.push({ x, y });
  return out;
});

/**
 * wayTo(from, to, reach?): the first step ('up', 'left', 'right' or 'down') of the shortest way from one cell or
 * entity to another, a cell at a time and never across a cell that holds something `solid`. The two ends do not count
 * as in the way: the walker and what it walks to are usually solid themselves. null when there is no way of at most
 * `reach` steps (as far as the map goes when left out), or when it is there already. Of equally short ways, the one
 * found first going up, left, right, down — the same every time. The search is bounded by the map: each cell once.
 */
defineFunction("wayTo", (ctx, [from, to, reach]) => {
  const start = asCell(from);
  const goal = asCell(to);
  const whole = (cell: Cell) => Number.isInteger(cell.x) && Number.isInteger(cell.y) && inBounds(ctx.state, cell);
  if (!whole(start) || !whole(goal) || (start.x === goal.x && start.y === goal.y)) return null;
  const most = typeof reach === "number" ? reach : ctx.state.width * ctx.state.height;
  const blocked = new Set(ctx.state.entities.filter((e) => e.c.solid === true && posOf(e)).flatMap((e) => cellsOf(e).map(key)));
  blocked.delete(key(goal));
  // Searched from the far end, so that every cell knows how far it is from there; the first step is then read off beside the start.
  const far = new Map<number, number>([[key(goal), 0]]);
  const queue: Cell[] = [goal];
  for (let head = 0; head < queue.length; head++) {
    const cell = queue[head]!;
    const steps = far.get(key(cell))! + 1;
    if (steps > most) break;
    for (const d of Object.values(DIRS)) {
      const next = { x: cell.x + d.x, y: cell.y + d.y };
      if (next.x === start.x && next.y === start.y) {
        // `cell` is one step from the start on a shortest way; any other such neighbour is as good, so take the first in the fixed order.
        for (const dir of ["up", "left", "right", "down"]) {
          const beside = { x: start.x + DIRS[dir]!.x, y: start.y + DIRS[dir]!.y };
          if (far.get(key(beside)) === steps - 1) return dir;
        }
      }
      if (!inBounds(ctx.state, next) || blocked.has(key(next)) || far.has(key(next))) continue;
      far.set(key(next), steps);
      queue.push(next);
    }
  }
  return null;
});

// Everything named slides as far as it can go, the ones nearest the far side first. With `merge`
// (a component name), a sliding entity that runs into another of the same archetype with the same
// value of that component joins it: it is removed, and `grid.merged { entity, value }` names the
// one that stays. An entity takes part in one merge a slide. What the merge makes of the survivor
// (double its value, score it) is for a rule to say.
defineAction("grid.slide", z.object({ entity: expr, dir: expr, merge: z.string().optional() }).strict(), (ctx, params, scope) => {
  const group = onGrid(ctx, evalExpr(ctx, params.entity, scope));
  const d = asDir(evalExpr(ctx, params.dir, scope));
  const own = new Set(group.map((e) => e.id));
  const blocked = new Set(ctx.state.entities.filter((e) => posOf(e) && !own.has(e.id) && e.c.solid === true).map((e) => key(posOf(e)!)));
  const settled = new Map<number, Entity>();
  const merged = new Set<number>();
  const joins: { gone: Entity; into: Entity }[] = [];
  let moved = 0;
  for (const e of [...group].sort((a, b) => posOf(b)!.x * d.x + posOf(b)!.y * d.y - (posOf(a)!.x * d.x + posOf(a)!.y * d.y))) {
    let pos = posOf(e)!;
    const start = pos;
    for (;;) {
      const next = { x: pos.x + d.x, y: pos.y + d.y };
      if (!inBounds(ctx.state, next) || blocked.has(key(next))) break;
      const other = settled.get(key(next));
      if (other) {
        const same = params.merge !== undefined && other.type === e.type && other.c[params.merge] === e.c[params.merge];
        if (same && !merged.has(other.id)) {
          merged.add(other.id);
          joins.push({ gone: e, into: other });
          pos = next;
        }
        break;
      }
      pos = next;
    }
    if (pos !== start) {
      e.c.pos = pos;
      moved++;
    }
    if (!joins.some((join) => join.gone === e)) settled.set(key(pos), e);
  }
  if (moved === 0) return;
  // First everything is seen arriving; then the ones that joined another are gone.
  beat(ctx);
  if (joins.length > 0) {
    const gone = new Set(joins.map((join) => join.gone.id));
    ctx.state.entities = ctx.state.entities.filter((e) => !gone.has(e.id));
    for (const join of joins) emit(ctx, { type: "grid.merged", entity: join.into, value: join.into.c[params.merge!] });
  }
  // No step of its own for the removal: what the rules make of the merge is shown with it.
  emit(ctx, { type: "grid.slid", dir: evalExpr(ctx, params.dir, scope), count: moved, merges: joins.length });
});
