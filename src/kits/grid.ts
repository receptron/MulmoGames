// The grid kit: entities live on cells (component `pos`), move a cell at a time, block and push
// each other (`solid`, `pushable`), and fall (`falls`). y grows downward, as in a level map.
import { z } from "zod";
import { select } from "../core.ts";
import { beat, defineAction, defineFunction, emit, evalExpr, expr, type Ctx } from "../registry.ts";
import { GameScriptError, isCell, isEntity, posOf, type Cell, type Entity, type GameState } from "../types.ts";

export const DIRS: Record<string, Cell> = { up: { x: 0, y: -1 }, down: { x: 0, y: 1 }, left: { x: -1, y: 0 }, right: { x: 1, y: 0 } };
const dirName = z.enum(["up", "down", "left", "right"]);

function asDir(value: unknown): Cell {
  const dir = typeof value === "string" ? DIRS[value] : undefined;
  if (!dir) throw new GameScriptError(`expected a direction ('up', 'down', 'left' or 'right'), got ${JSON.stringify(value)}`);
  return dir;
}

function asCell(value: unknown): Cell {
  if (isEntity(value)) {
    const pos = posOf(value);
    if (pos) return pos;
  }
  if (isCell(value)) return value;
  throw new GameScriptError(`expected a cell or an entity on the grid, got ${JSON.stringify(value)}`);
}

const key = (cell: Cell) => cell.x * 1000 + cell.y;
const inBounds = (state: GameState, cell: Cell) => cell.x >= 0 && cell.y >= 0 && cell.x < state.width && cell.y < state.height;

export function entitiesAt(state: GameState, cell: Cell): Entity[] {
  return state.entities.filter((e) => {
    const pos = posOf(e);
    return pos !== undefined && pos.x === cell.x && pos.y === cell.y;
  });
}

function cellIndex(entities: Entity[]): Map<number, Entity[]> {
  const index = new Map<number, Entity[]>();
  for (const e of entities) {
    const pos = posOf(e);
    if (!pos) continue;
    const list = index.get(key(pos));
    if (list) list.push(e);
    else index.set(key(pos), [e]);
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

defineFunction("at", (ctx, [cell, type]) => {
  const found = entitiesAt(ctx.state, asCell(cell));
  return typeof type === "string" ? found.filter((e) => e.type === type) : found;
});
defineFunction(
  "on",
  (ctx, [entity, type]) =>
    isEntity(entity) && posOf(entity) !== undefined && entitiesAt(ctx.state, posOf(entity)!).some((e) => e.type === type && e.id !== entity.id),
);
defineFunction("neighbor", (_ctx, [cell, dir]) => {
  const from = asCell(cell);
  const d = asDir(dir);
  return { x: from.x + d.x, y: from.y + d.y };
});
defineFunction("cell", (_ctx, [x, y]) => {
  if (typeof x !== "number" || typeof y !== "number") throw new GameScriptError(`cell(x, y) needs two numbers, got ${JSON.stringify([x, y])}`);
  return { x, y };
});
defineFunction("inBounds", (ctx, [cell]) => inBounds(ctx.state, asCell(cell)));
defineFunction("connected", (ctx, [start, comp]) => {
  if (typeof comp !== "string")
    throw new GameScriptError("connected(start, component) needs the component name in quotes, e.g. connected(event.cell, 'color')");
  const from = isEntity(start) ? start : entitiesAt(ctx.state, asCell(start)).find((e) => e.c[comp] !== undefined);
  return from ? floodFrom(from, comp, cellIndex(ctx.state.entities)) : [];
});
defineFunction("groups", (ctx, [what, comp, min]) => {
  if (typeof comp !== "string") throw new GameScriptError("groups(what, component, minSize) needs the component name in quotes");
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

/** Moves one entity one cell, pushing up to `push` pushable solids ahead of it. */
function step(ctx: Ctx, entity: Entity, dir: string, push: number): void {
  const d = asDir(dir);
  const from = posOf(entity);
  if (!from) throw new GameScriptError(`grid.step: the ${entity.type} is not on the grid (it has no 'pos')`);
  const chain: Entity[] = [];
  let free = false;
  let blocker: Entity | null = null;
  let cur = { x: from.x + d.x, y: from.y + d.y };
  for (let i = 0; i <= push && inBounds(ctx.state, cur); i++) {
    const solids = entitiesAt(ctx.state, cur).filter((o) => o.c.solid === true && o.id !== entity.id);
    if (solids.length === 0) {
      free = true;
      break;
    }
    blocker ??= solids[0]!;
    if (solids.some((o) => o.c.pushable !== true)) break;
    chain.push(...solids);
    cur = { x: cur.x + d.x, y: cur.y + d.y };
  }
  // `blocker` is what stood in the way (null at the edge of the map): bumping into someone is how a game starts a talk.
  if (!free) return emit(ctx, { type: "grid.blocked", entity, dir, blocker });
  for (const pushed of chain.reverse()) {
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
  const occupied = new Set(ctx.state.entities.filter((e) => e.c.solid === true && posOf(e)).map((e) => key(posOf(e)!)));
  const fallers = ctx.state.entities.filter((e) => e.c.falls === true && posOf(e));
  fallers.sort((a, b) => posOf(b)!.x * d.x + posOf(b)!.y * d.y - (posOf(a)!.x * d.x + posOf(a)!.y * d.y));
  let count = 0;
  for (const e of fallers) {
    let pos = posOf(e)!;
    const start = pos;
    if (e.c.solid === true) occupied.delete(key(pos));
    for (let next = { x: pos.x + d.x, y: pos.y + d.y }; inBounds(ctx.state, next) && !occupied.has(key(next)); next = { x: pos.x + d.x, y: pos.y + d.y })
      pos = next;
    if (e.c.solid === true) occupied.add(key(pos));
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
