// The engine: check a game, start a level, and turn an input into the next state. No rendering,
// no clock, no randomness of its own — the same inputs always give the same state.
import type { z } from "zod";
import "./core.ts";
import "./kits/grid.ts";
import "./kits/platform.ts";
import "./kits/physics.ts";
import { checkNames } from "./check.ts";
import { createEntity, items } from "./core.ts";
import { parse, truthy, walk } from "./expr.ts";
import { soundProblems } from "./sound.ts";
import { voiceProblems } from "./voice.ts";
import { evalExpr, fill, runActions, withScripted, type Ctx, type Frame, type Tuned } from "./registry.ts";
import { gameSchema, levelSchema, SOLIDS, type Game, type Level, type ModelPart, type Scene, type Texture, type View } from "./schema.ts";
import {
  cloneState,
  extent,
  MulmoGameScriptError,
  isEntity,
  posOf,
  randomInt,
  type Entity,
  type GameEvent,
  type GameState,
  type Pop,
  type Problem,
} from "./types.ts";

/** How large a state may be, as JSON: what a script keeps in lists and texts is bounded as a whole, not only piece by piece. */
const MAX_STATE = 4_000_000;

/** The most items a panel shows. */
const MAX_PANEL_ITEMS = 24;

/** How many actions one input may run before it is stopped as runaway. */
const ACTION_BUDGET = 20000;

function problemsOf(error: z.ZodError): Problem[] {
  return error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message }));
}

/** The most shapes all of a game's drawn pictures have together. */
export const MOST_DRAWN_IN_ALL = 4000;
/** The most pixels all of a game's drawn sheets cover together: what one picture of 4096 × 4096 does. */
export const MOST_DRAWN_AREA = 4096 * 4096;

/** Checks a game document and returns it typed. Throws a MulmoGameScriptError listing every problem. */
export function loadGame(doc: unknown): Game {
  // The script's own functions are named before parsing, so that calls to them are not taken for mistakes.
  const declared = typeof doc === "object" && doc !== null ? (doc as { functions?: unknown }).functions : undefined;
  const parsed = withScripted(typeof declared === "object" && declared !== null ? Object.keys(declared) : [], () => gameSchema.safeParse(doc));
  if (!parsed.success) throw new MulmoGameScriptError("The game document is not valid MulmoGameScript.", problemsOf(parsed.error));
  const game = parsed.data;
  const problems: Problem[] = [];
  const types = Object.keys(game.archetypes);
  const knownType = (name: string, path: string) => {
    if (!game.archetypes[name]) problems.push({ path, message: `unknown archetype '${name}' — archetypes: ${types.join(", ")}` });
  };
  for (const [char, entry] of Object.entries(game.legend)) {
    for (const item of Array.isArray(entry) ? entry : [entry]) knownType(typeof item === "string" ? item : item.type, `legend.${char}`);
  }
  const sheets = Object.keys(game.assets?.sheets ?? {});
  for (const [name, archetype] of Object.entries(game.archetypes)) {
    const sprites = [
      { sprite: archetype.view.sprite, path: `archetypes.${name}.view.sprite` },
      ...(archetype.view.states ?? []).map((variant, i) => ({ sprite: variant.sprite, path: `archetypes.${name}.view.states.${i}.sprite` })),
    ];
    for (const { sprite, path } of sprites) {
      if (!sprite) continue;
      if (!game.assets?.sheets[sprite.sheet])
        problems.push({ path: `${path}.sheet`, message: `unknown sheet '${sprite.sheet}' — sheets in assets: ${sheets.join(", ") || "none declared"}` });
      // A sheet the script draws has as many cells as it lists: a frame past them would show nothing.
      const drawn = game.assets?.sheets[sprite.sheet];
      if (drawn && "draw" in drawn) {
        const lists = typeof sprite.frames === "object" && !Array.isArray(sprite.frames) ? Object.values(sprite.frames) : [sprite.frames];
        const past = lists.flat().filter((frame) => frame >= drawn.draw.length);
        if (past.length > 0)
          problems.push({
            path: `${path}.frames`,
            message: `frame ${past[0]} is not drawn: sheet '${sprite.sheet}' draws ${drawn.draw.length} (frames 0 to ${drawn.draw.length - 1})`,
          });
      }
      const chosen = typeof sprite.frames === "object" && !Array.isArray(sprite.frames);
      if (chosen && !sprite.by)
        problems.push({ path: `${path}.by`, message: 'frames listed by name need \'by\': the component whose value picks one, e.g. "by": "facing"' });
      if (!chosen && sprite.by)
        problems.push({
          path: `${path}.frames`,
          message: `with 'by', frames must be listed by the values of '${sprite.by}', e.g. { "down": [0, 1], "left": [2, 3] }`,
        });
    }
  }
  // What a script draws is bounded in all, as everything of a script is.
  const shapesDrawn = Object.values(game.assets?.sheets ?? {}).reduce(
    (sum, sheet) => sum + ("draw" in sheet ? sheet.draw.reduce((n, cell) => n + cell.length, 0) : 0),
    0,
  );
  if (shapesDrawn > MOST_DRAWN_IN_ALL)
    problems.push({ path: "assets.sheets", message: `${shapesDrawn} shapes are drawn in all: at most ${MOST_DRAWN_IN_ALL}. Draw simpler pictures, or fewer.` });
  // Every drawn sheet is painted when the game is shown, used or not: all of them together are bounded too.
  const pixelsDrawn = Object.values(game.assets?.sheets ?? {}).reduce((sum, sheet) => {
    if (!("draw" in sheet)) return sum;
    const [w, h] = typeof sheet.cell === "number" ? [sheet.cell, sheet.cell] : sheet.cell;
    const columns = Math.ceil(Math.sqrt(sheet.draw.length));
    return sum + columns * w * Math.ceil(sheet.draw.length / columns) * h;
  }, 0);
  if (pixelsDrawn > MOST_DRAWN_AREA)
    problems.push({
      path: "assets.sheets",
      message: `the drawn sheets are ${pixelsDrawn} pixels in all: at most ${MOST_DRAWN_AREA} (one picture of 4096 × 4096). Use smaller cells, or fewer.`,
    });
  // Pictures laid on shapes and models drawn in their place: each names something `assets` must hold.
  const models = Object.keys(game.assets?.models ?? {});
  const knownTexture = (texture: { sheet: string } | undefined, path: string) => {
    if (texture && !game.assets?.sheets[texture.sheet])
      problems.push({ path: `${path}.sheet`, message: `unknown sheet '${texture.sheet}' — sheets in assets: ${sheets.join(", ") || "none declared"}` });
  };
  const knownModel = (model: string | undefined, path: string) => {
    if (model !== undefined && !game.assets?.models?.[model])
      problems.push({ path, message: `unknown model '${model}' — models in assets: ${models.join(", ") || "none declared"}` });
  };
  for (const [name, archetype] of Object.entries(game.archetypes)) {
    const at = `archetypes.${name}.view`;
    knownTexture(archetype.view.texture, `${at}.texture`);
    knownTexture(archetype.view.inner?.texture, `${at}.inner.texture`);
    knownModel(archetype.view.model, `${at}.model`);
    (archetype.view.states ?? []).forEach((variant, i) => {
      knownTexture(variant.texture, `${at}.states.${i}.texture`);
      knownTexture(variant.inner?.texture, `${at}.states.${i}.inner.texture`);
      knownModel(variant.model, `${at}.states.${i}.model`);
    });
  }
  // A model's parts may be groups of parts: every picture in it is looked up, and the whole of it is counted.
  const MOST_PARTS = 64;
  const MOST_DEEP = 4;
  for (const [name, model] of Object.entries(game.assets?.models ?? {})) {
    let solids = 0;
    const walk = (parts: ModelPart[], path: string, deep: number): void =>
      parts.forEach((part, i) => {
        if (!("parts" in part)) {
          solids++;
          return knownTexture(part.texture, `${path}.${i}.texture`);
        }
        if (deep >= MOST_DEEP)
          problems.push({ path: `${path}.${i}.parts`, message: `groups lie at most ${MOST_DEEP} deep: put these parts in the group above` });
        else walk(part.parts, `${path}.${i}.parts`, deep + 1);
      });
    walk(model.parts, `assets.models.${name}.parts`, 0);
    if (solids > MOST_PARTS)
      problems.push({
        path: `assets.models.${name}.parts`,
        message: `a model is at most ${MOST_PARTS} solid parts, groups counted through; this one has ${solids}`,
      });
  }
  knownTexture(game.theme?.ground, "theme.ground");
  // Sounds made by JingleScript are scores of its own: checked by it, and held to what a browser can make unaided.
  problems.push(...soundProblems(game.sounds));
  // What is spoken is YomiScript, read by its own parser, and cast from voices the synthesizer has.
  problems.push(...voiceProblems(game));
  // A board of the day is the play's seed chosen by the date: the game must deal from that seed — unless its days
  // are its levels as they are drawn, each in its turn.
  if (game.daily !== undefined && game.daily.levels !== "each" && game.daily.secret === undefined && game.random !== "fresh")
    problems.push({
      path: "daily",
      message:
        "a board of the day is dealt from the play's seed: the game needs `random: 'fresh'` (and a level that deals from it, such as one with `generate` and no `seed`) — or `daily: { levels: 'each' }`, where the day's board is one of the levels as they are drawn",
    });
  // A day held by the site: its secret is a text of the game's own data, put in a variable the game has.
  if (game.daily?.secret) {
    const { var: named, from } = game.daily.secret;
    const texts = (game.data as Record<string, unknown> | undefined)?.[from];
    if (typeof game.state?.[named] !== "string")
      problems.push({ path: "daily.secret.var", message: `\`${named}\` is not a text in \`state\`: the day's secret is put in a variable that holds a text` });
    if (!Array.isArray(texts) || texts.length === 0 || texts.some((text) => typeof text !== "string" || text === ""))
      problems.push({ path: "daily.secret.from", message: `\`data.${from}\` is not a list of texts: the day's secret is chosen from one` });
    if (game.daily.levels === "each") problems.push({ path: "daily.secret", message: "a day with a secret is one level (`level`), not `levels: 'each'`" });
    if (game.clock) problems.push({ path: "daily.secret", message: "a game with a clock cannot be held by the site: every tick would be sent to it" });
  }
  knownTexture(game.theme?.ceiling?.texture, "theme.ceiling.texture");
  if (game.theme?.fog && game.theme.fog.far <= game.theme.fog.near)
    problems.push({ path: "theme.fog.far", message: `'far' (${game.theme.fog.far}) must be further than 'near' (${game.theme.fog.near})` });
  if (game.controls.look && !game.clock)
    problems.push({ path: "controls.look", message: '\'look\' travels in the ticks of a clock (event.look): add "clock": { "ticksPerSecond": … }' });
  for (const which of ["button", "second"] as const) {
    const held = typeof game.controls.look === "object" ? game.controls.look[which] : undefined;
    if (held !== undefined && !game.controls.buttons?.[held])
      problems.push({
        path: `controls.look.${which}`,
        message: `unknown button '${held}' — buttons: ${Object.keys(game.controls.buttons ?? {}).join(", ") || "none declared"}`,
      });
  }
  if (typeof game.controls.pointer === "object" && game.controls.pointer.on) knownType(game.controls.pointer.on, "controls.pointer.on");
  if (game.controls.aim && !game.clock)
    problems.push({ path: "controls.aim", message: '\'aim\' travels in the ticks of a clock: add "clock": { "ticksPerSecond": … }' });
  if (game.controls.drag?.on) knownType(game.controls.drag.on, "controls.drag.on");
  const pads = Object.entries(game.controls.pads ?? {});
  if (pads.length > 0 && !game.clock)
    problems.push({ path: "controls.pads", message: 'pads travel in the ticks of a clock (event.dirs.<name>): add "clock": { "ticksPerSecond": … }' });
  pads.forEach(([pad, { keys }], i) => {
    const earlier = pads.slice(0, i).find(([, other]) => keys !== undefined && other.keys === keys);
    if (earlier)
      problems.push({ path: `controls.pads.${pad}.keys`, message: `the keys '${keys}' are the pad '${earlier[0]}' already — keys: arrows, wasd, ijkl` });
  });
  const bound = new Set<string>();
  for (const [button, { pad }] of Object.entries(game.controls.buttons ?? {})) {
    if (pad === undefined) continue;
    const path = `controls.buttons.${button}.pad`;
    if (!game.controls.pads?.[pad])
      problems.push({ path, message: `unknown pad '${pad}' — pads: ${pads.map(([known]) => known).join(", ") || "none declared"}` });
    else if (bound.has(pad))
      problems.push({ path, message: `the pad '${pad}' has a button already; one fits in the middle of its cross — give this one a 'place' instead` });
    bound.add(pad);
  }
  // The checker reads the actions' schemas again, which must know the script's own functions as the parse did.
  problems.push(...withScripted(Object.keys(game.functions ?? {}), () => checkNames(game)));
  if (problems.length > 0) throw new MulmoGameScriptError("The game document is not valid MulmoGameScript.", problems);
  return game;
}

/** Checks a level document against its game. */
export function loadLevel(game: Game, doc: unknown): Level {
  const parsed = levelSchema.safeParse(doc);
  if (!parsed.success) throw new MulmoGameScriptError("The level document is not valid.", problemsOf(parsed.error));
  const level = parsed.data;
  const problems: Problem[] = [];
  if (level.game !== game.id) problems.push({ path: "game", message: `this level is for '${level.game}', not '${game.id}'` });
  const legend = Object.keys(game.legend);
  const allowed = (char: string) => char === " " || Object.hasOwn(game.legend, char);
  const parts = level.maps
    ? Object.entries(level.maps).map(([name, part]) => ({ path: `maps.${name}.`, ...part }))
    : [
        {
          path: "",
          map: level.map ?? (level.board ? Array.from({ length: level.board.height }, () => " ".repeat(level.board!.width)) : []),
          things: level.things,
        },
      ];
  // A place's own looks name pictures the game has, and its mist ends further off than it begins.
  const sceneChecked = (scene: Scene | undefined, path: string): void => {
    const sheets = Object.keys(game.assets?.sheets ?? {});
    for (const [key, texture] of [
      ["ground", scene?.ground],
      ["ceiling.texture", scene?.ceiling?.texture],
    ] as const)
      if (texture && !game.assets?.sheets[texture.sheet])
        problems.push({
          path: `${path}.${key}.sheet`,
          message: `unknown sheet '${texture.sheet}' — sheets in assets: ${sheets.join(", ") || "none declared"}`,
        });
    if (scene?.fog && scene.fog.far <= scene.fog.near)
      problems.push({ path: `${path}.fog.far`, message: `'far' (${scene.fog.far}) must be further than 'near' (${scene.fog.near})` });
  };
  sceneChecked(level.scene, "scene");
  for (const [name, part] of Object.entries(level.maps ?? {})) sceneChecked(part.scene, `maps.${name}.scene`);
  for (const part of parts) {
    part.map.forEach((row, y) => {
      [...row].forEach((char, x) => {
        if (!allowed(char))
          problems.push({ path: `${part.path}map.${y}`, message: `'${char}' (column ${x + 1}) is not in the game's legend — legend: ${legend.join(" ")}` });
      });
    });
    const width = Math.max(0, ...part.map.map((row) => [...row].length));
    part.things?.forEach((thing, i) => {
      const at = `${part.path}things.${i}`;
      if (!game.archetypes[thing.type])
        problems.push({ path: `${at}.type`, message: `unknown archetype '${thing.type}' — archetypes: ${Object.keys(game.archetypes).join(", ")}` });
      if (!level.generate && (thing.at[0] >= width || thing.at[1] >= part.map.length)) {
        problems.push({ path: `${at}.at`, message: `${thing.at[0]},${thing.at[1]} is outside the map (${width} × ${part.map.length})` });
      }
    });
  }
  for (const char of level.generate?.symbols ?? "") {
    if (!allowed(char)) problems.push({ path: "generate.symbols", message: `'${char}' is not in the game's legend — legend: ${legend.join(" ")}` });
  }
  for (const name of Object.keys(level.vars ?? {})) {
    if (!Object.hasOwn(game.state, name))
      problems.push({
        path: `vars.${name}`,
        message: `'${name}' is not declared in the game's state — declared: ${Object.keys(game.state).join(", ") || "none"}`,
      });
  }
  if (problems.length > 0) throw new MulmoGameScriptError("The level document is not valid.", problems);
  return level;
}

/**
 * A copy of what a timer carries, for the state it runs out in: an entity is the one with that id
 * now, or — when it is gone — a copy that `alive()` says no to. Nothing of an earlier state is shared.
 */
function rebind(value: unknown, state: GameState): unknown {
  if (isEntity(value)) return state.entities.find((e) => e.id === value.id) ?? JSON.parse(JSON.stringify(value));
  if (Array.isArray(value)) return value.map((item) => rebind(item, state));
  if (typeof value === "object" && value !== null) return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, rebind(inner, state)]));
  return value;
}

function hashSeed(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h | 0;
}

function newCtx(game: Game, state: GameState, frames = false): Ctx {
  return {
    game,
    state,
    queue: [],
    sounds: [],
    tuned: [],
    toasts: [],
    pops: [],
    shake: 0,
    flow: null,
    warped: [],
    frames: frames ? [] : null,
    framedSounds: 0,
    budget: ACTION_BUDGET,
    depth: 0,
    request: null,
    evaluating: 0,
    index: null,
  };
}

/**
 * For working out what is shown (a view, the HUD, the music): the state is looked at, never
 * changed. An expression that draws a random number draws it from a copy, so that looking at a
 * state cannot change how the play goes on.
 */
function viewCtx(game: Game, state: GameState): Ctx {
  return newCtx(game, { ...state });
}

function drain(ctx: Ctx): void {
  for (let event = ctx.queue.shift(); event && !ctx.request; event = ctx.queue.shift()) {
    for (const rule of ctx.game.rules) {
      if (rule.on !== event.type) continue;
      const scope: Record<string, unknown> = { event };
      for (const [name, src] of Object.entries(rule.let ?? {})) scope[name] = evalExpr(ctx, src, scope);
      if (rule.when !== undefined && !truthy(evalExpr(ctx, rule.when, scope))) continue;
      runActions(ctx, rule.do, scope);
      // A `return` in a rule ends that rule.
      ctx.flow = null;
      if (ctx.request) return;
    }
  }
}

function settleOutcome(ctx: Ctx): void {
  // The last message is read before the level ends.
  if (ctx.state.messages.length > 0) return;
  for (const outcome of ctx.game.outcomes) {
    if (truthy(evalExpr(ctx, outcome.when, {}))) {
      ctx.state.outcome = { result: outcome.result, message: fill(ctx, outcome.message, {}) };
      return;
    }
  }
}

/**
 * Builds the starting state of a level, runs the `start` rules, and applies the game's level checks.
 * `seed` is for a game with `random: 'fresh'`: the shell picks it and keeps it with the inputs, so the play can be run again.
 */
export function startLevel(game: Game, level: Level, options: { seed?: number } = {}): GameState {
  const state: GameState = {
    vars: { ...game.state, ...level.vars },
    entities: [],
    nextId: 1,
    width: 0,
    height: 0,
    rng: level.seed ?? options.seed ?? hashSeed(`${game.id}/${level.title}`),
    outcome: null,
    map: "main",
    stash: {},
    messages: [],
  };
  let rows = level.map ?? (level.board ? Array.from({ length: level.board.height }, () => " ".repeat(level.board!.width)) : []);
  if (level.generate) {
    const generator = { ...state, rng: level.generate.seed ?? state.rng };
    const symbols = [...level.generate.symbols];
    rows = Array.from({ length: level.generate.height }, () =>
      Array.from({ length: level.generate!.width }, () => symbols[randomInt(generator, symbols.length)]!).join(""),
    );
  }
  // Builds one map into state.entities and returns its size; ids keep counting across maps.
  const build = (map: string[], things: Level["things"]) => {
    state.entities = [];
    map.forEach((row, y) => {
      [...row].forEach((char, x) => {
        const entry = game.legend[char];
        if (entry === undefined) return;
        for (const item of Array.isArray(entry) ? entry : [entry]) {
          if (typeof item === "string") createEntity(game, state, item, { x, y });
          else createEntity(game, state, item.type, { x, y }, item.with);
        }
      });
    });
    for (const thing of things ?? []) createEntity(game, state, thing.type, { x: thing.at[0], y: thing.at[1] }, thing.with);
    return { entities: state.entities, width: Math.max(...map.map((row) => [...row].length)), height: map.length };
  };
  if (level.maps) {
    for (const [name, part] of Object.entries(level.maps)) state.stash[name] = build(part.map, part.things);
    state.map = level.start!;
  } else state.stash.main = build(rows, level.things);
  const first = state.stash[state.map]!;
  state.stash = Object.fromEntries(Object.entries(state.stash).filter(([name]) => name !== state.map));
  state.entities = first.entities;
  state.width = first.width;
  state.height = first.height;
  const ctx = newCtx(game, state);
  ctx.queue.push({ type: "start" });
  drain(ctx);
  const failed = (game.levelChecks ?? []).filter((c) => !truthy(evalExpr(ctx, c.check, {}))).map((c, i) => ({ path: `levelChecks.${i}`, message: c.message }));
  if (failed.length > 0) throw new MulmoGameScriptError(`The level "${level.title}" does not satisfy the game's level checks.`, failed);
  settleOutcome(ctx);
  return state;
}

export type DispatchResult = {
  state: GameState;
  /** False when the input did nothing; `state` is then the state passed in. */
  changed: boolean;
  /** Names of sounds to play, in order. */
  sounds: string[];
  /** Those of them played other than as written (`sound` with `pitch` or `gain`), each by its place in `sounds`. Absent when none. */
  tuned?: Tuned[];
  /** Notices to show for a moment (`toast`), in order. */
  toasts: string[];
  /** Words to show for a moment at places of the map (`pop`), in order. */
  pops: Pop[];
  /** How hard the picture is to be shaken (`shake`), from 0 (not at all) to 1. */
  shake: number;
  /** Ids of entities that jumped to a new place instead of moving there; a renderer should not glide them. */
  warped: number[];
  /**
   * With `{ frames: true }`: the visible steps of this input in order, ending with the final
   * state. Each carries the sounds that belong to it. Empty when nothing changed.
   */
  frames: Frame[];
  /** A rule asked for this; the session carries it out. */
  request: "undo" | "restart" | null;
  /** Set when a rule failed at run time; the state is left as it was. */
  error?: string;
};

const tunedOf = (ctx: Ctx): { tuned?: Tuned[] } => (ctx.tuned.length > 0 ? { tuned: ctx.tuned } : {});

const ALWAYS = new Set(["input.undo", "input.restart"]);
const DIRECTIONS = ["up", "down", "left", "right"];
/** What an input that does nothing gives back: the state it was given. */
const idle = (state: GameState): DispatchResult => ({
  state,
  changed: false,
  sounds: [],
  toasts: [],
  pops: [],
  shake: 0,
  warped: [],
  frames: [],
  request: null,
});

/** Applies one input. Pure: the state passed in is never modified. */
export function dispatch(game: Game, state: GameState, input: GameEvent, options: { frames?: boolean } = {}): DispatchResult {
  if (state.outcome && !ALWAYS.has(input.type)) return idle(state);
  const ctx = newCtx(game, cloneState(state), options.frames);
  try {
    // Whether the input counts now is worked out by the script's own expressions, which can fail like any other.
    if (!accept(ctx, game, state, input)) return idle(state);
    drain(ctx);
    // A game that offers starting again and has no rule of its own for it starts again: the button is never dead.
    if (input.type === "input.restart" && !ctx.request && game.controls.restart && !game.rules.some((rule) => rule.on === "input.restart"))
      ctx.request = "restart";
    if (ctx.request) return { ...idle(state), sounds: ctx.sounds, ...tunedOf(ctx), request: ctx.request };
    settleOutcome(ctx);
  } catch (error) {
    if (error instanceof MulmoGameScriptError) return { ...idle(state), error: error.message };
    throw error;
  }
  return finish(ctx, state);
}

/** Puts what an input raises on the queue; false when the input does not count now. */
function accept(ctx: Ctx, game: Game, state: GameState, input: GameEvent): boolean {
  // While a message is showing, the only input that counts is the answer to it.
  const message = ctx.state.messages[0];
  if (message && !ALWAYS.has(input.type)) {
    const chosen = input.type === "input.choose" && typeof input.index === "number" ? message.choices?.[input.index] : undefined;
    if (!(chosen || (input.type === "input.confirm" && !message.choices))) return false;
    ctx.state.messages.shift();
    if (chosen) ctx.queue.push({ ...chosen.with, type: chosen.event });
    else if (message.event) ctx.queue.push({ type: message.event });
  } else if (input.type === "input.button" || input.type === "input.release") {
    // A button that is not there now cannot be pressed, and neither can one that is shown but not enabled.
    const button = game.controls.buttons?.[String(input.name)];
    if (button?.when !== undefined && !truthy(evalExpr(viewCtx(game, state), button.when, {}))) return false;
    if (button?.pad !== undefined && !padsOf(game, state).includes(button.pad)) return false;
    if (button?.enabled !== undefined && !truthy(evalExpr(viewCtx(game, state), button.enabled, {}))) return false;
    ctx.queue.push(input);
  } else if (input.type === "input.pick") {
    // An item of a panel: the event it raises is the panel's, with what this item carries.
    const item = panelsOf(game, state).find((panel) => panel.name === input.panel)?.items[Number(input.index)];
    if (!item || item.disabled) return false;
    // What it carries was worked out on the state given; an entity among it must be the one in the state being changed.
    ctx.queue.push({ ...(rebind(item.with, ctx.state) as Record<string, unknown>), type: item.event });
  } else {
    // Every pad has its direction in a tick, null for none: a rule reads event.dirs.<name> whatever was sent,
    // and a pad that is not there now steers nothing.
    // Each is set right by itself, whatever else the tick carries: a game may have pads and a look at once.
    const pads = input.type === "tick" ? game.controls.pads : undefined;
    let sound = input;
    if (pads) {
      const sent = typeof input.dirs === "object" && input.dirs !== null ? (input.dirs as Record<string, unknown>) : {};
      const there = padsOf(game, state);
      const dirs = Object.keys(pads).map((pad) => [pad, there.includes(pad) && DIRECTIONS.includes(String(sent[pad])) ? sent[pad] : null]);
      sound = { ...sound, dirs: Object.fromEntries(dirs) };
    }
    // How far the player turned is always a number in a tick, and never more than half a turn: a rule adds it as it is.
    // And nothing at all while the game says nobody looks round (a map is open).
    if (input.type === "tick" && game.controls.look) sound = { ...sound, look: lookingOf(game, state) ? numberOr(input.look, 0, -3.2, 3.2) : 0 };
    ctx.queue.push(sound);
    // A tick is when time passes: timers that run out raise their events after the tick's own rules.
    if (input.type === "tick" && ctx.state.timers) {
      const waiting: typeof ctx.state.timers = [];
      for (const timer of ctx.state.timers) {
        if (timer.left > 1) waiting.push({ ...timer, left: timer.left - 1 });
        else {
          ctx.queue.push({ ...(rebind(timer.with ?? {}, ctx.state) as Record<string, unknown>), type: timer.event });
          if (timer.every) waiting.push({ ...timer, left: timer.every });
        }
      }
      if (waiting.length > 0) ctx.state.timers = waiting;
      else delete ctx.state.timers;
    }
  }
  return true;
}

/**
 * A state written out, to tell whether an input changed anything and how large the state has grown.
 * States are never changed once dispatch has returned them, so what was written is kept: the state one
 * input ends with is the state the next begins with, and is written once. The maps waiting in `stash`
 * are shared between states and are most of a large game, so each is written once for all of them.
 */
type Written = { text: string; stash: string[]; size: number };
const writtenStates = new WeakMap<GameState, Written>();
const writtenMaps = new WeakMap<object, string>();
function written(state: GameState): Written {
  let made = writtenStates.get(state);
  if (!made) {
    const stash = Object.entries(state.stash).map(([name, map]) => {
      let text = writtenMaps.get(map);
      if (text === undefined) writtenMaps.set(map, (text = JSON.stringify(map)));
      return `${JSON.stringify(name)}:${text}`;
    });
    const text = JSON.stringify({ ...state, stash: undefined });
    made = { text, stash, size: text.length + stash.reduce((total, map) => total + map.length, 0) };
    writtenStates.set(state, made);
  }
  return made;
}

/** What dispatch gives back once the rules have run. */
function finish(ctx: Ctx, state: GameState): DispatchResult {
  const after = written(ctx.state);
  if (after.size > MAX_STATE)
    return { ...idle(state), error: `the state grew past ${MAX_STATE} characters; a rule is probably adding to a list or a text without end` };
  const before = written(state);
  const changed = after.text !== before.text || after.stash.length !== before.stash.length || after.stash.some((map, i) => map !== before.stash[i]);
  if (!changed) return { ...idle(state), sounds: ctx.sounds, ...tunedOf(ctx), toasts: ctx.toasts, pops: ctx.pops, shake: ctx.shake };
  // The last step and the final state usually differ only in variables and the outcome: show them together.
  const frames = ctx.frames ?? [];
  const rest = ctx.sounds.slice(ctx.framedSounds);
  const last = frames.at(-1);
  if (last && JSON.stringify(last.state.entities) === JSON.stringify(ctx.state.entities))
    frames[frames.length - 1] = { state: ctx.state, sounds: [...last.sounds, ...rest] };
  else {
    last?.sounds.push(...rest);
    frames.push({ state: ctx.state, sounds: last ? [] : rest });
  }
  return {
    state: ctx.state,
    changed,
    sounds: ctx.sounds,
    ...tunedOf(ctx),
    toasts: ctx.toasts,
    pops: ctx.pops,
    shake: ctx.shake,
    warped: ctx.warped,
    frames: ctx.frames ? frames : [],
    request: null,
  };
}

export type ResolvedSprite = { sheet: string; frames: number[]; fps: number; animate: "always" | "moving" };
export type ResolvedView = {
  shape: View["shape"];
  color: string;
  size: number;
  layer: number;
  /** How far a solid shape reaches across and up, in cells; a flat one has no height. */
  width: number;
  height: number;
  inner?: { shape: View["shape"]; color: string; size: number; width: number; height: number; texture?: Texture };
  sprite?: ResolvedSprite;
  /** A picture laid on the shape in place of its colour. */
  texture?: Texture;
  /** The model of `assets.models` drawn in place of the shape where the camera sees depth. */
  model?: string;
  /** Parts of it that are not there now, each by its place in the lists of parts ("0", "2.1"). */
  hidden?: string[];
  /** For an entity that covers more than its own cell (component `cells`): how many, across and down. */
  cells?: { w: number; h: number };
  /** Words or a number drawn on top; `size` is the height of the letters in cells. */
  text?: { value: string; color: string; size: number };
  /** How far from its cell it is drawn, in cells, and how much nearer the viewer. */
  lift?: { x: number; y: number; z: number };
  /** Turned clockwise by so many radians; 0 as drawn. */
  angle: number;
  /** So many times its size. */
  scale: number;
  /** 1 solid, 0 unseen. */
  opacity: number;
  flipX: boolean;
  flipY: boolean;
  /** Seconds over which what was drawn gives place to this. */
  fade?: number;
  /** A gauge over it: how full, from 0 to 1. */
  bar?: { fraction: number; color: string; back: string };
  /** Drawn standing up when the camera is tilted. */
  stand: boolean;
};

/** A number an expression of a view gave, or what to use when it gave something else. */
const numberOr = (value: unknown, otherwise: number, least: number, most: number): number =>
  typeof value === "number" && Number.isFinite(value) ? Math.max(least, Math.min(most, value)) : otherwise;

/**
 * How the camera looks at this state: `zoom` worked out, from a quarter to four times; and, for a camera
 * that chases, the way it looks (`heading`, in radians) — absent while there is nothing to follow.
 * `above: true` while a chasing camera's `when` does not hold: the map is then seen from above.
 */
export function cameraOf(game: Game, state: GameState): { zoom: number; heading?: number; above?: true } {
  const { zoom, chase, follow } = game.camera ?? {};
  const ctx = viewCtx(game, state);
  const followed = chase && follow ? state.entities.find((entity) => entity.type === follow) : undefined;
  return {
    zoom: zoom === undefined ? 1 : numberOr(evalExpr(ctx, zoom, {}), 1, 0.25, 4),
    ...(chase && followed ? { heading: numberOr(evalExpr(ctx, chase.angle, { it: followed }), 0, -1e6, 1e6) } : {}),
    ...(chase?.when !== undefined && !truthy(evalExpr(ctx, chase.when, {})) ? { above: true as const } : {}),
  };
}

/** The frames an entity shows now. A value of `by` that the sprite does not list falls back to the first listed. */
function resolveSprite(sprite: NonNullable<View["sprite"]>, entity: Entity): ResolvedSprite {
  const listed = sprite.frames;
  const picked = typeof listed === "object" && !Array.isArray(listed) ? (listed[String(entity.c[sprite.by ?? ""])] ?? Object.values(listed)[0] ?? 0) : listed;
  return { sheet: sprite.sheet, frames: typeof picked === "number" ? [picked] : picked, fps: sprite.fps ?? 4, animate: sprite.animate ?? "always" };
}

function resolveColor(color: View["color"], entity: Entity): string {
  if (typeof color === "string") return color;
  return color.map[String(entity.c[color.by])] ?? color.default ?? "#ff00ff";
}

/** How an entity looks right now: its archetype's view with the `states` that currently hold. */
export function resolveView(game: Game, state: GameState, entity: Entity): ResolvedView {
  const view = game.archetypes[entity.type]!.view;
  let { shape, color, size, width, height, inner, sprite, texture, model, text, angle, scale, opacity, flipX, flipY } = view;
  const ctx = viewCtx(game, state);
  if (view.states) {
    for (const variant of view.states) {
      if (!truthy(evalExpr(ctx, variant.when, { it: entity }))) continue;
      shape = variant.shape ?? shape;
      color = variant.color ?? color;
      size = variant.size ?? size;
      width = variant.width ?? width;
      height = variant.height ?? height;
      inner = variant.inner ?? inner;
      sprite = variant.sprite ?? sprite;
      texture = variant.texture ?? texture;
      model = variant.model ?? model;
      text = variant.text ?? text;
      angle = variant.angle ?? angle;
      scale = variant.scale ?? scale;
      opacity = variant.opacity ?? opacity;
      flipX = variant.flipX ?? flipX;
      flipY = variant.flipY ?? flipY;
    }
  }
  const worked = (src: string | undefined): unknown => (src === undefined ? undefined : evalExpr(ctx, src, { it: entity }));
  const bar = view.bar && (view.bar.when === undefined || truthy(worked(view.bar.when))) ? view.bar : undefined;
  const full = bar ? numberOr(worked(bar.max), 0, 0, Infinity) : 0;
  const written = text ? evalExpr(ctx, text.value, { it: entity }) : null;
  const words = written === null || written === undefined || written === false ? "" : String(written);
  // The parts of the model that are not there now (their `when` fails), each by its place in the lists: "0", "2.1".
  const hiddenOf = (name: string): { hidden?: string[] } => {
    const hidden: string[] = [];
    const walk = (parts: ModelPart[], path: string): void =>
      parts.forEach((part, i) => {
        const here = `${path}${i}`;
        if (part.when !== undefined && !truthy(evalExpr(ctx, part.when, { it: entity }))) hidden.push(here);
        else if ("parts" in part) walk(part.parts, `${here}.`);
      });
    walk(game.assets?.models?.[name]?.parts ?? [], "");
    return hidden.length > 0 ? { hidden } : {};
  };
  const across = size ?? 0.9;
  const within = inner?.size ?? 0.4;
  return {
    shape,
    color: resolveColor(color, entity),
    size: across,
    width: width ?? across,
    height: SOLIDS.includes(shape) ? (height ?? across) : 0,
    layer: view.layer ?? 1,
    ...(inner
      ? {
          inner: {
            shape: inner.shape,
            color: resolveColor(inner.color, entity),
            size: within,
            width: inner.width ?? within,
            height: SOLIDS.includes(inner.shape) ? (inner.height ?? within) : 0,
            ...(inner.texture ? { texture: inner.texture } : {}),
          },
        }
      : {}),
    ...(sprite ? { sprite: resolveSprite(sprite, entity) } : {}),
    ...(texture ? { texture } : {}),
    ...(model !== undefined ? { model, ...hiddenOf(model) } : {}),
    ...(extent(entity) ? { cells: extent(entity)! } : {}),
    ...(text && words !== "" ? { text: { value: words.slice(0, 24), color: text.color ?? "#ffffff", size: text.size ?? 0.45 } } : {}),
    angle: numberOr(worked(angle), 0, -1e6, 1e6),
    scale: numberOr(worked(scale), 1, 0, 16),
    opacity: numberOr(worked(opacity), 1, 0, 1),
    flipX: truthy(worked(flipX)),
    flipY: truthy(worked(flipY)),
    stand: view.stand === true,
    ...(view.fade ? { fade: view.fade } : {}),
    ...(bar
      ? { bar: { fraction: full > 0 ? numberOr(worked(bar.value), 0, 0, full) / full : 0, color: bar.color ?? "#9ece6a", back: bar.back ?? "#1a1b26" } }
      : {}),
    ...(view.lift && typeof entity.c[view.lift.by] === "number"
      ? {
          lift: {
            x: view.lift.dx * (entity.c[view.lift.by] as number),
            y: view.lift.dy * (entity.c[view.lift.by] as number),
            z: entity.c[view.lift.by] as number,
          },
        }
      : {}),
  };
}

/** The name of the sound to play behind the game now, or null: the game's `music`, worked out for this state. */
export function musicOf(game: Game, state: GameState): string | null {
  if (game.music === undefined) return null;
  const name = evalExpr(viewCtx(game, state), game.music, {});
  return typeof name === "string" && game.sounds?.[name] ? name : null;
}

export type Place = NonNullable<NonNullable<Game["hud"]>[number]["place"]>;
export type HudItem = {
  label: string;
  value: string;
  /** A gauge: how full, from 0 to 1, and its colour. */
  bar?: { fraction: number; color: string };
  /** Over the picture at that edge or corner; absent, in the bar above it. */
  place?: Place;
  /** How large it is written; absent, as the shell usually writes one. */
  size?: "small" | "medium" | "large";
  /** The colour of the value, when the game gave it one. */
  color?: string;
  /** Written upside down, for a player at the far side of the screen. */
  turned?: true;
};

/**
 * The number this play is measured by now (the game's `best`), or null when the game keeps none — and, where the
 * lowest is best, when the play ended any other way than won.
 */
export function bestOf(game: Game, state: GameState): number | null {
  if (game.best === undefined) return null;
  if (unmeasured(game, state)) return null;
  const value = evalExpr(viewCtx(game, state), game.best, {});
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** Whether one measure of a play is better than another, the way this game counts (`bestIs`). */
export function betters(game: Game, one: number, other: number): boolean {
  return game.bestIs === "lowest" ? one < other : one > other;
}

/** Where the lowest is best, a play that ended any other way than won is not measured, and nothing is said of it. */
const unmeasured = (game: Game, state: GameState): boolean => game.bestIs === "lowest" && state.outcome !== null && state.outcome.result !== "win";

/**
 * What a player hands on of this play (the game's `share`, filled from the state), or null when the game has none —
 * and when the play is one that is not measured ("solved in 3 moves" is not said of a puzzle given up).
 */
export function shareOf(game: Game, state: GameState): string | null {
  return game.share === undefined || unmeasured(game, state) ? null : fill(viewCtx(game, state), game.share, {});
}

/** The HUD read-outs that are there now, with their current values. */
export function hudValues(game: Game, state: GameState): HudItem[] {
  const ctx = viewCtx(game, state);
  return (game.hud ?? [])
    .filter((item) => item.when === undefined || truthy(evalExpr(ctx, item.when, {})))
    .map((item) => {
      const value = evalExpr(ctx, item.value, {});
      const max = item.bar ? evalExpr(ctx, item.bar.max, {}) : null;
      const fraction = typeof value === "number" && typeof max === "number" && max > 0 ? Math.max(0, Math.min(1, value / max)) : 0;
      return {
        label: item.label,
        value: String(value),
        ...(item.bar ? { bar: { fraction, color: item.bar.color ?? "#7aa2f7" } } : {}),
        ...(item.place ? { place: item.place } : {}),
        ...(item.size ? { size: item.size } : {}),
        ...(item.color ? { color: item.color } : {}),
        ...(item.turned ? { turned: true as const } : {}),
      };
    });
}

/** The names of the pads (`controls.pads`) that are there now: those without a `when`, and those whose `when` holds. */
/** What the place the state is in looks like, where the level says other than the game's theme: the level's `scene`, and its map's on top. */
export function sceneOf(level: Level, state: GameState): Scene | undefined {
  const [whole, here] = [level.scene, level.maps?.[state.map]?.scene];
  return whole || here ? { ...whole, ...here } : undefined;
}

/** Whether the player looks round now (`controls.look`, and its `when` holds): the shell then keeps the mouse for turning. */
export function lookingOf(game: Game, state: GameState): boolean {
  const { look } = game.controls;
  if (look === undefined) return false;
  return look === true || look.when === undefined || truthy(evalExpr(viewCtx(game, state), look.when, {}));
}

export function padsOf(game: Game, state: GameState): string[] {
  const ctx = viewCtx(game, state);
  return Object.entries(game.controls.pads ?? {})
    .filter(([, pad]) => pad.when === undefined || truthy(evalExpr(ctx, pad.when, {})))
    .map(([name]) => name);
}

export type ShownButton = {
  name: string;
  label: string;
  keys: string[];
  release: boolean;
  /** There while its `enabled` does not hold: drawn dimmed, and a press does nothing. */
  disabled?: true;
  place?: Place;
  size?: "small" | "medium" | "large";
};

/** The game's buttons that are there now (`when`), with their labels filled in and whether each can be pressed (`enabled`). */
export function buttonsOf(game: Game, state: GameState): ShownButton[] {
  const ctx = viewCtx(game, state);
  const there = game.controls.pads ? padsOf(game, state) : [];
  return (
    Object.entries(game.controls.buttons ?? {})
      .filter(([, button]) => button.when === undefined || truthy(evalExpr(ctx, button.when, {})))
      // A player's button is there while that player's pad is.
      .filter(([, button]) => button.pad === undefined || there.includes(button.pad))
      .map(([name, button]) => ({
        name,
        label: fill(ctx, button.label, {}),
        keys: button.keys ?? [],
        release: button.release === true,
        ...(button.enabled === undefined || truthy(evalExpr(ctx, button.enabled, {})) ? {} : { disabled: true as const }),
        ...(button.place ? { place: button.place } : {}),
        ...(button.size ? { size: button.size } : {}),
      }))
  );
}

/**
 * What a pointer that goes down on an entity picks up, by the game's `controls.drop`: the entity itself first, then
 * those that travel with it (`with`), as ids. Empty when the entity may not be picked up (`on`, `when`) or is not there.
 */
export function carriedOf(game: Game, state: GameState, id: number): number[] {
  const drop = game.controls.drop;
  const entity = state.entities.find((e) => e.id === id);
  if (!drop || !entity || !posOf(entity) || (drop.on && entity.type !== drop.on)) return [];
  const ctx = viewCtx(game, state);
  if (drop.when !== undefined && !truthy(evalExpr(ctx, drop.when, { it: entity }))) return [];
  if (drop.with === undefined) return [id];
  const along = evalExpr(ctx, drop.with, { it: entity });
  const there = new Set(state.entities.filter((e) => posOf(e)).map((e) => e.id));
  const ids = (Array.isArray(along) ? along : [along]).filter(isEntity).map((other) => other.id);
  return [id, ...new Set(ids.filter((other) => other !== id && there.has(other)))];
}

export type ShownPanel = {
  name: string;
  title: string;
  place?: Place;
  /** There when the items are laid one under another, each a full line. */
  layout?: "list";
  /** `disabled` marks an item that is listed but cannot be picked now (its `enabled` does not hold). */
  items: { label: string; event: string; with: Record<string, unknown>; disabled?: true }[];
};

/** The panels that are there now, each with its items as they are in this state. None while a message is showing. */
export function panelsOf(game: Game, state: GameState): ShownPanel[] {
  if (state.messages.length > 0 || state.outcome) return [];
  const ctx = viewCtx(game, state);
  return Object.entries(game.panels ?? {})
    .filter(([, panel]) => panel.when === undefined || truthy(evalExpr(ctx, panel.when, {})))
    .map(([name, panel]) => ({
      name,
      title: panel.title === undefined ? "" : fill(ctx, panel.title, {}),
      ...(panel.place ? { place: panel.place } : {}),
      ...(panel.layout === "list" ? { layout: "list" as const } : {}),
      items: items(ctx, evalExpr(ctx, panel.items.in, {}))
        .slice(0, MAX_PANEL_ITEMS)
        .map((item) => {
          const scope = { [panel.items.as ?? "it"]: item };
          const carried: Record<string, unknown> = {};
          for (const [key, src] of Object.entries(panel.items.with ?? {})) carried[key] = evalExpr(ctx, src, scope);
          const enabled = panel.items.enabled === undefined || truthy(evalExpr(ctx, panel.items.enabled, scope));
          return { label: fill(ctx, panel.items.label, scope), event: panel.items.emit, with: carried, ...(enabled ? {} : { disabled: true as const }) };
        }),
    }));
}

/**
 * Variables that are only ever counted — read nowhere but in their own `set`. They cannot affect
 * play, so a search may ignore them when deciding whether two states are the same.
 */
export function countedVars(game: Game): string[] {
  const read = new Set<string>();
  const note = (src: string, except?: string) => {
    try {
      walk(parse(src), (n) => {
        if (n.k === "id" && n.name !== except) read.add(n.name);
      });
    } catch {
      // not an expression (a sound name, an event name)
    }
  };
  const scan = (value: unknown, except?: string): void => {
    if (typeof value === "string") note(value, except);
    else if (Array.isArray(value)) value.forEach((v) => scan(v));
    else if (typeof value === "object" && value !== null) {
      for (const [key, inner] of Object.entries(value)) {
        if (key === "set" && typeof inner === "object" && inner !== null && !("entity" in value))
          for (const [name, src] of Object.entries(inner)) scan(src, name);
        else scan(inner);
      }
    }
  };
  scan(game.rules);
  scan(Object.values(game.functions ?? {}).map((f) => f.value));
  scan(Object.values(game.procedures ?? {}).map((p) => p.do));
  scan(game.outcomes.map((o) => o.when));
  return Object.keys(game.state).filter((name) => !read.has(name));
}
