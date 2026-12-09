// The core kit: actions and functions every game has, whatever its world looks like.
import { z } from "zod";
import { MAX_TEXT, truthy, type Node } from "./expr.ts";
import {
  actionList,
  beat,
  beginKit,
  defineAction,
  defineFunction,
  defineLazyFunction,
  defineEvents,
  emit,
  evalExpr,
  evalNode,
  eventName,
  expr,
  fill,
  MAX_DEPTH,
  queryIndex,
  runActions,
  template,
  type Ctx,
  type Scope,
} from "./registry.ts";
import { cloneEntities, MulmoGameScriptError, isCell, isEntity, randomInt, type Cell, type Entity, type GameState } from "./types.ts";
import type { Game } from "./schema.ts";
import { MOST_YOMI } from "./voice.ts";

beginKit("core");

/** The most entities a map may hold: a rule that spawns without end is stopped here, not when memory runs out. */
export const MAX_ENTITIES = 4096;

defineEvents("map.entered");

export function createEntity(game: Game, state: GameState, type: string, pos: Cell | undefined, overrides: Record<string, unknown> = {}): Entity {
  const archetype = game.archetypes[type];
  if (!archetype) throw new MulmoGameScriptError(`unknown archetype '${type}' — archetypes: ${Object.keys(game.archetypes).join(", ")}`);
  if (state.entities.length >= MAX_ENTITIES)
    throw new MulmoGameScriptError(`more than ${MAX_ENTITIES} entities on the map; a rule is probably spawning without end, or the map is too crowded`);
  const c: Record<string, unknown> = { ...JSON.parse(JSON.stringify(archetype.components ?? {})), ...overrides };
  // A place may carry a height (`z`), which a leaning camera shows; anything else about it is left behind.
  if (pos) {
    const z = (pos as { z?: unknown }).z;
    c.pos = typeof z === "number" && Number.isFinite(z) ? { x: pos.x, y: pos.y, z } : { x: pos.x, y: pos.y };
  }
  const entity = { id: state.nextId++, type, c };
  state.entities.push(entity);
  return entity;
}

/** What a selector names: an archetype ('lantern'), every entity ('*'), or a list already in hand. */
export function select(ctx: Ctx, value: unknown): Entity[] {
  if (typeof value === "string") {
    if (value === "*") return ctx.state.entities;
    if (!ctx.game.archetypes[value])
      throw new MulmoGameScriptError(`unknown archetype '${value}' — archetypes: ${Object.keys(ctx.game.archetypes).join(", ")}`);
    // Asked once, the list is gone through; asked again within one expression, it is sorted by archetype once.
    const index = queryIndex(ctx);
    if (++index.asked.type < 2 || ctx.evaluating === 0) return ctx.state.entities.filter((e) => e.type === value);
    if (!index.byType) {
      index.byType = new Map();
      for (const entity of ctx.state.entities) {
        const list = index.byType.get(entity.type);
        if (list) list.push(entity);
        else index.byType.set(entity.type, [entity]);
      }
    }
    return [...(index.byType.get(value) ?? [])];
  }
  if (Array.isArray(value)) return value.filter(isEntity);
  if (isEntity(value)) return [value];
  if (value === null || value === undefined) return [];
  throw new MulmoGameScriptError(`expected an archetype name in quotes, an entity or a list of entities, got ${JSON.stringify(value)}`);
}

/** The longest list an expression may build: a script cannot ask for more work than this at once. */
const MAX_LIST = 10000;

/**
 * Anything that can be gone through one by one: an archetype's entities ('lantern'), every
 * entity ('*'), or a list of anything — entities, cells, numbers, text.
 */
export function items(ctx: Ctx, value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  if (typeof value === "string" || isEntity(value)) return select(ctx, value);
  if (value === null || value === undefined) return [];
  throw new MulmoGameScriptError(`expected an archetype name in quotes or a list, got ${JSON.stringify(value)}`);
}

/**
 * Works out `node` for one item. Written plainly, the item is `it`: count('lamp', it.lit). Written
 * as a function, it has the name given — which is what lets one go inside another:
 * filter(hand, c => count(hand, d => d.rank == c.rank) == 2).
 */
function forItem(ctx: Ctx, node: Node, scope: Scope, name: string, ...values: unknown[]): unknown {
  if (node.k !== "fn") return evalNode(ctx, node, { ...scope, it: values[0] });
  if (node.params.length > values.length)
    throw new MulmoGameScriptError(
      `${name} gives its function ${values.length} value${values.length === 1 ? "" : "s"}; '${node.params.join(", ")} => …' asks for more`,
    );
  return evalNode(ctx, node.body, { ...scope, ...Object.fromEntries(node.params.map((param, i) => [param, values[i]])) });
}

function matching(ctx: Ctx, args: Node[], scope: Scope, name: string): unknown[] {
  if (args.length < 1 || args.length > 2) throw new MulmoGameScriptError(`${name}(what, condition?) takes one or two arguments`);
  const list = items(ctx, evalNode(ctx, args[0]!, scope));
  const pred = args[1];
  return pred ? list.filter((it) => truthy(forItem(ctx, pred, scope, name, it))) : list;
}

/** The value of `args[1]` for every item of `args[0]`. */
function valuesOf(ctx: Ctx, args: Node[], scope: Scope, name: string): { item: unknown; value: unknown }[] {
  if (args.length !== 2)
    throw new MulmoGameScriptError(`${name}(what, value) takes two arguments; the second is worked out for each item, as 'it' or as a function (c => c.value)`);
  return items(ctx, evalNode(ctx, args[0]!, scope)).map((it) => ({ item: it, value: forItem(ctx, args[1]!, scope, name, it) }));
}

function numberOf(value: unknown, name: string): number {
  if (typeof value !== "number") throw new MulmoGameScriptError(`${name} needs a number for every item, got ${JSON.stringify(value)}`);
  return value;
}

/** Numbers before text, each in its own order: the order `sortBy`, `most` and `least` go by. */
function order(a: unknown, b: unknown): number {
  if (typeof a === "number" && typeof b === "number") return a - b;
  if (typeof a === "number") return -1;
  if (typeof b === "number") return 1;
  return String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0;
}

defineLazyFunction("count", (ctx, args, scope) => matching(ctx, args, scope, "count").length);
defineLazyFunction("any", (ctx, args, scope) => matching(ctx, args, scope, "any").length > 0);
defineLazyFunction("filter", (ctx, args, scope) => matching(ctx, args, scope, "filter"));
defineLazyFunction("all", (ctx, args, scope) => {
  if (args.length !== 2) throw new MulmoGameScriptError("all(what, condition) takes two arguments");
  return matching(ctx, args, scope, "all").length === items(ctx, evalNode(ctx, args[0]!, scope)).length;
});

// Lists and numbers. `it` is each item in turn: map('stone', it.value), sum(range(4), it * it).
defineLazyFunction("map", (ctx, args, scope) => valuesOf(ctx, args, scope, "map").map((v) => v.value));
defineLazyFunction("sum", (ctx, args, scope) => {
  if (args.length === 1) return items(ctx, evalNode(ctx, args[0]!, scope)).reduce<number>((total, v) => total + numberOf(v, "sum"), 0);
  return valuesOf(ctx, args, scope, "sum").reduce((total, v) => total + numberOf(v.value, "sum"), 0);
});
// Stable: items that sort alike keep the order they had.
defineLazyFunction("sortBy", (ctx, args, scope) =>
  valuesOf(ctx, args, scope, "sortBy")
    .map((v, i) => ({ ...v, i }))
    .sort((a, b) => order(a.value, b.value) || a.i - b.i)
    .map((v) => v.item),
);
/** most(what, value) and least(what, value): the item for which the value is largest or smallest; the first of equals; null for none. */
defineLazyFunction(
  "most",
  (ctx, args, scope) =>
    valuesOf(ctx, args, scope, "most").reduce<{ item: unknown; value: unknown } | null>((top, v) => (top && order(top.value, v.value) >= 0 ? top : v), null)
      ?.item ?? null,
);
defineLazyFunction(
  "least",
  (ctx, args, scope) =>
    valuesOf(ctx, args, scope, "least").reduce<{ item: unknown; value: unknown } | null>((low, v) => (low && order(low.value, v.value) <= 0 ? low : v), null)
      ?.item ?? null,
);
/** fold(list, start, (total, item) => …): goes through the list carrying a value along; the result is what is carried at the end. */
defineLazyFunction("fold", (ctx, args, scope) => {
  const step = args[2];
  if (args.length !== 3 || step?.k !== "fn" || step.params.length !== 2)
    throw new MulmoGameScriptError("fold(list, start, (total, item) => …) takes a list, a starting value and a function of two names");
  return items(ctx, evalNode(ctx, args[0]!, scope)).reduce((total, item) => forItem(ctx, step, scope, "fold", total, item), evalNode(ctx, args[1]!, scope));
});
/** range(n) is 0 … n-1; range(a, b) is a … b-1. */
defineFunction("range", (_ctx, [a, b]) => {
  const [from, to] = b === undefined ? [0, a] : [a, b];
  if (typeof from !== "number" || typeof to !== "number")
    throw new MulmoGameScriptError(`range(n) or range(from, to) needs numbers, got ${JSON.stringify([a, b])}`);
  const length = Math.max(0, Math.ceil(to - from));
  if (length > MAX_LIST) throw new MulmoGameScriptError(`range would make ${length} numbers; the most is ${MAX_LIST}`);
  return Array.from({ length }, (_unused, i) => from + i);
});
// Text. chars('crane') is its letters as a list; join puts a list back together.
const textOf = (value: unknown, name: string): string => {
  if (typeof value !== "string") throw new MulmoGameScriptError(`${name} needs text, got ${JSON.stringify(value)}`);
  return value;
};
defineFunction("chars", (_ctx, [text]) => [...textOf(text, "chars(text)")]);
defineFunction("length", (ctx, [value]) => (typeof value === "string" ? [...value].length : items(ctx, value).length));
defineFunction("upper", (_ctx, [text]) => textOf(text, "upper(text)").toUpperCase());
defineFunction("lower", (_ctx, [text]) => textOf(text, "lower(text)").toLowerCase());
defineFunction("join", (ctx, [list, between]) => {
  const text = items(ctx, list)
    .map((v) => (v === null || v === undefined ? "" : String(v)))
    .join(typeof between === "string" ? between : "");
  if (text.length > MAX_TEXT) throw new MulmoGameScriptError(`join would make a text of ${text.length} characters; the most is ${MAX_TEXT}`);
  return text;
});
/** number('7') is 7; null for text that is not a number. */
defineFunction("number", (_ctx, [value]) => {
  if (typeof value === "number") return value;
  const n = typeof value === "string" && value.trim() !== "" ? Number(value) : NaN;
  return Number.isFinite(n) ? n : null;
});
/** slice(list or text, from, to): the part from `from` up to but not including `to`. */
defineFunction("slice", (ctx, [value, from, to]) => {
  const [a, b] = [typeof from === "number" ? from : 0, typeof to === "number" ? to : undefined];
  return typeof value === "string" ? [...value].slice(a, b).join("") : items(ctx, value).slice(a, b);
});
defineFunction("reverse", (ctx, [list]) => [...items(ctx, list)].reverse());
defineFunction("last", (ctx, [list]) => items(ctx, list).at(-1) ?? null);
defineFunction("concat", (ctx, lists) => {
  const out = lists.flatMap((list) => items(ctx, list));
  if (out.length > MAX_LIST) throw new MulmoGameScriptError(`concat would make a list of ${out.length}; the most is ${MAX_LIST}`);
  return out;
});
defineFunction("contains", (ctx, [list, value]) =>
  items(ctx, list).some((v) => (isEntity(v) && isEntity(value) ? v.id === value.id : JSON.stringify(v) === JSON.stringify(value))),
);
/** shuffle(list): the same items in an order drawn from the game's seeded randomness — a deck of cards. */
defineFunction("shuffle", (ctx, [list]) => {
  const out = [...items(ctx, list)];
  for (let i = out.length - 1; i > 0; i--) {
    const j = randomInt(ctx.state, i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
});
/** put(list, index, value): the list with that place holding the value; a list is never changed, a new one is made. */
defineFunction("put", (ctx, [list, index, value]) => {
  const out = [...items(ctx, list)];
  if (typeof index !== "number" || !Number.isInteger(index) || index < 0 || index >= out.length)
    throw new MulmoGameScriptError(`put(list, index, value): ${JSON.stringify(index)} is not a place in a list of ${out.length}`);
  out[index] = value;
  return out;
});
/** push(list, value): the list with the value added at its end. */
defineFunction("push", (ctx, [list, value]) => {
  const out = [...items(ctx, list), value];
  if (out.length > MAX_LIST) throw new MulmoGameScriptError(`push would make a list of ${out.length}; the most is ${MAX_LIST}`);
  return out;
});
/** removeAt(list, index): the list without the item at that place. */
defineFunction("removeAt", (ctx, [list, index]) => items(ctx, list).filter((_item, i) => i !== index));
/** indexOf(list, value): where the value first is, counted from 0; -1 when it is not there. */
defineFunction("indexOf", (ctx, [list, value]) =>
  items(ctx, list).findIndex((v) => (isEntity(v) && isEntity(value) ? v.id === value.id : JSON.stringify(v) === JSON.stringify(value))),
);
// Records: { x: 1, y: 2 }. keys and values list what one holds; merge(a, b) is a with b's fields over it.
const recordOf = (value: unknown, name: string): Record<string, unknown> => {
  if (typeof value !== "object" || value === null || Array.isArray(value) || isEntity(value))
    throw new MulmoGameScriptError(`${name} needs a record like { x: 1 }, got ${JSON.stringify(value)}`);
  return value as Record<string, unknown>;
};
defineFunction("keys", (_ctx, [record]) => Object.keys(recordOf(record, "keys(record)")));
defineFunction("values", (_ctx, [record]) => Object.values(recordOf(record, "values(record)")));
defineFunction("merge", (_ctx, records) => Object.assign({}, ...records.map((record) => recordOf(record, "merge(a, b)"))));
/** unique(list): the list without repeats, in the order first met. */
defineFunction("unique", (ctx, [list]) => {
  const seen = new Set<string>();
  return items(ctx, list).filter((v) => {
    const key = isEntity(v) ? `#${v.id}` : JSON.stringify(v);
    return seen.has(key) ? false : (seen.add(key), true);
  });
});

defineFunction("entities", (ctx, [what]) => select(ctx, what));
defineFunction("size", (_ctx, [list]) => (Array.isArray(list) ? list.length : list === null || list === undefined ? 0 : 1));
defineFunction("first", (_ctx, [list]) => (Array.isArray(list) ? (list[0] ?? null) : (list ?? null)));
defineFunction("is", (_ctx, [entity, type]) => isEntity(entity) && entity.type === type);
defineFunction("random", (ctx, [n]) => randomInt(ctx.state, typeof n === "number" && n >= 1 ? Math.floor(n) : 1));
// An event can outlive what it names: two rules may both have dealt with the same entity.
defineFunction("alive", (ctx, [entity]) => isEntity(entity) && ctx.state.entities.some((e) => e.id === entity.id));
/** maxOf(what, 'component'): the largest value of a numeric component among the entities named; null when there are none. */
defineFunction("maxOf", (ctx, [what, comp]) => {
  if (typeof comp !== "string") throw new MulmoGameScriptError("maxOf(what, component) needs the component name in quotes, e.g. maxOf('stone', 'value')");
  const values = select(ctx, what)
    .map((e) => e.c[comp])
    .filter((v): v is number => typeof v === "number");
  return values.length > 0 ? Math.max(...values) : null;
});
defineFunction("pick", (ctx, [list]) => (Array.isArray(list) && list.length > 0 ? list[randomInt(ctx.state, list.length)] : null));
defineFunction("mapWidth", (ctx) => ctx.state.width);
defineFunction("mapHeight", (ctx) => ctx.state.height);
defineFunction("min", (_ctx, args) => Math.min(...(args as number[])));
defineFunction("max", (_ctx, args) => Math.max(...(args as number[])));
defineFunction("sqrt", (_ctx, [n]) => (typeof n === "number" && n >= 0 ? Math.sqrt(n) : 0));
defineFunction("abs", (_ctx, [n]) => Math.abs(n as number));
defineFunction("floor", (_ctx, [n]) => Math.floor(n as number));
defineFunction("ceil", (_ctx, [n]) => Math.ceil(n as number));
defineFunction("round", (_ctx, [n]) => Math.round(n as number));
defineFunction("sign", (_ctx, [n]) => Math.sign(n as number));
// Angles and powers, worked out with +, -, * and / alone. Math.sin and its kin may differ in their last digits
// from one JavaScript engine to the next, and the same inputs must give the same state everywhere; these do not.
const PI = 3.141592653589793;
const numeric = (value: unknown, name: string): number => {
  if (typeof value !== "number" || !Number.isFinite(value)) throw new MulmoGameScriptError(`${name} needs a number, got ${JSON.stringify(value)}`);
  return value;
};
/** sin and cos of a small angle (at most an eighth of a turn), by their series. */
function sinSmall(x: number): number {
  const x2 = x * x;
  return x * (1 - (x2 / 6) * (1 - (x2 / 20) * (1 - (x2 / 42) * (1 - (x2 / 72) * (1 - (x2 / 110) * (1 - (x2 / 156) * (1 - (x2 / 210) * (1 - x2 / 272))))))));
}
function cosSmall(x: number): number {
  const x2 = x * x;
  return (
    1 -
    (x2 / 2) * (1 - (x2 / 12) * (1 - (x2 / 30) * (1 - (x2 / 56) * (1 - (x2 / 90) * (1 - (x2 / 132) * (1 - (x2 / 182) * (1 - (x2 / 240) * (1 - x2 / 306))))))))
  );
}
/** The sine of an angle in radians, the same on every machine. For kits that work with directions. */
export function sine(x: number): number {
  const quarter = Math.round(x / (PI / 2));
  const rest = x - quarter * (PI / 2);
  const turn = ((quarter % 4) + 4) % 4;
  return turn === 0 ? sinSmall(rest) : turn === 1 ? cosSmall(rest) : turn === 2 ? -sinSmall(rest) : -cosSmall(rest);
}
function arctan(t: number): number {
  if (t < 0) return -arctan(-t);
  if (t > 1) return PI / 2 - arctan(1 / t);
  // Halving the angle twice leaves one small enough for a short series.
  let x = t / (1 + Math.sqrt(1 + t * t));
  x = x / (1 + Math.sqrt(1 + x * x));
  const x2 = x * x;
  // 1 - x²/3 + x⁴/5 - … as far as x²²/23, from the inside out.
  let series = 1 / 23;
  for (let odd = 21; odd >= 1; odd -= 2) series = 1 / odd - x2 * series;
  return 4 * x * series;
}
/** Angles are in radians: pi() is half a turn. sin(0) is 0, cos(0) is 1. */
defineFunction("pi", () => PI);
defineFunction("sin", (_ctx, [x]) => sine(numeric(x, "sin(angle)")));
defineFunction("cos", (_ctx, [x]) => sine(numeric(x, "cos(angle)") + PI / 2));
/** atan2(y, x): the angle of the direction (x, y), from -pi to pi. */
defineFunction("atan2", (_ctx, [y, x]) => {
  const [dy, dx] = [numeric(y, "atan2(y, x)"), numeric(x, "atan2(y, x)")];
  if (dx === 0) return dy > 0 ? PI / 2 : dy < 0 ? -PI / 2 : 0;
  const angle = arctan(dy / dx);
  return dx > 0 ? angle : dy >= 0 ? angle + PI : angle - PI;
});
/** hypot(x, y): how long the step (x, y) is. */
defineFunction("hypot", (_ctx, [x, y]) => Math.sqrt(numeric(x, "hypot(x, y)") ** 2 + numeric(y ?? 0, "hypot(x, y)") ** 2));
/** pow(x, n): x times itself n times; n is a whole number. */
defineFunction("pow", (_ctx, [x, n]) => {
  const base = numeric(x, "pow(x, n)");
  const times = numeric(n, "pow(x, n)");
  if (!Number.isInteger(times) || Math.abs(times) > 1024)
    throw new MulmoGameScriptError(`pow(x, n) needs a whole number from -1024 to 1024 for n, got ${times}`);
  let out = 1;
  for (let i = 0; i < Math.abs(times); i++) out *= base;
  return times < 0 ? 1 / out : out;
});
defineFunction("clamp", (_ctx, [n, low, high]) => Math.max(low as number, Math.min(high as number, n as number)));

defineAction("set", z.record(z.string(), expr), (ctx, params, scope) => {
  for (const [name, src] of Object.entries(params)) {
    if (!Object.hasOwn(ctx.state.vars, name))
      throw new MulmoGameScriptError(`'set' names '${name}', which is not declared in state — declared: ${Object.keys(ctx.state.vars).join(", ") || "none"}`);
    ctx.state.vars[name] = evalExpr(ctx, src, scope);
  }
});

defineAction(
  "update",
  z.object({ entity: expr, set: z.record(z.string(), expr) }).strict(),
  (ctx, params, scope) => {
    for (const entity of select(ctx, evalExpr(ctx, params.entity, scope))) {
      const from = entity.c.pos;
      for (const [name, src] of Object.entries(params.set)) entity.c[name] = evalExpr(ctx, src, { ...scope, it: entity });
      // A new place far away is a jump, shown as vanishing and appearing; a nearby one is a move (a ball carried on a paddle).
      const to = entity.c.pos;
      const near = isCell(from) && isCell(to) && Math.abs(to.x - from.x) <= 1.5 && Math.abs(to.y - from.y) <= 1.5;
      if (Object.hasOwn(params.set, "pos") && !near) ctx.warped.push(entity.id);
    }
  },
  { binds: () => ["it"] },
);

defineAction("destroy", expr, (ctx, params, scope) => {
  const gone = new Set(select(ctx, evalExpr(ctx, params, scope)).map((e) => e.id));
  if (gone.size === 0) return;
  ctx.state.entities = ctx.state.entities.filter((e) => !gone.has(e.id));
  beat(ctx);
});

defineAction("spawn", z.object({ type: z.string(), at: expr, with: z.record(z.string(), expr).optional() }).strict(), (ctx, params, scope) => {
  const at = evalExpr(ctx, params.at, scope);
  const cell = isEntity(at) ? at.c.pos : at;
  if (!isCell(cell)) throw new MulmoGameScriptError(`'spawn.at' must be a cell or an entity, got ${JSON.stringify(at)}`);
  const overrides: Record<string, unknown> = {};
  for (const [name, src] of Object.entries(params.with ?? {})) overrides[name] = evalExpr(ctx, src, scope);
  createEntity(ctx.game, ctx.state, params.type, cell, overrides);
  beat(ctx);
});

// A name for the rest of this list of actions: { "let": { "total": "hard(hand) + 10" } }. It is not state and is gone when the rule ends.
defineAction("let", z.record(z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*$/, "a name is letters, digits and _"), expr), (ctx, params, scope) => {
  for (const [name, src] of Object.entries(params)) scope[name] = evalExpr(ctx, src, scope);
});

defineAction("emit", z.union([eventName, z.object({ event: eventName, with: z.record(z.string(), expr).optional() }).strict()]), (ctx, params, scope) => {
  if (typeof params === "string") return emit(ctx, { type: params });
  const event: Record<string, unknown> = {};
  for (const [name, src] of Object.entries(params.with ?? {})) event[name] = evalExpr(ctx, src, scope);
  emit(ctx, { ...event, type: params.event });
});

defineAction("if", z.object({ when: expr, then: actionList, else: actionList.optional() }).strict(), (ctx, params, scope) => {
  if (truthy(evalExpr(ctx, params.when, scope))) runActions(ctx, params.then, scope);
  else if (params.else) runActions(ctx, params.else, scope);
});

// Goes through entities, or any list: `"in": "range(4)"` runs its actions with 0, 1, 2, 3.
defineAction(
  "each",
  z.object({ in: expr, as: z.string().optional(), do: actionList }).strict(),
  (ctx, params, scope) => {
    const name = params.as ?? "it";
    for (const item of [...items(ctx, evalExpr(ctx, params.in, scope))]) {
      runActions(ctx, params.do, { ...scope, [name]: item });
      if (ctx.flow === "break") ctx.flow = null;
      else if (!ctx.flow) continue;
      return;
    }
  },
  { binds: (params) => [typeof params.as === "string" ? params.as : "it"] },
);

// Runs a procedure of the script here and now (an `emit` waits its turn in the queue). The
// procedure sees its arguments, the state and `data`.
defineAction("call", z.union([z.string(), z.object({ name: z.string(), with: z.record(z.string(), expr).optional() }).strict()]), (ctx, params, scope) => {
  const name = typeof params === "string" ? params : params.name;
  const procedure = ctx.game.procedures?.[name];
  if (!procedure)
    throw new MulmoGameScriptError(`unknown procedure '${name}' — procedures: ${Object.keys(ctx.game.procedures ?? {}).join(", ") || "none declared"}`);
  const given = typeof params === "string" ? {} : (params.with ?? {});
  const inner: Scope = {};
  for (const arg of procedure.args) {
    if (!Object.hasOwn(given, arg)) throw new MulmoGameScriptError(`'call' of '${name}' leaves out '${arg}' — it takes: ${procedure.args.join(", ")}`);
    inner[arg] = evalExpr(ctx, given[arg]!, scope);
  }
  if (ctx.depth >= MAX_DEPTH) throw new MulmoGameScriptError(`'${name}' calls itself, or others that call it, more than ${MAX_DEPTH} deep`);
  ctx.depth++;
  try {
    runActions(ctx, procedure.do, inner);
    // A `return` ends the procedure it is in, and no more; a `break` with no loop around it ends there too.
    ctx.flow = null;
  } finally {
    ctx.depth--;
  }
});

// Leaving early: `break` ends the `each` it is in, `return` the procedure (or, in a rule, the rule).
defineAction("break", z.literal(true), (ctx) => {
  ctx.flow = "break";
});
defineAction("return", z.literal(true), (ctx) => {
  ctx.flow = "return";
});

// The picture shaken for a moment: a hit, a landing, a blast. `shake: 0.5` is a firm knock; 1 the hardest. Not state.
defineAction("shake", z.number().min(0).max(1), (ctx, params) => {
  ctx.shake = Math.max(ctx.shake, params);
});

// A notice shown for a moment, over the game and without stopping it: "+2", "10 in a row!". Like a sound, it is not state.
defineAction("toast", template, (ctx, params, scope) => {
  if (ctx.toasts.length < 8) ctx.toasts.push(fill(ctx, params, scope).slice(0, 80));
});

// Words shown for a moment at a place of the map, rising and fading: the points a move made, where it made them.
// Like a toast it is of one input and is not state.
defineAction(
  "pop",
  z
    .object({
      at: expr,
      text: template,
      color: z
        .string()
        .regex(/^#[0-9a-fA-F]{6}$/, "a colour is written #rrggbb")
        .optional(),
    })
    .strict(),
  (ctx, params, scope) => {
    const at = evalExpr(ctx, params.at, scope);
    const cell = isEntity(at) ? at.c.pos : at;
    if (!isCell(cell)) throw new MulmoGameScriptError(`'pop.at' must be a cell or an entity, got ${JSON.stringify(at)}`);
    const text = fill(ctx, params.text, scope).slice(0, 24);
    if (text !== "" && ctx.pops.length < 16) ctx.pops.push({ x: cell.x, y: cell.y, text, color: params.color ?? "#ffffff" });
  },
);

// Timers, for a game with a clock: `after` raises an event some ticks from now, once or again and
// again; `cancel` stops those waiting to raise an event. They are part of the state.
defineAction(
  "after",
  z
    .object({
      ticks: expr.optional(),
      seconds: expr.optional(),
      emit: eventName,
      with: z.record(z.string(), expr).optional(),
      repeat: z.literal(true).optional(),
    })
    .strict()
    .refine((p) => (p.ticks === undefined) !== (p.seconds === undefined), { message: "'after' takes exactly one of 'ticks' and 'seconds'" }),
  (ctx, params, scope) => {
    if (!ctx.game.clock) throw new MulmoGameScriptError("'after' needs a game with a clock: time passes in ticks");
    const amount = evalExpr(ctx, (params.ticks ?? params.seconds)!, scope);
    if (typeof amount !== "number" || !Number.isFinite(amount))
      throw new MulmoGameScriptError(`'after' needs a number of ticks or seconds, got ${JSON.stringify(amount)}`);
    const ticks = Math.max(1, Math.round(params.seconds === undefined ? amount : amount * ctx.game.clock.ticksPerSecond));
    const event: Record<string, unknown> = {};
    for (const [name, src] of Object.entries(params.with ?? {})) event[name] = evalExpr(ctx, src, scope);
    const timers = (ctx.state.timers ??= []);
    if (timers.length >= 256) throw new MulmoGameScriptError("more than 256 timers are waiting; a rule is probably starting one every tick");
    // What the event carries is copied as it is now; an entity in it is found again by its id when the timer runs out.
    const carried = params.with ? { with: JSON.parse(JSON.stringify(event)) as Record<string, unknown> } : {};
    timers.push({ event: params.emit, left: ticks, ...(params.repeat ? { every: ticks } : {}), ...carried });
  },
);
defineAction("cancel", z.string(), (ctx, params) => {
  if (!ctx.state.timers) return;
  ctx.state.timers = ctx.state.timers.filter((timer) => timer.event !== params);
  if (ctx.state.timers.length === 0) delete ctx.state.timers;
});

// A sound by its name, or — { name: expr } — the one an expression names: a tune kept as data, played note by note.
/**
 * sound: "name", or { name, pitch?, gain? } with expressions. `pitch` and `gain` multiply what the sound is written
 * as (1 = as written; pitch 2 is an octave up): a chain that rings higher at every link, steps that are never twice
 * the same. Pitch is held between a quarter and four, gain between nothing and two.
 */
defineAction("sound", z.union([z.string(), z.object({ name: expr, pitch: expr.optional(), gain: expr.optional() }).strict()]), (ctx, params, scope) => {
  const name = typeof params === "string" ? params : evalExpr(ctx, params.name, scope);
  if (typeof name !== "string" || !ctx.game.sounds?.[name])
    throw new MulmoGameScriptError(`unknown sound ${JSON.stringify(name)} — sounds: ${Object.keys(ctx.game.sounds ?? {}).join(", ") || "none declared"}`);
  if (typeof params !== "string" && (params.pitch !== undefined || params.gain !== undefined)) {
    const within = (source: string | undefined, low: number, high: number, what: string): number | undefined => {
      if (source === undefined) return undefined;
      const value = evalExpr(ctx, source, scope);
      if (typeof value !== "number" || !Number.isFinite(value)) throw new MulmoGameScriptError(`sound: '${what}' needs a number, got ${JSON.stringify(value)}`);
      // Rounded: a result is the same on every machine, and short when written down.
      return Math.round(Math.min(high, Math.max(low, value)) * 1024) / 1024;
    };
    const [pitch, gain] = [within(params.pitch, 0.25, 4, "pitch"), within(params.gain, 0, 2, "gain")];
    const how = { at: ctx.sounds.length, ...(pitch !== undefined && pitch !== 1 ? { pitch } : {}), ...(gain !== undefined && gain !== 1 ? { gain } : {}) };
    if (how.pitch !== undefined || how.gain !== undefined) ctx.tuned.push(how);
  }
  ctx.sounds.push(name);
});

// Messages: the one piece of interface a game can raise from its rules. Talk, shops and
// turn-based fights are all a message, or a message with choices.
/**
 * A face shown beside a message: a frame of a sheet, worked out when it is said. No face for a frame of null. The sheet
 * is a name, or a `{…}` that gives one (each speaker's own sheet of expressions).
 */
const portrait = z.object({ sheet: template, frame: expr }).strict();
function faceOf(ctx: Ctx, face: z.infer<typeof portrait> | undefined, scope: Scope): { portrait?: { sheet: string; frame: number } } {
  if (!face) return {};
  const frame = evalExpr(ctx, face.frame, scope);
  if (frame === null || frame === undefined) return {};
  if (typeof frame !== "number" || !Number.isInteger(frame) || frame < 0)
    throw new MulmoGameScriptError(`'portrait.frame' must be a frame number or null, got ${JSON.stringify(frame)}`);
  const sheet = face.sheet.includes("{") ? fill(ctx, face.sheet, scope) : face.sheet;
  if (!Object.hasOwn(ctx.game.assets?.sheets ?? {}, sheet))
    throw new MulmoGameScriptError(
      `'portrait.sheet' names '${sheet}' — sheets in assets: ${Object.keys(ctx.game.assets?.sheets ?? {}).join(", ") || "none declared"}`,
    );
  return { portrait: { sheet, frame } };
}

/**
 * What a voice says of a line: `yomi`, its words as YomiScript, and whose voice — the one the line names, or the
 * speaker's own when the game's `voices` has one by that name. A line without `yomi` is read, not heard.
 */
function spoken(ctx: Ctx, line: { yomi?: string | undefined; voice?: string | undefined }, who: string, scope: Scope): { yomi?: string; voice?: string } {
  if (line.yomi === undefined) return {};
  const yomi = fill(ctx, line.yomi, scope);
  if (yomi === "") return {};
  if (yomi.length > MOST_YOMI) throw new MulmoGameScriptError(`a line's 'yomi' is at most ${MOST_YOMI} characters; this one came to ${yomi.length}`);
  const voice = line.voice !== undefined ? fill(ctx, line.voice, scope) : ctx.game.voices?.[who] ? who : "";
  return { yomi, ...(voice ? { voice } : {}) };
}

// `then` names an event raised once the message has been read: a story goes on from there.
defineAction(
  "say",
  z.union([
    template,
    z
      .object({
        who: template.optional(),
        text: template,
        yomi: template.optional(),
        voice: template.optional(),
        portrait: portrait.optional(),
        then: eventName.optional(),
      })
      .strict(),
  ]),
  (ctx, params, scope) => {
    const message = typeof params === "string" ? { text: params } : params;
    const who = message.who === undefined ? "" : fill(ctx, message.who, scope);
    const then = typeof params === "string" ? undefined : params.then;
    const face = typeof params === "string" ? {} : faceOf(ctx, params.portrait, scope);
    const voiced = typeof params === "string" ? {} : spoken(ctx, params, who, scope);
    ctx.state.messages.push({ ...(who ? { who } : {}), text: fill(ctx, message.text, scope), ...voiced, ...face, ...(then ? { event: then } : {}) });
  },
);

/** What the events of choices carry must be plain values: they wait in the state with the message. */
function carried(ctx: Ctx, fields: Record<string, string> | undefined, scope: Scope): { with?: Record<string, unknown> } {
  if (!fields) return {};
  const out: Record<string, unknown> = {};
  for (const [name, src] of Object.entries(fields)) out[name] = JSON.parse(JSON.stringify(evalExpr(ctx, src, scope) ?? null));
  return { with: out };
}

const MAX_CHOICES = 6;
const choice = z.object({ label: template, emit: eventName, with: z.record(z.string(), expr).optional() }).strict();
// The choices are written out, or made from a list: { "in": "scene.choices", "as": "c", "label": "{c.label}", "emit": "go", "with": { "to": "c.to" } }.
const choicesFrom = z.object({ in: expr, as: z.string().optional(), label: template, emit: eventName, with: z.record(z.string(), expr).optional() }).strict();
defineAction(
  "ask",
  z
    .object({
      who: template.optional(),
      text: template,
      yomi: template.optional(),
      voice: template.optional(),
      portrait: portrait.optional(),
      choices: z.union([z.array(choice).min(1).max(MAX_CHOICES), choicesFrom]),
    })
    .strict(),
  (ctx, params, scope) => {
    const who = params.who === undefined ? "" : fill(ctx, params.who, scope);
    const asked = params.choices;
    const choices = Array.isArray(asked)
      ? asked.map((c) => ({ label: fill(ctx, c.label, scope), event: c.emit, ...carried(ctx, c.with, scope) }))
      : items(ctx, evalExpr(ctx, asked.in, scope)).map((item) => {
          const inner = { ...scope, [asked.as ?? "it"]: item };
          return { label: fill(ctx, asked.label, inner), event: asked.emit, ...carried(ctx, asked.with, inner) };
        });
    if (choices.length < 1 || choices.length > MAX_CHOICES)
      throw new MulmoGameScriptError(`'ask' needs between 1 and ${MAX_CHOICES} choices; the list gave ${choices.length}`);
    ctx.state.messages.push({
      ...(who ? { who } : {}),
      text: fill(ctx, params.text, scope),
      ...spoken(ctx, params, who, scope),
      ...faceOf(ctx, params.portrait, scope),
      choices,
    });
  },
  { binds: (params) => (typeof params.choices === "object" && !Array.isArray(params.choices) ? [String((params.choices as { as?: string }).as ?? "it")] : []) },
);

/** Moves every entity with `travels: true` to another map of the level; the map left behind is kept as it is. */
defineAction("travel", z.object({ to: expr, at: expr }).strict(), (ctx, params, scope) => {
  const state = ctx.state;
  const to = evalExpr(ctx, params.to, scope);
  const at = evalExpr(ctx, params.at, scope);
  if (!isCell(at)) throw new MulmoGameScriptError(`'travel.at' must be a cell, e.g. cell(3, 4); got ${JSON.stringify(at)}`);
  if (typeof to !== "string" || (to !== state.map && !state.stash[to])) {
    throw new MulmoGameScriptError(
      `'travel.to' names the map ${JSON.stringify(to)}, which this level does not have — maps: ${[state.map, ...Object.keys(state.stash)].join(", ")}`,
    );
  }
  const travellers = state.entities.filter((e) => e.c.travels === true);
  if (to !== state.map) {
    const arriving = state.stash[to]!;
    const left = { entities: state.entities.filter((e) => e.c.travels !== true), width: state.width, height: state.height };
    const stash = Object.fromEntries([...Object.entries(state.stash).filter(([name]) => name !== to), [state.map, left]]);
    state.stash = stash;
    state.entities = [...cloneEntities(arriving.entities), ...travellers];
    state.width = arriving.width;
    state.height = arriving.height;
    state.map = to;
  }
  if (at.x < 0 || at.y < 0 || at.x >= state.width || at.y >= state.height)
    throw new MulmoGameScriptError(`'travel.at' ${at.x},${at.y} is outside the map '${to}' (${state.width} × ${state.height})`);
  for (const entity of travellers) {
    entity.c.pos = { x: at.x, y: at.y };
    ctx.warped.push(entity.id);
  }
  emit(ctx, { type: "map.entered", map: to });
  beat(ctx);
});

defineAction("undo", z.literal(true), (ctx) => {
  ctx.request = "undo";
});
defineAction("restart", z.literal(true), (ctx) => {
  ctx.request = "restart";
});
