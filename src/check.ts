// Checks done before a game runs, beyond the shape of the document: every name an expression
// uses must exist where it is used, and every call must fit what it calls. A script is written by
// a model that then has to fix it, so a wrong name is reported with its place and what is allowed
// there — not found by a player an hour in.
import type { z } from "zod";
import { parse, type Node } from "./expr.ts";
import { actionList, actions, actionSchema, expr, functions, template, type Action } from "./registry.ts";
import type { Game } from "./schema.ts";
import type { Problem } from "./types.ts";

type Visit = (kind: "expr" | "template" | "actions", value: unknown, path: string) => void;

/**
 * Walks a value beside the schema that accepted it, and reports each expression, each text with
 * `{…}` parts and each list of actions in it. Kits declare their parameters as zod schemas, so
 * this finds the expressions of an action nobody told it about.
 */
function fields(schema: z.ZodType, value: unknown, path: string, visit: Visit): void {
  if (value === undefined || value === null) return;
  if (schema === expr) return visit("expr", value, path);
  if (schema === template) return visit("template", value, path);
  if (schema === actionList) return visit("actions", value, path);
  if (schema === actionSchema) return visit("actions", [value], path);
  const def = (schema as unknown as { def: Record<string, unknown> & { type: string } }).def;
  const at = (key: string | number) => (path ? `${path}.${key}` : String(key));
  switch (def.type) {
    case "optional":
    case "nullable":
    case "default":
    case "readonly":
      return fields(def.innerType as z.ZodType, value, path, visit);
    case "pipe":
      return fields(def.in as z.ZodType, value, path, visit);
    case "lazy":
      return fields((def.getter as () => z.ZodType)(), value, path, visit);
    case "object":
      if (typeof value !== "object" || Array.isArray(value)) return;
      for (const [key, inner] of Object.entries(def.shape as Record<string, z.ZodType>)) fields(inner, (value as Record<string, unknown>)[key], at(key), visit);
      return;
    case "record":
      if (typeof value !== "object" || Array.isArray(value)) return;
      for (const [key, inner] of Object.entries(value)) fields(def.valueType as z.ZodType, inner, at(key), visit);
      return;
    case "array":
      if (Array.isArray(value)) value.forEach((inner, i) => fields(def.element as z.ZodType, inner, at(i), visit));
      return;
    case "union": {
      const option = (def.options as z.ZodType[]).find((o) => o.safeParse(value).success);
      if (option) fields(option, value, path, visit);
      return;
    }
    default:
  }
}

const SLOT = /\{([^{}]*)\}/g;

export function checkNames(game: Game): Problem[] {
  const problems: Problem[] = [];
  const always = [...Object.keys(game.state), "data"];
  const own = game.functions ?? {};

  const checkExpr = (src: string, path: string, names: string[]): void => {
    let root: Node;
    try {
      root = parse(src);
    } catch {
      return; // the schema has already said so
    }
    // `it` exists inside the functions that go through a list: count('lamp', it.lit).
    const inside = (node: Node, bound: boolean): void => {
      if (node.k === "id" && !names.includes(node.name) && !always.includes(node.name) && !(bound && node.name === "it")) {
        const known = [...new Set([...names, ...(bound ? ["it"] : []), ...always])];
        problems.push({
          path,
          message: `unknown name '${node.name}' in "${src}" — names available here: ${known.join(", ")}. Text needs quotes ('${node.name}'); a function needs brackets.`,
        });
      }
      if (node.k === "call") {
        const def = functions.get(node.fn);
        const mine = own[node.fn];
        if (mine && node.args.length !== mine.args.length)
          problems.push({
            path,
            message: `${node.fn}(${mine.args.join(", ")}) takes ${mine.args.length} argument${mine.args.length === 1 ? "" : "s"}, got ${node.args.length} in "${src}"`,
          });
        node.args.forEach((arg, i) => inside(arg, bound || (def?.lazy === true && i > 0)));
        return;
      }
      const children: Node[] =
        node.k === "mem"
          ? [node.obj]
          : node.k === "idx"
            ? [node.obj, node.index]
            : node.k === "un"
              ? [node.arg]
              : node.k === "bin"
                ? [node.l, node.r]
                : node.k === "cond"
                  ? [node.c, node.a, node.b]
                  : node.k === "list"
                    ? node.items
                    : [];
      children.forEach((child) => inside(child, bound));
    };
    inside(root, false);
  };
  const checkTemplate = (text: string, path: string, names: string[]) => {
    for (const [, src] of text.matchAll(SLOT)) checkExpr(src!, path, names);
  };

  const checkActions = (list: Action[], path: string, names: string[]): void => {
    list.forEach((action, i) => {
      const name = Object.keys(action)[0]!;
      const def = actions.get(name);
      if (!def) return;
      const params = action[name];
      const inner = def.binds && typeof params === "object" && params !== null ? [...names, ...def.binds(params as Record<string, unknown>)] : names;
      const here = `${path}.${i}.${name}`;
      if (name === "call") {
        const target = typeof params === "string" ? params : (params as { name: string }).name;
        const procedure = game.procedures?.[target];
        if (!procedure)
          problems.push({
            path: here,
            message: `unknown procedure '${target}' — procedures: ${Object.keys(game.procedures ?? {}).join(", ") || "none declared"}`,
          });
        else {
          const given = typeof params === "string" ? [] : Object.keys((params as { with?: object }).with ?? {});
          const missing = procedure.args.filter((arg) => !given.includes(arg));
          const extra = given.filter((arg) => !procedure.args.includes(arg));
          if (missing.length > 0 || extra.length > 0)
            problems.push({
              path: here,
              message: `'${target}' takes ${procedure.args.length > 0 ? procedure.args.join(", ") : "no arguments"}${missing.length > 0 ? ` — missing: ${missing.join(", ")}` : ""}${extra.length > 0 ? ` — not an argument: ${extra.join(", ")}` : ""}`,
            });
        }
      }
      if (name === "after" && !game.clock) problems.push({ path: here, message: '\'after\' needs a game with a clock: add "clock": { "ticksPerSecond": … }' });
      fields(def.schema, params, here, (kind, value, at) => {
        if (kind === "expr") checkExpr(value as string, at, inner);
        else if (kind === "template") checkTemplate(value as string, at, inner);
        else checkActions(value as Action[], at, inner);
      });
    });
  };

  game.rules.forEach((rule, r) => {
    const names = ["event"];
    for (const [name, src] of Object.entries(rule.let ?? {})) {
      checkExpr(src, `rules.${r}.let.${name}`, names);
      names.push(name);
    }
    if (rule.when !== undefined) checkExpr(rule.when, `rules.${r}.when`, names);
    checkActions(rule.do, `rules.${r}.do`, names);
  });
  for (const [name, fn] of Object.entries(own)) {
    if (functions.has(name)) problems.push({ path: `functions.${name}`, message: `'${name}' is already a function of the engine; give this one another name` });
    checkExpr(fn.value, `functions.${name}.value`, fn.args);
  }
  for (const [name, procedure] of Object.entries(game.procedures ?? {})) checkActions(procedure.do, `procedures.${name}.do`, procedure.args);
  game.outcomes.forEach((outcome, i) => checkExpr(outcome.when, `outcomes.${i}.when`, []));
  game.levelChecks?.forEach((check, i) => checkExpr(check.check, `levelChecks.${i}.check`, []));
  game.hud?.forEach((item, i) => checkExpr(item.value, `hud.${i}.value`, []));
  for (const [name, archetype] of Object.entries(game.archetypes)) {
    const view = archetype.view;
    if (view.text) checkExpr(view.text.value, `archetypes.${name}.view.text.value`, ["it"]);
    view.states?.forEach((variant, i) => {
      checkExpr(variant.when, `archetypes.${name}.view.states.${i}.when`, ["it"]);
      if (variant.text) checkExpr(variant.text.value, `archetypes.${name}.view.states.${i}.text.value`, ["it"]);
    });
  }
  return problems;
}
