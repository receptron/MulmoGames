// Checks done before a game runs, beyond the shape of the document: every name an expression
// uses must exist where it is used, every call must fit what it calls, what is used must belong to
// a kit the game lists, and every event must have someone who raises it and someone who waits for
// it. A script is written by a model that then has to fix it, so a mistake is reported with its
// place and what is allowed there — not found by a player an hour in.
import type { z } from "zod";
import { childrenOf, parse, type Node } from "./expr.ts";
import { actionList, actions, actionSchema, eventName, expr, functions, kitEvents, template, type Action } from "./registry.ts";
import type { Game } from "./schema.ts";
import type { Problem } from "./types.ts";

type Visit = (kind: "expr" | "template" | "actions" | "event", value: unknown, path: string) => void;

/**
 * Walks a value beside the schema that accepted it, and reports each expression, each text with
 * `{…}` parts, each event name and each list of actions in it. Kits declare their parameters as
 * zod schemas, so this finds the expressions of an action nobody told it about.
 */
function fields(schema: z.ZodType, value: unknown, path: string, visit: Visit): void {
  if (value === undefined || value === null) return;
  if (schema === expr) return visit("expr", value, path);
  if (schema === template) return visit("template", value, path);
  if (schema === eventName) return visit("event", value, path);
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
    case "pipe": {
      // A schema that tidies what was written before reading it (z.preprocess): the loaded value has the shape of what comes after.
      const before = def.in as z.ZodType & { def: { type: string } };
      return fields(before.def.type === "transform" ? (def.out as z.ZodType) : before, value, path, visit);
    }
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

/** What the player's shell can send, whatever the controls: a rule may wait for any of them. */
const INPUTS = ["move", "select", "hold", "drag", "path", "drop", "key", "button", "release", "pick", "confirm", "choose", "undo", "restart"].map(
  (name) => `input.${name}`,
);

export function checkNames(game: Game): Problem[] {
  const problems: Problem[] = [];
  const always = [...Object.keys(game.state), "data"];
  const own = game.functions ?? {};
  const kits = ["core", ...game.kits];
  const outside = (kit: string, what: string) =>
    `${what} belongs to the kit '${kit}', which this game does not list — add it: "kits": ${JSON.stringify([...game.kits, kit])}`;
  /** Events the script raises, and where. */
  const raised: { name: string; path: string }[] = [];

  const checkExpr = (src: string, path: string, names: string[]): void => {
    let root: Node;
    try {
      root = parse(src);
    } catch {
      return; // the schema has already said so
    }
    // `it` exists inside the functions that go through a list: count('lamp', it.lit).
    const inside = (node: Node, bound: string[]): void => {
      if (node.k === "id" && !bound.includes(node.name) && !always.includes(node.name)) {
        const known = [...new Set([...bound, ...always])];
        problems.push({
          path,
          message: `unknown name '${node.name}' in "${src}" — names available here: ${known.join(", ")}. Text needs quotes ('${node.name}'); a function needs brackets.`,
        });
      }
      if (node.k === "fn") {
        problems.push({
          path,
          message: `'${node.params.join(", ")} => …' in "${src}" stands alone; a function of each item is an argument of filter, map, count, any, all, sum, sortBy, most, least or fold`,
        });
        return;
      }
      if (node.k === "call") {
        const def = functions.get(node.fn);
        const mine = own[node.fn];
        if (def && !kits.includes(def.kit)) problems.push({ path, message: `${outside(def.kit, `the function '${node.fn}'`)} (in "${src}")` });
        if (mine && node.args.length !== mine.args.length)
          problems.push({
            path,
            message: `${node.fn}(${mine.args.join(", ")}) takes ${mine.args.length} argument${mine.args.length === 1 ? "" : "s"}, got ${node.args.length} in "${src}"`,
          });
        node.args.forEach((arg, i) => {
          const each = def?.lazy === true && i > 0;
          if (arg.k !== "fn") return inside(arg, each && !bound.includes("it") ? [...bound, "it"] : bound);
          if (!each)
            problems.push({ path, message: `'${node.fn}' takes no function of each item ('${arg.params.join(", ")} => …') as argument ${i + 1}, in "${src}"` });
          const taken = arg.params.find((param) => always.includes(param));
          if (taken) problems.push({ path, message: `'${taken} => …' in "${src}" names its item like '${taken}' of the state; give it another name` });
          inside(arg.body, [...bound, ...arg.params]);
        });
        return;
      }
      childrenOf(node).forEach((child) => inside(child, bound));
    };
    inside(root, names);
  };
  const checkTemplate = (text: string, path: string, names: string[]) => {
    for (const [, src] of text.matchAll(SLOT)) checkExpr(src!, path, names);
  };

  const checkActions = (list: Action[], path: string, given: string[], outer: string[] = []): void => {
    // `let` adds names for the actions after it in the same list. `outer` are those of the lists this one is inside.
    let names = given;
    let mine: string[] = [];
    list.forEach((action, i) => {
      const name = Object.keys(action)[0]!;
      const def = actions.get(name);
      if (!def) return;
      const params = action[name];
      const inner = def.binds && typeof params === "object" && params !== null ? [...names, ...def.binds(params as Record<string, unknown>)] : names;
      const here = `${path}.${i}.${name}`;
      if (!kits.includes(def.kit)) problems.push({ path: here, message: outside(def.kit, `the action '${name}'`) });
      if (name === "call") {
        const target = typeof params === "string" ? params : (params as { name: string }).name;
        const procedure = game.procedures?.[target];
        if (!procedure)
          problems.push({
            path: here,
            message: `unknown procedure '${target}' — procedures: ${Object.keys(game.procedures ?? {}).join(", ") || "none declared"}`,
          });
        else {
          const passed = typeof params === "string" ? [] : Object.keys((params as { with?: object }).with ?? {});
          const missing = procedure.args.filter((arg) => !passed.includes(arg));
          const extra = passed.filter((arg) => !procedure.args.includes(arg));
          if (missing.length > 0 || extra.length > 0)
            problems.push({
              path: here,
              message: `'${target}' takes ${procedure.args.length > 0 ? procedure.args.join(", ") : "no arguments"}${missing.length > 0 ? ` — missing: ${missing.join(", ")}` : ""}${extra.length > 0 ? ` — not an argument: ${extra.join(", ")}` : ""}`,
            });
        }
      }
      if (name === "set") {
        for (const key of Object.keys(params as object)) {
          if (!Object.hasOwn(game.state, key))
            problems.push({ path: `${here}.${key}`, message: `'${key}' is not declared in state — declared: ${Object.keys(game.state).join(", ") || "none"}` });
        }
      }
      // A face beside a message names a sheet: known now, not when the line is first spoken.
      const face =
        (name === "say" || name === "ask") && typeof params === "object" && params !== null ? (params as { portrait?: { sheet: string } }).portrait : undefined;
      // (One worked out as it is said — `{…}` — is known only then.)
      if (face && !face.sheet.includes("{") && !game.assets?.sheets[face.sheet])
        problems.push({
          path: `${here}.portrait.sheet`,
          message: `unknown sheet '${face.sheet}' — sheets in assets: ${Object.keys(game.assets?.sheets ?? {}).join(", ") || "none declared"}`,
        });
      if (name === "sound" && typeof params === "string" && !game.sounds?.[params])
        problems.push({ path: here, message: `unknown sound '${params as string}' — sounds: ${Object.keys(game.sounds ?? {}).join(", ") || "none declared"}` });
      if (name === "spawn" && !game.archetypes[(params as { type: string }).type])
        problems.push({
          path: `${here}.type`,
          message: `unknown archetype '${(params as { type: string }).type}' — archetypes: ${Object.keys(game.archetypes).join(", ")}`,
        });
      if (name === "after" && !game.clock) problems.push({ path: here, message: '\'after\' needs a game with a clock: add "clock": { "ticksPerSecond": … }' });
      fields(def.schema, params, here, (kind, value, at) => {
        if (kind === "expr") checkExpr(value as string, at, inner);
        else if (kind === "template") checkTemplate(value as string, at, inner);
        else if (kind === "event") raised.push({ name: value as string, path: at });
        else checkActions(value as Action[], at, inner, [...outer, ...mine]);
      });
      if (name === "let") {
        for (const key of Object.keys(params as object)) {
          if (always.includes(key))
            problems.push({ path: `${here}.${key}`, message: `'let' names '${key}', which the state already has; give it another name` });
          // The mistake this catches: changing a value inside an `if` and expecting it changed after the `if`.
          else if (outer.includes(key))
            problems.push({
              path: `${here}.${key}`,
              message: `'let' names '${key}' again inside an 'if' or 'each': the new value ends with that list, and '${key}' is as before after it. Work it out in one 'let' with ?: instead, or give this one another name`,
            });
        }
        mine = [...mine, ...Object.keys(params as object)];
        names = [...names, ...Object.keys(params as object)];
      }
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
  game.outcomes.forEach((outcome, i) => {
    checkExpr(outcome.when, `outcomes.${i}.when`, []);
    checkTemplate(outcome.message, `outcomes.${i}.message`, []);
  });
  if (game.best !== undefined) checkExpr(game.best, "best", []);
  else if (game.bestIs !== undefined) problems.push({ path: "bestIs", message: "'bestIs' says which way 'best' is better: the game has no 'best'" });
  if (game.share !== undefined) checkTemplate(game.share, "share", []);
  game.levelChecks?.forEach((check, i) => checkExpr(check.check, `levelChecks.${i}.check`, []));
  game.hud?.forEach((item, i) => {
    checkExpr(item.value, `hud.${i}.value`, []);
    if (item.bar) checkExpr(item.bar.max, `hud.${i}.bar.max`, []);
    if (item.when !== undefined) checkExpr(item.when, `hud.${i}.when`, []);
  });
  for (const [name, pad] of Object.entries(game.controls.pads ?? {})) {
    if (pad.when !== undefined) checkExpr(pad.when, `controls.pads.${name}.when`, []);
  }
  for (const [name, button] of Object.entries(game.controls.buttons ?? {})) {
    checkTemplate(button.label, `controls.buttons.${name}.label`, []);
    if (button.when !== undefined) checkExpr(button.when, `controls.buttons.${name}.when`, []);
    if (button.enabled !== undefined) checkExpr(button.enabled, `controls.buttons.${name}.enabled`, []);
  }
  for (const [name, panel] of Object.entries(game.panels ?? {})) {
    const at = `panels.${name}`;
    const item = [panel.items.as ?? "it"];
    if (panel.title !== undefined) checkTemplate(panel.title, `${at}.title`, []);
    if (panel.when !== undefined) checkExpr(panel.when, `${at}.when`, []);
    checkExpr(panel.items.in, `${at}.items.in`, []);
    checkTemplate(panel.items.label, `${at}.items.label`, item);
    if (panel.items.enabled !== undefined) checkExpr(panel.items.enabled, `${at}.items.enabled`, item);
    for (const [key, src] of Object.entries(panel.items.with ?? {})) checkExpr(src, `${at}.items.with.${key}`, item);
    raised.push({ name: panel.items.emit, path: `${at}.items.emit` });
  }
  if (game.camera?.zoom !== undefined) checkExpr(game.camera.zoom, "camera.zoom", []);
  if (game.camera?.chase) {
    checkExpr(game.camera.chase.angle, "camera.chase.angle", ["it"]);
    if (game.camera.chase.when !== undefined) checkExpr(game.camera.chase.when, "camera.chase.when", []);
    if (game.camera.follow === undefined)
      problems.push({ path: "camera.chase", message: "a camera that chases needs `follow`: the archetype of the entity it stays behind" });
  }
  if (game.camera?.follow !== undefined && !game.archetypes[game.camera.follow])
    problems.push({ path: "camera.follow", message: `unknown archetype '${game.camera.follow}' — archetypes: ${Object.keys(game.archetypes).join(", ")}` });
  if (game.controls.drop?.on && !game.archetypes[game.controls.drop.on])
    problems.push({
      path: "controls.drop.on",
      message: `unknown archetype '${game.controls.drop.on}' — archetypes: ${Object.keys(game.archetypes).join(", ")}`,
    });
  if (typeof game.controls.look === "object" && game.controls.look.when !== undefined) checkExpr(game.controls.look.when, "controls.look.when", []);
  if (game.controls.drop?.when !== undefined) checkExpr(game.controls.drop.when, "controls.drop.when", ["it"]);
  if (game.controls.drop?.with !== undefined) checkExpr(game.controls.drop.with, "controls.drop.with", ["it"]);
  if (game.music !== undefined) checkExpr(game.music, "music", []);
  // A model's part may be there only `when` something holds of the entity shown.
  type Part = { when?: string | undefined; parts?: Part[] };
  const partsChecked = (parts: Part[], path: string): void =>
    parts.forEach((part, i) => {
      if (part.when !== undefined) checkExpr(part.when, `${path}.${i}.when`, ["it"]);
      if (part.parts) partsChecked(part.parts, `${path}.${i}.parts`);
    });
  for (const [name, model] of Object.entries(game.assets?.models ?? {})) partsChecked(model.parts as Part[], `assets.models.${name}.parts`);
  for (const [name, archetype] of Object.entries(game.archetypes)) {
    const view = archetype.view;
    if (view.text) checkExpr(view.text.value, `archetypes.${name}.view.text.value`, ["it"]);
    const looks = ["angle", "scale", "opacity", "flipX", "flipY"] as const;
    for (const key of looks) if (view[key] !== undefined) checkExpr(view[key], `archetypes.${name}.view.${key}`, ["it"]);
    if (view.bar) {
      checkExpr(view.bar.value, `archetypes.${name}.view.bar.value`, ["it"]);
      checkExpr(view.bar.max, `archetypes.${name}.view.bar.max`, ["it"]);
      if (view.bar.when !== undefined) checkExpr(view.bar.when, `archetypes.${name}.view.bar.when`, ["it"]);
    }
    view.states?.forEach((variant, i) => {
      checkExpr(variant.when, `archetypes.${name}.view.states.${i}.when`, ["it"]);
      for (const key of looks) if (variant[key] !== undefined) checkExpr(variant[key], `archetypes.${name}.view.states.${i}.${key}`, ["it"]);
      if (variant.text) checkExpr(variant.text.value, `archetypes.${name}.view.states.${i}.text.value`, ["it"]);
    });
  }

  // Events. A rule that waits for something nobody raises never runs, and an event nobody waits
  // for does nothing: both are a misspelt name far more often than they are meant.
  const given = ["start", ...(game.clock ? ["tick"] : []), ...INPUTS, ...[...kitEvents].filter(([, kit]) => kits.includes(kit)).map(([name]) => name)];
  const sources = new Set([...given, ...raised.map((event) => event.name)]);
  const waited = new Set(game.rules.map((rule) => rule.on));
  game.rules.forEach((rule, r) => {
    if (sources.has(rule.on)) return;
    const kit = kitEvents.get(rule.on);
    const why = kit
      ? outside(kit, `the event '${rule.on}'`)
      : rule.on === "tick"
        ? 'a \'tick\' comes only in a game with a clock: add "clock": { "ticksPerSecond": … }'
        : `nothing raises '${rule.on}' — events a rule can wait for here: ${[...sources].sort().join(", ")}`;
    problems.push({ path: `rules.${r}.on`, message: why });
  });
  for (const event of raised) {
    if (!waited.has(event.name))
      problems.push({
        path: event.path,
        message: `no rule waits for '${event.name}' — add a rule with "on": "${event.name}", or raise one of: ${[...waited].sort().join(", ") || "none"}`,
      });
  }
  return problems;
}
