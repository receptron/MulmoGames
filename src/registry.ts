// What kits register, and what rules may therefore use: actions and functions. This is the trust
// boundary — a MulmoGameScript document can only call what is registered here.
import { z } from "zod";
import { evaluate, ExprError, MAX_TEXT, parse, walk, type Host, type Node } from "./expr.ts";
import type { Game } from "./schema.ts";
import { cloneState, MulmoGameScriptError, type Entity, type GameEvent, type GameState, type Pop } from "./types.ts";

export type Scope = Record<string, unknown>;
export type Action = Record<string, unknown>;

/** One dispatch in progress. */
export type Ctx = {
  game: Game;
  state: GameState;
  queue: GameEvent[];
  sounds: string[];
  /** Which of `sounds` (by its place in the list) is played higher, lower, louder or softer than written. */
  tuned: Tuned[];
  /** Short notices to show for a moment, in order: not state, like sounds. */
  toasts: string[];
  /** Words to show for a moment at places of the map (`pop`), in order: not state either. */
  pops: Pop[];
  /** How hard the picture is to be shaken for this input, from 0 to 1: not state either. */
  shake: number;
  /** Set by `break` and `return` until the loop or the procedure they end has seen it. */
  flow: "break" | "return" | null;
  /** Ids of entities whose position was set outright (`update` of `pos`) rather than moved by a kit: they jumped. */
  warped: number[];
  /** Steps on the way to the final state, recorded only when the caller asked for them. */
  frames: Frame[] | null;
  /** How many of `sounds` earlier frames already carry. */
  framedSounds: number;
  /** Actions left before the dispatch is stopped as runaway. */
  budget: number;
  /** How deep in the script's own functions and procedures this dispatch is. */
  depth: number;
  request: "undo" | "restart" | null;
  /** How many expressions are being worked out, one inside another. */
  evaluating: number;
  /**
   * Entities looked up by archetype and by cell, kept for as long as one expression is being worked out.
   * An expression changes nothing, so within one the answers stay true; an action may change anything, so
   * they are thrown away when the expression is done. `asked` counts look-ups: an index is only worth
   * building for an expression that asks more than once.
   */
  index: QueryIndex | null;
};

export type QueryIndex = {
  asked: { type: number; cell: number };
  byType?: Map<string, Entity[]>;
  /** null: some entity is not on whole cells, so cells cannot be looked up. */
  byCell?: Map<number, Entity[]> | null;
};

/** The look-ups of the expression being worked out. */
export function queryIndex(ctx: Ctx): QueryIndex {
  return (ctx.index ??= { asked: { type: 0, cell: 0 } });
}

/** How deep a script's functions and procedures may call each other. */
export const MAX_DEPTH = 40;

type FnDef = ({ lazy: false; run: (ctx: Ctx, args: unknown[]) => unknown } | { lazy: true; run: (ctx: Ctx, args: Node[], scope: Scope) => unknown }) & {
  kit: string;
};
/** `binds`: names the action adds for the expressions and actions inside it (`each` adds its `as`, `update` adds `it`). */
export type ActionOptions = { binds?: (params: Record<string, unknown>) => string[] };
type ActionDef = { schema: z.ZodType; run: (ctx: Ctx, params: never, scope: Scope) => void; binds?: ActionOptions["binds"]; kit: string };

export const functions = new Map<string, FnDef>();
export const actions = new Map<string, ActionDef>();
/** Events a kit raises itself (grid.moved), by the kit that raises them. */
export const kitEvents = new Map<string, string>();

/**
 * The kit whose file is registering now. A kit's file calls `beginKit` first; what it defines
 * then belongs to that kit, and a game may use it only if it lists the kit ('core' is every game's).
 */
let registering = "core";
export function beginKit(name: string): void {
  registering = name;
}
/** Says that the kit raises these events, so that a rule may wait for them. */
export function defineEvents(...names: string[]): void {
  for (const name of names) kitEvents.set(name, registering);
}

export function defineFunction(name: string, run: (ctx: Ctx, args: unknown[]) => unknown): void {
  functions.set(name, { lazy: false, run, kit: registering });
}
/** A function whose arguments are not evaluated up front (predicates that see `it`). */
export function defineLazyFunction(name: string, run: (ctx: Ctx, args: Node[], scope: Scope) => unknown): void {
  functions.set(name, { lazy: true, run, kit: registering });
}
export function defineAction<S extends z.ZodType>(
  name: string,
  schema: S,
  run: (ctx: Ctx, params: z.infer<S>, scope: Scope) => void,
  options: ActionOptions = {},
): void {
  actions.set(name, { schema, run: run as ActionDef["run"], kit: registering, ...options });
}

/**
 * The functions the document being checked defines itself (`functions` in a game). A schema
 * cannot see the rest of its document, so `loadGame` names them here while it parses.
 */
let scripted: ReadonlySet<string> = new Set();
export function withScripted<T>(names: Iterable<string>, run: () => T): T {
  const before = scripted;
  scripted = new Set(names);
  try {
    return run();
  } finally {
    scripted = before;
  }
}

/**
 * An expression string: must parse, and may only call registered functions. A plain number or true/false
 * written where an expression goes — `"seconds": 2`, `"lit": true` — is read as that value: it is what JSON
 * invites, and it can mean nothing else. The loaded game holds the expression as a string either way.
 */
const exprText = z.string().superRefine((src, c) => {
  try {
    walk(parse(src), (n) => {
      if (n.k === "call" && !functions.has(n.fn) && !scripted.has(n.fn)) {
        const own = scripted.size > 0 ? ` — this game's own: ${[...scripted].sort().join(", ")}` : "";
        c.addIssue({ code: "custom", message: `unknown function '${n.fn}' in "${src}" — known functions: ${[...functions.keys()].sort().join(", ")}${own}` });
      }
    });
  } catch (error) {
    c.addIssue({ code: "custom", message: `"${src}" is not a valid expression: ${(error as Error).message}` });
  }
});
export const expr = z.preprocess(
  (value) => ((typeof value === "number" && Number.isFinite(value)) || typeof value === "boolean" ? String(value) : value),
  exprText,
);

/**
 * The name of an event, where an action raises one (`emit`, `after`, a choice of `ask`). Its own
 * schema, so that the checker finds every place a script raises an event without a list of them.
 */
export const eventName = z.string().min(1);

const SLOT = /\{([^{}]*)\}/g;

/** Text shown to the player; `{expression}` parts are filled in when it is said: "You found {gold} gold." */
export const template = z.string().superRefine((text, c) => {
  for (const [, src] of text.matchAll(SLOT)) {
    const result = expr.safeParse(src);
    if (!result.success) for (const issue of result.error.issues) c.addIssue({ code: "custom", message: issue.message });
  }
});

export function fill(ctx: Ctx, text: string, scope: Scope): string {
  const filled = text.replace(SLOT, (_all, src: string) => {
    const value = evalExpr(ctx, src, scope);
    return value === null || value === undefined ? "" : String(value);
  });
  if (filled.length > MAX_TEXT) throw new MulmoGameScriptError(`a text of ${filled.length} characters; the most is ${MAX_TEXT}`);
  return filled;
}

/** An action: an object with exactly one key, the action's name; the value is its parameters. */
export const actionSchema: z.ZodType<Action> = z.lazy(() =>
  z.record(z.string(), z.unknown()).transform((value, c): Action => {
    const keys = Object.keys(value);
    const known = [...actions.keys()].sort().join(", ");
    if (keys.length !== 1) {
      c.addIssue({
        code: "custom",
        message: `an action is an object with exactly one key (the action name); found ${keys.length}: ${keys.join(", ") || "none"}. Known actions: ${known}`,
      });
      return z.NEVER;
    }
    const name = keys[0]!;
    const def = actions.get(name);
    if (!def) {
      c.addIssue({ code: "custom", message: `unknown action '${name}' — known actions: ${known}`, path: [name] });
      return z.NEVER;
    }
    const result = def.schema.safeParse(value[name]);
    if (!result.success) {
      for (const issue of result.error.issues) c.addIssue({ code: "custom", message: issue.message, path: [name, ...issue.path] });
      return z.NEVER;
    }
    // What the action is given is what its schema read, not what was written: a number written where an
    // expression goes has become the expression. Read once: an action inside an action is not read again.
    return { [name]: result.data } as Action;
  }),
);
export const actionList = z.array(actionSchema);

export function evalNode(ctx: Ctx, node: Node, scope: Scope): unknown {
  const host: Host = {
    lookup(name) {
      if (Object.hasOwn(scope, name)) return scope[name];
      if (Object.hasOwn(ctx.state.vars, name)) return ctx.state.vars[name];
      // The game's own tables (foes, prices): read-only, declared under `data`.
      if (name === "data") return ctx.game.data ?? {};
      const names = [...Object.keys(scope), ...Object.keys(ctx.state.vars)].join(", ");
      throw new MulmoGameScriptError(`unknown name '${name}' — names available here: ${names || "none"}. Write text in quotes, e.g. 'left'.`);
    },
    call(fn, args) {
      const def = functions.get(fn);
      const own = def ? undefined : ctx.game.functions?.[fn];
      if (own) {
        // A function of the script sees its arguments, the state and `data` — nothing of its caller.
        if (args.length !== own.args.length)
          throw new MulmoGameScriptError(
            `${fn}(${own.args.join(", ")}) takes ${own.args.length} argument${own.args.length === 1 ? "" : "s"}, got ${args.length}`,
          );
        if (ctx.depth >= MAX_DEPTH) throw new MulmoGameScriptError(`'${fn}' calls itself, or others that call it, more than ${MAX_DEPTH} deep`);
        // Depth alone does not bound the work (f(n-1) + f(n-1)); every call is paid for from the same budget as actions.
        if (--ctx.budget < 0)
          throw new MulmoGameScriptError(`this input ran more than the allowed amount of work; '${fn}' is probably calling itself far too often`);
        const inner = Object.fromEntries(own.args.map((name, i) => [name, evaluate(args[i]!, host)]));
        ctx.depth++;
        try {
          return evalExpr(ctx, own.value, inner);
        } finally {
          ctx.depth--;
        }
      }
      if (!def) throw new MulmoGameScriptError(`unknown function '${fn}'`);
      return def.lazy
        ? def.run(ctx, args, scope)
        : def.run(
            ctx,
            args.map((a) => evaluate(a, host)),
          );
    },
  };
  try {
    return evaluate(node, host);
  } catch (error) {
    if (error instanceof ExprError) throw new MulmoGameScriptError(error.message);
    throw error;
  }
}

export function evalExpr(ctx: Ctx, src: string, scope: Scope): unknown {
  ctx.evaluating++;
  try {
    return evalNode(ctx, parse(src), scope);
  } catch (error) {
    if (error instanceof MulmoGameScriptError && !error.message.includes(' — in "')) throw new MulmoGameScriptError(`${error.message} — in "${src}"`);
    throw error;
  } finally {
    // The outermost expression is done: whatever runs next may change the entities.
    if (--ctx.evaluating === 0) ctx.index = null;
  }
}

export function runActions(ctx: Ctx, list: Action[], given: Scope): void {
  // Each list has names of its own: a `let` inside an `if` is gone when the `if` ends.
  const scope = { ...given };
  for (const action of list) {
    if (ctx.request || ctx.flow) return;
    if (--ctx.budget < 0)
      throw new MulmoGameScriptError(
        "this input ran more than the allowed number of actions; a rule is probably emitting an event that triggers itself forever",
      );
    const name = Object.keys(action)[0]!;
    actions.get(name)!.run(ctx, action[name] as never, scope);
  }
}

/** A sound played other than as written: `at` is its place in the input's `sounds`; `pitch` and `gain` multiply (1 = as written). */
export type Tuned = { at: number; pitch?: number; gain?: number };

/** A state on the way through one input, with the sounds that belong to it. */
export type Frame = { state: GameState; sounds: string[] };

/**
 * Marks a visible step. Actions that change what is on screen call this, so a renderer can show a
 * chain (vanish, fall, vanish again) one step at a time instead of only its end.
 */
export function beat(ctx: Ctx): void {
  if (!ctx.frames) return;
  // Sounds raised since the last step are reactions to it (a rule answering grid.moved), so they play with it.
  const since = ctx.sounds.slice(ctx.framedSounds);
  ctx.framedSounds = ctx.sounds.length;
  const previous = ctx.frames.at(-1);
  if (previous) previous.sounds.push(...since);
  ctx.frames.push({ state: cloneState(ctx.state), sounds: previous ? [] : since });
}

export function emit(ctx: Ctx, event: GameEvent): void {
  ctx.queue.push(event);
}
