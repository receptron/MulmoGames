// The platform kit: a grid seen from the side. Entities stand on solid things, climb what is
// `climbable`, hang from what is `hangable`, and fall a cell at a time when nothing holds them.
// It moves nothing by itself — rules decide who moves and when, usually on `tick`.
import { z } from "zod";
import { select } from "../core.ts";
import { beat, beginKit, defineAction, defineEvents, defineFunction, emit, evalExpr, expr, type Ctx } from "../registry.ts";
import { MulmoGameScriptError, isCell, isEntity, posOf, type Cell, type Entity, type GameState } from "../types.ts";
import { DIRS } from "./grid.ts";

beginKit("platform");
defineEvents("platform.blocked", "platform.moved", "platform.fell");

/** What each cell holds, as far as movement cares. Built once per question, not once per cell. */
type Terrain = { state: GameState; solid: Set<number>; climbable: Set<number>; hangable: Set<number>; standable: Set<number> };

const key = (cell: Cell) => cell.x * 1000 + cell.y;
const inBounds = (state: GameState, cell: Cell) => cell.x >= 0 && cell.y >= 0 && cell.x < state.width && cell.y < state.height;
const step = (cell: Cell, dir: string): Cell => ({ x: cell.x + DIRS[dir]!.x, y: cell.y + DIRS[dir]!.y });

function terrainOf(state: GameState, self?: Entity): Terrain {
  const terrain: Terrain = { state, solid: new Set(), climbable: new Set(), hangable: new Set(), standable: new Set() };
  for (const e of state.entities) {
    const pos = posOf(e);
    if (!pos || e.id === self?.id) continue;
    for (const name of ["solid", "climbable", "hangable", "standable"] as const) if (e.c[name] === true) terrain[name].add(key(pos));
  }
  return terrain;
}

/** Held up: on the bottom row, on something climbable or hangable, or above something to stand on. */
function supportedAt(t: Terrain, cell: Cell): boolean {
  if (cell.y >= t.state.height - 1) return true;
  if (t.climbable.has(key(cell)) || t.hangable.has(key(cell))) return true;
  const below = key({ x: cell.x, y: cell.y + 1 });
  return t.solid.has(below) || t.climbable.has(below) || t.standable.has(below);
}

/** Sideways and down into any cell that is not solid; up only while on something climbable. */
function canStep(t: Terrain, cell: Cell, dir: string): boolean {
  const to = step(cell, dir);
  if (!inBounds(t.state, to) || t.solid.has(key(to))) return false;
  return dir !== "up" || t.climbable.has(key(cell));
}

/** The moves open from a cell: only down while falling, otherwise every step that is allowed. */
function movesFrom(t: Terrain, cell: Cell): string[] {
  if (!supportedAt(t, cell)) return canStep(t, cell, "down") ? ["down"] : [];
  return ["up", "left", "right", "down"].filter((dir) => canStep(t, cell, dir));
}

function gridEntity(value: unknown, what: string): Entity & { c: { pos: Cell } } {
  if (isEntity(value) && posOf(value)) return value as Entity & { c: { pos: Cell } };
  throw new MulmoGameScriptError(`${what} needs an entity on the grid, got ${JSON.stringify(value) ?? "nothing"}`);
}

function dirOf(value: unknown): string {
  if (typeof value === "string" && DIRS[value]) return value;
  throw new MulmoGameScriptError(`expected a direction ('up', 'down', 'left' or 'right'), got ${JSON.stringify(value)}`);
}

defineFunction("supported", (ctx, [entity]) => {
  const e = gridEntity(entity, "supported(entity)");
  return supportedAt(terrainOf(ctx.state, e), e.c.pos);
});

defineFunction("canMove", (ctx, [entity, dir]) => {
  const e = gridEntity(entity, "canMove(entity, dir)");
  return canStep(terrainOf(ctx.state, e), e.c.pos, dirOf(dir));
});

/** The first step of the shortest way from an entity to a target, moving as the kit allows; null when there is none. */
// pathDir(entity, target, trusting?)
defineFunction("pathDir", (ctx, [entity, target, trusting]) => {
  const e = gridEntity(entity, "pathDir(entity, target, trusting?)");
  const goal = isEntity(target) ? posOf(target) : isCell(target) ? target : undefined;
  if (!goal) return null;
  const t = terrainOf(ctx.state, e);
  // `trusting` names an archetype the walker takes for solid ground when planning — a pit it does
  // not see. It plans across, steps on, and what really happens is up to the rules.
  // The target's own cell is never taken for solid: a target standing in a pit can still be reached.
  if (typeof trusting === "string") for (const hidden of select(ctx, trusting)) if (posOf(hidden)) t.solid.add(key(posOf(hidden)!));
  t.solid.delete(key(goal));
  const first = new Map<number, string | null>([[key(e.c.pos), null]]);
  const queue: Cell[] = [e.c.pos];
  for (let head = 0; head < queue.length; head++) {
    const cell = queue[head]!;
    if (cell.x === goal.x && cell.y === goal.y) return first.get(key(cell)) ?? null;
    for (const dir of movesFrom(t, cell)) {
      const next = step(cell, dir);
      if (first.has(key(next))) continue;
      first.set(key(next), first.get(key(cell)) ?? dir);
      queue.push(next);
    }
  }
  return null;
});

function each(ctx: Ctx, value: unknown): Entity[] {
  return select(ctx, value).filter((e) => posOf(e) !== undefined);
}

defineAction("platform.move", z.object({ entity: expr, dir: expr }).strict(), (ctx, params, scope) => {
  const value = evalExpr(ctx, params.dir, scope);
  if (value === null) return;
  const dir = dirOf(value);
  for (const entity of each(ctx, evalExpr(ctx, params.entity, scope))) {
    const from = posOf(entity)!;
    if (!canStep(terrainOf(ctx.state, entity), from, dir)) {
      emit(ctx, { type: "platform.blocked", entity, dir });
      continue;
    }
    const to = step(from, dir);
    entity.c.pos = to;
    emit(ctx, { type: "platform.moved", entity, dir, from, to });
    beat(ctx);
  }
});

defineAction("platform.fall", z.object({ entity: expr }).strict(), (ctx, params, scope) => {
  for (const entity of each(ctx, evalExpr(ctx, params.entity, scope))) {
    const from = posOf(entity)!;
    const t = terrainOf(ctx.state, entity);
    if (supportedAt(t, from) || !canStep(t, from, "down")) continue;
    const to = step(from, "down");
    entity.c.pos = to;
    emit(ctx, { type: "platform.fell", entity, from, to });
    beat(ctx);
  }
});
