// The core kit: actions and functions every game has, whatever its world looks like.
import { z } from "zod";
import { truthy, type Node } from "./expr.ts";
import {
  actionList,
  beat,
  defineAction,
  defineFunction,
  defineLazyFunction,
  emit,
  evalExpr,
  evalNode,
  expr,
  runActions,
  type Ctx,
  type Scope,
} from "./registry.ts";
import { GameScriptError, isCell, isEntity, randomInt, type Cell, type Entity, type GameState } from "./types.ts";
import type { Game } from "./schema.ts";

export function createEntity(game: Game, state: GameState, type: string, pos: Cell | undefined, overrides: Record<string, unknown> = {}): Entity {
  const archetype = game.archetypes[type];
  if (!archetype) throw new GameScriptError(`unknown archetype '${type}' — archetypes: ${Object.keys(game.archetypes).join(", ")}`);
  const c: Record<string, unknown> = { ...JSON.parse(JSON.stringify(archetype.components ?? {})), ...overrides };
  if (pos) c.pos = { x: pos.x, y: pos.y };
  const entity = { id: state.nextId++, type, c };
  state.entities.push(entity);
  return entity;
}

/** What a selector names: an archetype ('lantern'), every entity ('*'), or a list already in hand. */
export function select(ctx: Ctx, value: unknown): Entity[] {
  if (typeof value === "string") {
    if (value === "*") return ctx.state.entities;
    if (!ctx.game.archetypes[value]) throw new GameScriptError(`unknown archetype '${value}' — archetypes: ${Object.keys(ctx.game.archetypes).join(", ")}`);
    return ctx.state.entities.filter((e) => e.type === value);
  }
  if (Array.isArray(value)) return value.filter(isEntity);
  if (isEntity(value)) return [value];
  if (value === null || value === undefined) return [];
  throw new GameScriptError(`expected an archetype name in quotes, an entity or a list of entities, got ${JSON.stringify(value)}`);
}

function matching(ctx: Ctx, args: Node[], scope: Scope, name: string): Entity[] {
  if (args.length < 1 || args.length > 2) throw new GameScriptError(`${name}(what, condition?) takes one or two arguments`);
  const list = select(ctx, evalNode(ctx, args[0]!, scope));
  const pred = args[1];
  return pred ? list.filter((it) => truthy(evalNode(ctx, pred, { ...scope, it }))) : list;
}

defineLazyFunction("count", (ctx, args, scope) => matching(ctx, args, scope, "count").length);
defineLazyFunction("any", (ctx, args, scope) => matching(ctx, args, scope, "any").length > 0);
defineLazyFunction("filter", (ctx, args, scope) => matching(ctx, args, scope, "filter"));
defineLazyFunction("all", (ctx, args, scope) => {
  if (args.length !== 2) throw new GameScriptError("all(what, condition) takes two arguments");
  return matching(ctx, args, scope, "all").length === select(ctx, evalNode(ctx, args[0]!, scope)).length;
});

defineFunction("entities", (ctx, [what]) => select(ctx, what));
defineFunction("size", (_ctx, [list]) => (Array.isArray(list) ? list.length : list === null || list === undefined ? 0 : 1));
defineFunction("first", (_ctx, [list]) => (Array.isArray(list) ? (list[0] ?? null) : (list ?? null)));
defineFunction("is", (_ctx, [entity, type]) => isEntity(entity) && entity.type === type);
defineFunction("random", (ctx, [n]) => randomInt(ctx.state, typeof n === "number" && n >= 1 ? Math.floor(n) : 1));
defineFunction("min", (_ctx, args) => Math.min(...(args as number[])));
defineFunction("max", (_ctx, args) => Math.max(...(args as number[])));
defineFunction("abs", (_ctx, [n]) => Math.abs(n as number));
defineFunction("floor", (_ctx, [n]) => Math.floor(n as number));

defineAction("set", z.record(z.string(), expr), (ctx, params, scope) => {
  for (const [name, src] of Object.entries(params)) {
    if (!Object.hasOwn(ctx.state.vars, name))
      throw new GameScriptError(`'set' names '${name}', which is not declared in state — declared: ${Object.keys(ctx.state.vars).join(", ") || "none"}`);
    ctx.state.vars[name] = evalExpr(ctx, src, scope);
  }
});

defineAction("update", z.object({ entity: expr, set: z.record(z.string(), expr) }).strict(), (ctx, params, scope) => {
  for (const entity of select(ctx, evalExpr(ctx, params.entity, scope))) {
    for (const [name, src] of Object.entries(params.set)) entity.c[name] = evalExpr(ctx, src, { ...scope, it: entity });
    if (Object.hasOwn(params.set, "pos")) ctx.warped.push(entity.id);
  }
});

defineAction("destroy", expr, (ctx, params, scope) => {
  const gone = new Set(select(ctx, evalExpr(ctx, params, scope)).map((e) => e.id));
  if (gone.size === 0) return;
  ctx.state.entities = ctx.state.entities.filter((e) => !gone.has(e.id));
  beat(ctx);
});

defineAction("spawn", z.object({ type: z.string(), at: expr, with: z.record(z.string(), expr).optional() }).strict(), (ctx, params, scope) => {
  const at = evalExpr(ctx, params.at, scope);
  const cell = isEntity(at) ? at.c.pos : at;
  if (!isCell(cell)) throw new GameScriptError(`'spawn.at' must be a cell or an entity, got ${JSON.stringify(at)}`);
  const overrides: Record<string, unknown> = {};
  for (const [name, src] of Object.entries(params.with ?? {})) overrides[name] = evalExpr(ctx, src, scope);
  createEntity(ctx.game, ctx.state, params.type, cell, overrides);
  beat(ctx);
});

defineAction("emit", z.union([z.string(), z.object({ event: z.string(), with: z.record(z.string(), expr).optional() }).strict()]), (ctx, params, scope) => {
  if (typeof params === "string") return emit(ctx, { type: params });
  const event: Record<string, unknown> = {};
  for (const [name, src] of Object.entries(params.with ?? {})) event[name] = evalExpr(ctx, src, scope);
  emit(ctx, { ...event, type: params.event });
});

defineAction("if", z.object({ when: expr, then: actionList, else: actionList.optional() }).strict(), (ctx, params, scope) => {
  if (truthy(evalExpr(ctx, params.when, scope))) runActions(ctx, params.then, scope);
  else if (params.else) runActions(ctx, params.else, scope);
});

defineAction("each", z.object({ in: expr, as: z.string().optional(), do: actionList }).strict(), (ctx, params, scope) => {
  const name = params.as ?? "it";
  for (const entity of [...select(ctx, evalExpr(ctx, params.in, scope))]) runActions(ctx, params.do, { ...scope, [name]: entity });
});

defineAction("sound", z.string(), (ctx, params) => {
  if (!ctx.game.sounds?.[params])
    throw new GameScriptError(`unknown sound '${params}' — sounds: ${Object.keys(ctx.game.sounds ?? {}).join(", ") || "none declared"}`);
  ctx.sounds.push(params);
});

defineAction("undo", z.literal(true), (ctx) => {
  ctx.request = "undo";
});
defineAction("restart", z.literal(true), (ctx) => {
  ctx.request = "restart";
});
