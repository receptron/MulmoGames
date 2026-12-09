// Writes what an author — a person or a model — needs in order to write a game, from the code itself:
//   docs/game.schema.json, docs/level.schema.json   JSON Schema of the two documents
//   docs/AUTHORING.md                                the guide: how a game is put together, and every
//                                                    function, action and event a script may use
// Run `yarn docs` after changing the schema or a kit. `tests/docs.test.ts` fails when the files on disk
// are not what this writes, and when a function or an action has no line in the tables below.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { YOMISCRIPT_INSTRUCTIONS } from "@yomiscript/core";
import { CHARACTER_VOICES } from "@yomiscript/kokoro";
import { z } from "zod";
import { loadGame, loadLevel, solve, startLevel } from "../src/index.ts";
import { actions, actionSchema, expr, functions, kitEvents } from "../src/registry.ts";
import { listInstruments } from "jinglescript/browser";
import { gameSchema, levelSchema, viewText } from "../src/schema.ts";
import { MOST_VOICES, MOST_YOMI, VOICE_PRESETS } from "../src/voice.ts";
import { MOST_MADE, MOST_NOTES, MOST_REPEATS, MOST_SECONDS, MOST_SECONDS_IN_ALL, MOST_TOGETHER, MOST_TRACKS } from "../src/sound.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

/** What each function is called with and gives back. One line each; the test asks for every registered one. */
export const FUNCTIONS: Record<string, string> = {
  // Entities and lists
  entities: "entities('type') — every entity of an archetype, as a list; entities('*') is all of them",
  count: "count(what, test?) — how many items; with a test, how many pass it: count('lamp', l => l.lit)",
  any: "any(what, test?) — whether there is one (that passes the test)",
  all: "all(what, test) — whether every item passes the test",
  filter: "filter(what, test) — the items that pass the test",
  map: "map(what, item => value) — the value worked out for each item, as a list",
  sum: "sum(list) or sum(what, item => number) — the total",
  sortBy: "sortBy(what, item => value) — the items in rising order of the value; equal ones keep their order",
  most: "most(what, item => number) — the item with the largest value; the first of equals; null for none",
  least: "least(what, item => number) — the item with the smallest value; the first of equals; null for none",
  fold: "fold(list, start, (total, item) => next) — carries a value through the list; the result is the last one",
  first: "first(list) — the first item, or null",
  last: "last(list) — the last item, or null",
  size: "size(list) — how many items; 0 for null",
  length: "length(list or text) — how many items or characters",
  is: "is(entity, 'type') — whether the entity is of that archetype",
  alive: "alive(entity) — whether the entity still exists (an event may name one that was destroyed since)",
  maxOf: "maxOf(what, 'component') — the largest value of a numeric component; null for none",
  range: "range(n) is [0 … n-1]; range(a, b) is [a … b-1]",
  slice: "slice(list or text, from, to?) — the part from `from` up to but not including `to`",
  concat: "concat(a, b, …) — the lists joined into one",
  reverse: "reverse(list) — the same items, last first",
  contains: "contains(list, value) — whether the value is in the list",
  indexOf: "indexOf(list, value) — where the value first is, from 0; -1 when absent",
  unique: "unique(list) — the list without repeats",
  put: "put(list, index, value) — a new list with that place holding the value",
  push: "push(list, value) — a new list with the value added at the end",
  removeAt: "removeAt(list, index) — a new list without the item at that place",
  shuffle: "shuffle(list) — the same items in an order drawn from the game's seeded randomness",
  pick: "pick(list) — one item at random (seeded); null for an empty list",
  random: "random(n) — a whole number from 0 to n-1 (seeded)",
  // Records and text
  keys: "keys(record) — its names, as a list",
  values: "values(record) — its values, as a list",
  merge: "merge(a, b, …) — one record with the fields of all; later ones win",
  chars: "chars(text) — its characters, as a list",
  upper: "upper(text) — in capitals",
  lower: "lower(text) — in small letters",
  join: "join(list, between?) — the items written one after another as text",
  number: "number(text) — the number written in a text; null when it is not one",
  // Numbers
  min: "min(a, b, …) — the smallest",
  max: "max(a, b, …) — the largest",
  abs: "abs(n) — without its sign",
  floor: "floor(n) — rounded down",
  ceil: "ceil(n) — rounded up",
  round: "round(n) — rounded to the nearest whole number",
  sign: "sign(n) — -1, 0 or 1",
  sqrt: "sqrt(n) — the square root; 0 for a negative number",
  clamp: "clamp(n, low, high) — n held between low and high",
  pi: "pi() — half a turn in radians, 3.14159…",
  sin: "sin(angle) — angle in radians; the same digits on every machine",
  cos: "cos(angle) — angle in radians",
  atan2: "atan2(y, x) — the angle of the direction (x, y), from -pi to pi",
  hypot: "hypot(x, y) — the length of the step (x, y)",
  pow: "pow(x, n) — x times itself n times; n a whole number",
  mapWidth: "mapWidth() — how many cells across the current map is",
  mapHeight: "mapHeight() — how many cells down",
  // grid
  at: "at(cell, 'type'?) — the entities standing on a cell (of one archetype)",
  on: "on(entity, 'type') — whether the entity shares a cell with another entity of that archetype",
  neighbor: "neighbor(cell or entity, dir) — the cell one step away; dir is 'up', 'down', 'left' or 'right'",
  cell: "cell(x, y) — the cell at column x, row y (y grows downward)",
  inBounds: "inBounds(cell) — whether the cell is on the map",
  connected: "connected(start, 'component') — the entities joined to the one at `start` through neighbours with the same value of the component",
  groups: "groups(what, 'component', minSize) — every such joined group of at least minSize, as a list of lists",
  emptyCells: "emptyCells() — the cells with nothing on them",
  wayTo:
    "wayTo(from, to, reach?) — the first step ('up', 'left', 'right', 'down') of the shortest way between two cells or entities round everything solid; null when there is none within `reach` steps",
  // platform
  supported: "supported(entity) — whether it stands on something (ground, a ladder, a bar)",
  canMove: "canMove(entity, dir) — whether a step that way is possible",
  pathDir: "pathDir(entity, target, trusting?) — the first step of the shortest way to the target; null for none",
  // physics
  vec: "vec(x, y) — a pair of numbers: a velocity, a size",
  touching: "touching(entity, what, slack?) — the entities of `what` whose box overlaps the entity's",
  ray: "ray(from, angle, reach, what?, through?) — what a straight line meets first, a shot or a look: { hit, x, y, distance }; it stops at `solid` things and at bodies (those among `what`), and passes whatever is among `through`, solid or a body (glass for a look, a fence for a shot)",
};

/** What each action does. Its parameters are in the table, from its schema. */
export const ACTIONS: Record<string, string> = {
  set: 'Sets variables of the state: { score: "score + 1" }. Each must be declared in `state`.',
  update: "Sets components of entities; inside `set`, `it` is the entity being changed.",
  destroy: "Removes the entities named.",
  spawn: "Makes an entity of an archetype at a place (a cell, an entity's place, or { x, y }), with components.",
  let: "Names values for the actions after it in the same list. Not state; gone when the list ends.",
  emit: "Raises an event for other rules, after the current rule is done; `with` gives it fields (event.name).",
  if: "Runs `then` when the condition holds, else `else`.",
  each: "Runs `do` for each item of a list or each entity; the item is `it`, or the name given by `as`.",
  call: "Runs a procedure of the script here and now, with arguments.",
  break: "Ends the `each` it is in.",
  return: "Ends the procedure it is in — or, in a rule, the rule.",
  after: "Raises an event some ticks or seconds from now, once or again and again (a game with a clock).",
  cancel: "Stops the timers waiting to raise that event.",
  sound:
    "Plays a sound declared in `sounds`; { name: expr } plays the one an expression names (a tune kept in `data`, note by note on its ticks). `pitch` and `gain` (expressions) play it higher or lower, louder or softer than written: 1 is as written, pitch 2 an octave up (held between 0.25 and 4), gain between 0 and 2.",
  toast: "Shows a short notice for a moment, without stopping the game.",
  pop: "Shows words for a moment at a place of the map, rising and fading: the points a move made, where it made them.",
  shake: "Shakes the picture for a moment, from 0 to 1.",
  say: "Shows a message the player reads and dismisses; `then` raises an event once it is read.",
  ask: "Asks a question; each choice raises its event. Choices may be made from a list.",
  travel: "Moves every entity with `travels: true` to another map of the level.",
  undo: "Takes back the last input (the shell does it).",
  restart: "Starts the level again.",
  "grid.step": "Moves entities one cell; solid things block, and up to `push` pushable ones in a row are pushed along.",
  "grid.fall": "Everything with `falls: true` drops until something solid is under it.",
  "grid.closeGaps": "Closes empty columns or rows toward a side.",
  "grid.shift": "Moves a group as one piece, or not at all; with `far`, as far as it goes.",
  "grid.turn": "Turns a group a quarter about its middle.",
  "grid.stamp": 'Makes one entity for every mark in rows of text such as ["##.", ".##"].',
  "grid.clearLines": "Removes every full row of an archetype and lowers what was above.",
  "grid.grow":
    "Adds empty columns and rows at the sides of the map (`left`, `right`, `top`, `bottom`: whole numbers; 40 × 40 at most): a margin for what the script draws beside the board. Everything on the map moves along.",
  "grid.slide": "Slides everything named as far as it goes; with `merge`, equal ones that meet join.",
  "platform.move": "Moves an entity a step in a world seen from the side: walking, climbing, hanging.",
  "platform.fall": "Lets an entity with nothing under it fall one cell.",
  "physics.step": "Moves every body by its velocity for one tick, with gravity, and stops them against solid things.",
};

/** What each input carries, as a rule sees it in `event`. */
const INPUTS: [string, string, string][] = [
  ["start", "—", "Once, when a level begins."],
  [
    "tick",
    "clock",
    "`event.dir` (the direction held, or null), `event.held` (every direction held, as a list: two at once is a diagonal), `event.buttons.<name>` (true while held), with `pads`: `event.dirs.<name>` (the direction that player holds, or null), with `aim`: `event.pointer` ({ x, y } or null) and `event.pointerDown`, with `look`: `event.look` (radians turned since the last tick, clockwise; add it to a heading).",
  ],
  ["input.move", "controls.dpad (no clock)", "`event.dir`: 'up', 'down', 'left', 'right'."],
  [
    "input.select",
    "controls.pointer",
    "`event.cell`: the cell tapped or clicked. With `pointer.press` it is sent as the pointer goes down, not when it is let go.",
  ],
  ["input.hold", "controls.pointer.hold", "`event.cell`: the cell pressed and held (or right-clicked)."],
  ["input.drag", "controls.drag", "`event.cell` and `event.dir`: a swipe that began on a cell."],
  ["input.path", "controls.drag.path", "`event.cells`: the cells crossed, in order."],
  ["input.drop", "controls.drop", "`event.from` and `event.to`: where the pointer went down and came up, as { x, y } in the units of `pos` — not whole cells."],
  ["input.key", "controls.typing", "`event.key`: a letter, a digit, 'Enter' or 'Backspace'."],
  ["input.button", "controls.buttons", "`event.name`: the button pressed."],
  ["input.release", "controls.buttons.<name>.release", "`event.name`: the button let go."],
  ["input.undo", "controls.undo", 'The player asked to take a move back; answer with { "undo": true }.'],
  ["input.restart", "controls.restart", 'The player asked to start again; answer with { "restart": true }.'],
];

/** A whole game, small enough to read at once. It is loaded and solved before the guide is written. */
const EXAMPLE_GAME = {
  format: "mulmogamescript/0",
  id: "gem-walk",
  title: "Gem Walk",
  howToPlay: "Walk with the arrows. Take every gem. Crates can be pushed.",
  kits: ["grid"],
  controls: { dpad: true, undo: true, restart: true },
  state: { taken: 0 },
  archetypes: {
    wall: { components: { solid: true }, view: { shape: "rounded", color: "#565f89" } },
    crate: { components: { solid: true, pushable: true }, view: { shape: "rounded", color: "#e0af68", size: 0.8 } },
    gem: { view: { shape: "diamond", color: "#7dcfff", size: 0.6 } },
    hero: { components: { solid: true }, view: { shape: "circle", color: "#9ece6a", layer: 2 } },
  },
  legend: { "#": "wall", ".": [], o: "crate", "*": "gem", "@": "hero" },
  rules: [
    {
      on: "input.move",
      let: { hero: "first(entities('hero'))" },
      do: [
        { "grid.step": { entity: "hero", dir: "event.dir", push: 1 } },
        {
          each: {
            in: "filter('gem', g => on(g, 'hero'))",
            as: "g",
            do: [{ destroy: "g" }, { set: { taken: "taken + 1" } }, { sound: "take" }],
          },
        },
      ],
    },
    { on: "input.undo", do: [{ undo: true }] },
    { on: "input.restart", do: [{ restart: true }] },
  ],
  outcomes: [{ result: "win", when: "count('gem') == 0", message: "Every gem is yours." }],
  levelChecks: [{ check: "count('hero') == 1", message: "A level has exactly one hero (@)." }],
  hud: [{ label: "Gems", value: "taken" }],
  sounds: { take: { tone: { freq: 880, ms: 80, wave: "triangle" } } },
};
const EXAMPLE_LEVEL = {
  format: "mulmogamescript-level/0",
  game: "gem-walk",
  title: "The First Room",
  map: ["#######", "#@.o.*#", "#..#..#", "#*....#", "#######"],
};

/** The comment at the head of a kit's file: it is where the kit lists its components. */
function headerOf(file: string): string {
  const lines = readFileSync(join(ROOT, file), "utf8").split(/\r?\n/);
  const out: string[] = [];
  for (const line of lines) {
    if (!line.startsWith("//")) break;
    out.push(line.replace(/^\/\/ ?/, ""));
  }
  return out.join("\n");
}

/** A short reading of a JSON Schema, for a table: { entity: expr, dir: expr, push?: number }. */
function shapeOf(schema: unknown, depth = 0): string {
  const s = schema as Record<string, unknown>;
  if (!s || typeof s !== "object") return "any";
  if (s.mulmogamescript === "expr") return "expr";
  if (s.mulmogamescript === "template") return "text with {expr}";
  if (s.mulmogamescript === "actions") return "[actions]";
  if (s.const !== undefined) return JSON.stringify(s.const);
  if (Array.isArray(s.enum)) return s.enum.map((v) => JSON.stringify(v)).join(" | ");
  if (Array.isArray(s.anyOf)) return s.anyOf.map((v) => shapeOf(v, depth + 1)).join(" | ");
  if (s.type === "array") return `[${shapeOf(s.items, depth + 1)}]`;
  if (s.type === "object") {
    const required = new Set((s.required as string[] | undefined) ?? []);
    const fields = Object.entries((s.properties as Record<string, unknown> | undefined) ?? {}).map(
      ([name, value]) => `${name}${required.has(name) ? "" : "?"}: ${depth > 1 ? "…" : shapeOf(value, depth + 1)}`,
    );
    if (fields.length === 0 && s.additionalProperties !== false) return `{ name: ${shapeOf(s.additionalProperties, depth + 1)} }`;
    return `{ ${fields.join(", ")} }`;
  }
  return typeof s.type === "string" ? s.type : "any";
}

/** JSON Schema of a zod schema; wherever an action goes, it points at the one definition of an action. */
function jsonSchema(schema: z.ZodType): Record<string, unknown> {
  const MARK = "x-mulmogamescript-action";
  const EXPR = "x-mulmogamescript-expr";
  const SHORT = "x-mulmogamescript-text";
  const anExpr = { description: "An expression, as a string. A plain number or true/false is read as that value.", type: ["string", "number", "boolean"] };
  const made = z.toJSONSchema(schema, {
    unrepresentable: "any",
    override: (context) => {
      if ((context.zodSchema as unknown) === actionSchema) (context.jsonSchema as Record<string, unknown>)[MARK] = true;
      if ((context.zodSchema as unknown) === expr) (context.jsonSchema as Record<string, unknown>)[EXPR] = true;
      if ((context.zodSchema as unknown) === viewText) (context.jsonSchema as Record<string, unknown>)[SHORT] = true;
    },
  });
  const pointed = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(pointed);
    if (typeof node !== "object" || node === null) return node;
    if ((node as Record<string, unknown>)[MARK]) return { $ref: "#/$defs/action" };
    if ((node as Record<string, unknown>)[EXPR]) return anExpr;
    const rest = Object.fromEntries(
      Object.entries(node)
        .filter(([key]) => key !== SHORT)
        .map(([key, value]) => [key, pointed(value)]),
    );
    // The words on an entity: the expression alone, or the object that also gives a colour and a size.
    return (node as Record<string, unknown>)[SHORT] ? { anyOf: [anExpr, rest] } : rest;
  };
  return pointed(made) as Record<string, unknown>;
}

/** Marks expressions, templates and lists of actions in an action's own schema, for `shapeOf`. */
function marked(schema: z.ZodType): unknown {
  const marks = new Map<unknown, string>([
    [actionSchema, "actions"],
    [expr, "expr"],
  ]);
  return z.toJSONSchema(schema, {
    unrepresentable: "any",
    override: (context) => {
      const meta = context.jsonSchema as Record<string, unknown>;
      const def = (context.zodSchema as unknown as { _zod: { def: { type: string; element?: unknown; checks?: unknown[] } } })._zod.def;
      if (def.type === "array" && def.element === actionSchema) meta.mulmogamescript = "actions";
      else if (marks.has(context.zodSchema)) meta.mulmogamescript = marks.get(context.zodSchema);
      // An expression and a template are strings with a check of their own; which is which is told by trying them.
      else if (def.type === "string" && def.checks?.length) {
        const text = context.zodSchema as unknown as z.ZodType;
        if (!text.safeParse("1 +").success) meta.mulmogamescript = "expr";
        else if (!text.safeParse("{1 +}").success) meta.mulmogamescript = "template";
      }
    },
  });
}

const byKit = <T>(entries: Iterable<[string, T & { kit: string }]>): Map<string, string[]> => {
  const out = new Map<string, string[]>();
  for (const [name, def] of entries) out.set(def.kit, [...(out.get(def.kit) ?? []), name]);
  return out;
};
const KITS = ["core", "grid", "platform", "physics"];
const kitTitle = (kit: string) => (kit === "core" ? "Always there (the core)" : `Kit \`${kit}\` — list it in \`kits\``);

function guide(): string {
  // The example must be a game that loads and can be won, or the guide teaches something false.
  const game = loadGame(structuredClone(EXAMPLE_GAME));
  const level = loadLevel(game, structuredClone(EXAMPLE_LEVEL));
  const won = solve(game, startLevel(game, level), { inputs: (input) => input.type === "input.move" });
  if (!won.solved) throw new Error("the guide's example level cannot be won");

  const functionKits = byKit(functions);
  const actionKits = byKit(actions);
  const lines: string[] = [];
  const add = (...text: string[]) => lines.push(...text);

  add(
    "# Writing a game in MulmoGameScript",
    "",
    "<!-- Written by scripts/make-docs.ts (`yarn docs`). Do not edit: change the script or the code it reads. -->",
    "",
    "A game is two kinds of JSON document: one **game** (`game.json`: what exists, how it looks, the rules) and its",
    "**levels** (`levels/*.json`: a map and starting values). There is no code in either. A rule can only use the",
    "functions and actions listed below; the engine checks every name when the game is loaded and says what is wrong",
    "and what is allowed instead. The JSON Schemas beside this file (`game.schema.json`, `level.schema.json`) give",
    "every field.",
    "",
    "## The shape of a game",
    "",
    "| Field | What it is |",
    "| --- | --- |",
    '| `format`, `id`, `title`, `howToPlay` | `"mulmogamescript/0"`, a name in `kebab-case`, and words for the player. |',
    '| `kits` | The kits the game uses: `"grid"` (cells, pushing, falling), `"platform"` (a grid seen from the side), `"physics"` (bodies that move freely). `[]` is the core alone — enough for cards, stories and anything the script moves by its own arithmetic. |',
    "| `controls` | Which inputs exist: `dpad`, `pads`, `pointer`, `drag`, `drop`, `typing`, `aim`, `look`, `buttons`, `undo`, `restart`. |",
    '| `clock` | `{ "ticksPerSecond": 30 }` makes the game real-time: a `tick` event at that rate, carrying what is held. |',
    "| `state` | The game's variables with their starting values: numbers, text, true/false, lists, records. |",
    "| `data` | Constants the rules read as `data.name`: tables, shapes, a story. |",
    "| `archetypes` | The kinds of entity: `components` (plain data) and a `view` (how it is drawn). |",
    "| `legend` | Which character of a level's map makes which entities. |",
    "| `functions`, `procedures` | The script's own: `{ args, value }` called like any function; `{ args, do }` run by `call`. |",
    "| `rules` | `{ on, let?, when?, do }`: on an event, if the condition holds, run the actions. |",
    '| `outcomes` | `{ result: "win" | "lose" | "end", when, message }`, checked after every input. `end` is over without either: a game played again for a higher score. `message` may hold `{expressions}`. |',
    '| `best` | The number a play is measured by (`"score"`); the shell remembers the highest and shows it. |',
    '| `bestIs` | `"lowest"` where fewer is better (the moves a puzzle was solved in): then only a play that was won is measured. |',
    '| `daily` | `{ level?, epoch? }`: a board of the day, the same for everyone, dealt from the date (needs `random: "fresh"`); or `{ levels: "each", epoch? }`: the levels as they are drawn, one a day in turn; or `{ level?, epoch?, secret: { var, from } }`: a day played by the site that holds it, with a text of `data[from]` chosen in secret put in `var`. |',
    '| `share` | What a player hands on of a play that ended: a line or two with `{expressions}` (`"{score} points"`). |',
    "| `levelChecks` | Conditions every level must meet when it starts. |",
    "| `hud`, `panels`, `sounds`, `music`, `camera`, `theme`, `assets` | What is shown and heard around the board. |",
    "",
    "## A whole game",
    "",
    "This one is loaded and solved each time this guide is written, so it is known to work.",
    "",
    "```json",
    JSON.stringify(EXAMPLE_GAME, null, 2),
    "```",
    "",
    "A level for it:",
    "",
    "```json",
    JSON.stringify(EXAMPLE_LEVEL, null, 2),
    "```",
    "",
    "## Rules",
    "",
    '- A rule is `{ "on": event, "let": { name: expr }, "when": expr, "do": [actions] }`. `let` and `when` may be left out.',
    '- **An action is an object with exactly one key**, the action\'s name: `{ "set": { "score": "score + 1" } }`.',
    "- Rules for the same event run in the order written. An `emit` waits until the current rule is done; `call` runs now.",
    "- Every event must have a rule that waits for it and something that raises it — both are checked.",
    "- Two rules on the same event both run. If the first changes what the second's `when` reads, the second sees the",
    "  change: put both cases in one rule with an `if` when only one may happen.",
    "",
    "## Expressions",
    "",
    "Fields marked `expr` below are **expression strings**. Inside one:",
    "",
    "- State variables by name (`score`), constants as `data.name`, the event as `event.field`.",
    "- An entity's components with a dot: `it.pos.x`, `hero.facing`. Its archetype is `it.type`, its number `it.id`.",
    '- **Text needs quotes inside the string**: `"dir": "\'left\'"` is the text left; `"dir": "event.dir"` is a value.',
    "  An archetype is named the same way: `count('gem')`.",
    '- A plain number or true/false may be written without the string: `"seconds": 2`, `"lit": true`. Text may not:',
    '  a bare `"left"` is read as the variable `left`.',
    "- `+ - * / %`, `== != < <= > >=`, `&& || !`, `cond ? a : b`, lists `[1, 2]`, records `{ x: 1, y: 2 }`, `list[0]`, `record.name`.",
    "- A function of each item is written `item => …`: `filter('card', c => c.rank > 10)`. Plain `it` also works",
    "  (`count('lamp', it.lit)`) but cannot be used inside another such function — name the item instead.",
    "- Lists and records are never changed in place: `push`, `put`, `removeAt`, `merge` give new ones to `set`.",
    "- Text shown to the player (`say`, `toast`, labels) is a **template**: plain words with `{expr}` in braces.",
    "",
    "## Mistakes the checker cannot always catch",
    "",
    "- A `let` lasts to the end of the list of actions it is in. A `let` inside an `if` is gone after the `if`:",
    "  work a value out once with `cond ? a : b` rather than changing it in a branch. (Naming an outer `let` again",
    "  inside an `if` or `each` is refused.)",
    "- `at`, `on` and `neighbor` are about whole cells. Bodies of the `physics` kit, and anything a script moves by",
    "  fractions, are compared by distance: `hypot(a.pos.x - b.pos.x, a.pos.y - b.pos.y) < 0.6`.",
    "- Angles are radians. `atan2(dy, dx)` is the heading of a direction; `cos(a)`, `sin(a)` the step along it. y grows downward.",
    '- Randomness is only `random`, `pick` and `shuffle`. A game dealt differently each play sets `"random": "fresh"`.',
    "- A real-time game is still turns: everything happens in `tick`. Speeds are per tick.",
    "- Never ship a level on judgement: play it with the solver or a bot.",
    "",
    "## Events a rule can wait for",
    "",
    "| Event | Needs | Carries |",
    "| --- | --- | --- |",
    ...INPUTS.map(([name, needs, carries]) => `| \`${name}\` | ${needs} | ${carries} |`),
    "",
    "Kits raise events of their own; a rule may wait for any of them: " +
      KITS.flatMap((kit) => [...kitEvents].filter(([, of]) => of === kit).map(([name]) => `\`${name}\``)).join(", ") +
      ".",
    "And any event the script raises itself with `emit`, `after`, a message's `then`, a choice or a panel item.",
    "",
    "## Views",
    "",
    "A view is `{ shape, color, size?, layer?, inner?, text?, sprite?, lift?, bar?, stand?, states? }` and may be turned and",
    "faded by expressions of the entity (`it`): `angle` (radians, clockwise; a picture drawn pointing right then",
    "points along `atan2(dy, dx)`), `scale`, `opacity`, `flipX`, `flipY`. `bar: { value, max }` draws a small gauge",
    "over it. `fade: 0.5` (seconds) lets what was drawn give place gently to what is drawn next — another picture, a face",
    "appearing — instead of at once. `states: [{ when, … }]` overrides any of these while its condition holds. Shapes: " +
      "`square`, `rounded`, `circle`, `diamond`, `ring`, `ladder`, `bar` lie flat; `box`, `sphere`, `cylinder`, `cone` are solid: they stand",
    "on the ground under a light, `height` cells high (default: `size`) and `width` across where that is not `size` (a car is a",
    "box longer than it is wide; `size` is its length, the way `angle` points it). An `inner` shape sits on top of a solid one:",
    "a cabin on a car, a cone of leaves on a trunk. An entity with a component `cells: { w, h }` covers several cells, 16 at most each way.",
    "A `pos` may carry a `z`: height, which a camera that does not look straight down shows.",
    "",
    "### Pictures the script draws",
    "",
    "A game needs no image file to have pictures: a sheet in `assets.sheets` may be drawn by the script. `draw` is a list of cells",
    "(frame 0, frame 1, …), each a list of shapes laid one over the other, the first at the back. A cell is **100 units wide**",
    "whatever its `cell` size in pixels, and as tall as its proportions make it (a `[640, 360]` cell is 100 × 56.25); (0, 0) is its",
    "top-left corner and y goes down.",
    "",
    "```json",
    '"assets": { "sheets": {',
    '  "scenes": { "cell": [640, 360], "draw": [',
    '    [ { "rect": [0, 0, 100, 56.25], "fill": { "from": [0, 0], "to": [0, 56], "colors": ["#0b1026", "#3d5a80"] } },',
    '      { "circle": [78, 12, 6], "fill": "#f2d98a" },',
    '      { "path": "M0 44 Q 25 40 50 44 T 100 44 V 56.25 H 0 Z", "fill": "#16324f" },',
    '      { "polygon": [22, 36, 24, 14, 30, 14, 32, 36], "fill": "#e8e2d0" } ]',
    "  ] },",
    '  "faces": { "cell": 256, "draw": [ [ { "ellipse": [50, 42, 24, 28], "fill": "#f1c9a5" }, { "circle": [40, 44, 3], "fill": "#1a1a1a" } ] ] }',
    "} }",
    "```",
    "",
    "| Shape | Written |",
    "| --- | --- |",
    "| `rect` | `[x, y, width, height]`; `round` rounds its corners |",
    "| `circle` | `[x, y, radius]` |",
    "| `ellipse` | `[x, y, radius across, radius down]` |",
    "| `polygon` | `[x, y, x, y, …]`, closed and filled |",
    "| `line` | `[x, y, x, y, …]`, never filled: give it `stroke` and `width` |",
    "| `path` | an SVG path's `d` (`M L H V C S Q T A Z`): curves, hills, hair, a smile |",
    "| `text` | words or an emoji, their middle `at: [x, y]`, `size` high; `bold`, `align` |",
    "",
    "Each takes `fill` (a colour `#rrggbb`, `{ from, to, colors }` shading across, or `{ around, radius, colors }` shading from a point),",
    "`stroke` with `width` (an outline), `opacity`, and `turn` in degrees (about its own middle, or about `about: [x, y]`). A shape is",
    "exactly one of the seven. At most 64 cells a sheet, 200 shapes a cell, 4000 shapes in a game.",
    "",
    "A drawn sheet is used like any sheet: a view's `sprite: { sheet, frames }` (with `by` to choose a cell by a component), a",
    "`portrait: { sheet, frame }` beside a `say` or an `ask` (`sheet` a name, or `{…}` in quotes giving one: each speaker's own sheet), a `texture`. **A scene behind a story** is one entity covering the board —",
    "a level with `board: { width: 16, height: 9 }`, an archetype with `components: { cells: { w: 16, h: 9 }, picture: 'cape' }` and",
    "`sprite: { sheet: 'scenes', by: 'picture', frames: { cape: 0, room: 1 } }` — and the story changes it with",
    "`{ update: { entity, set: { picture } } }`. Draw a scene with a sky or a wall across the whole cell first, then a few large",
    "things: a dozen shapes read better than a hundred.",
    "",
    "### Lines that are spoken",
    "",
    "**A role-playing game and a story (a sound novel, an adventure, a mystery) are spoken: write `yomi` for every line a",
    "character or the narrator says.** `yomi` is the line's words as YomiScript — how they are pronounced, which you decide from the",
    "context — and the player's browser makes a voice of it; the player can turn the voice off. No audio file is involved. A line",
    "without `yomi` is only read. Other games (a puzzle, an action game) need none.",
    "",
    "```json",
    '"voices": { "探偵": "detective", "助手": { "preset": "heroine", "gain": 0.9 } },',
    "…",
    '{ "say": { "who": "探偵", "text": "犯人はこの部屋にいる。",',
    '           "yomi": "ja /haɴɲiɴ<t:犯人> wa<t:は> kono<t:この> heja<t:部屋> ɲi<t:に> iɾɯ<t:いる。> ↘/" } }',
    "```",
    "",
    "- `voices` casts the characters: a name — the one lines give as `who` — and a preset. A line is said in the voice cast for its",
    "  `who`; `voice` on the line names another (a name of `voices`, or a preset); a line nobody claims is said by `narrator`. At most",
    `  ${MOST_VOICES} voices.`,
    "- The `<t:…>` of a line, joined, must give its `text` exactly: the voice says what is shown. This is checked where both are",
    `  written out. A line's \`yomi\` is at most ${MOST_YOMI} characters: a long speech is several messages.`,
    "- The voices speak Japanese (`ja`) and English (`en-US`, `en-GB`); write each line in the language of its `text`.",
    "- English stress is said exactly as written: `ˈ` goes at the head of the syllable that is stressed, wherever in the word that",
    "  is, and inside a word a `.` divides the syllables before it — today `tə.ˈdeɪ`, again `ə.ˈɡɛn`, before `bɪ.ˈfɔɹ`, remember",
    "  `ɹɪ.ˈmɛm.bɚ`, apologize `ə.ˈpɑ.lə.ˌdʒaɪz` — never at the head of every word. A weak vowel (`ə`, `ɚ`) is never stressed: a",
    '  stressed "uh" is `ʌ`, a stressed "er" is `ɝ`. Words of one syllable that carry no weight (the, a, of, to, was) take no mark.',
    "  A mark before a weak vowel, or inside a word with no `.` before it, is refused by the check.",
    '- Lines kept in `data` (a story\'s scenes) carry `yomi` beside `text`, and the rule says `"yomi": "{line.yomi}"`; a person of',
    "  a level carries `yomi` beside what they say. Keep `who` (or `name`) beside it there: every line written out whole is made into",
    "  speech ahead of time, so that it is heard the moment it is shown, and that is how its voice is known.",
    "- A line with a number or a name that changes (`You have {gold} gold.`) cannot be written out: leave it without `yomi`.",
    "",
    "| Preset | Voice |",
    "| --- | --- |",
    ...VOICE_PRESETS.map((id) => `| \`${id}\` | ${CHARACTER_VOICES[id].description} |`),
    "",
    "How YomiScript is written:",
    "",
    ...YOMISCRIPT_INSTRUCTIONS.split("\n"),
    "",
    "### Pictures on shapes, and models",
    "",
    "`texture: { sheet, frame, repeat? }` lays one cell of a sheet on a `square` or on every face of a solid shape in place of its",
    "colour (which still shows until the sheet has loaded): bricks on a wall, planks on a floor. `repeat: [across, up]` lays it more",
    "than once; an entity of several cells repeats it for each cell. An `inner` shape takes one too.",
    "",
    'A model is a thing built of solid parts, declared once in `assets.models` and drawn by `"model": "name"` in a view (or in one of',
    "its `states`: another model while it attacks) in place of the shape, wherever the camera sees depth (`camera.tilt`,",
    "`camera.chase`). Keep `shape` and `color`: they are what a map seen from straight above draws.",
    "",
    "```json",
    '"assets": { "models": { "walker": { "parts": [',
    '  { "shape": "box", "at": [0, 0, 0.55], "size": [0.22, 0.36, 0.4], "color": "tint" },',
    '  { "shape": "sphere", "at": [0.02, 0, 0.9], "size": [0.24, 0.24, 0.24], "color": "#e8c9a0" },',
    '  { "shape": "box", "at": [0, 0.1, 0.18], "size": [0.12, 0.12, 0.36], "color": "#30364a", "pivot": [0, 0.1, 0.36],',
    '    "swing": { "axis": "y", "degrees": 30, "seconds": 0.5, "when": "moving" } },',
    '  { "shape": "box", "at": [0, -0.1, 0.18], "size": [0.12, 0.12, 0.36], "color": "#30364a", "pivot": [0, -0.1, 0.36],',
    '    "swing": { "axis": "y", "degrees": 30, "seconds": 0.5, "phase": 0.5, "when": "moving" } }',
    "] } } }",
    "```",
    "",
    "A part is `{ shape, at, size, color, texture?, glow?, turn?, pivot?, swing?, spin? }`. Its measures are the model's own, in cells: **x is",
    "forward** (the way the entity's `angle` points), **y is to its left, z is up**, and the ground is z = 0. `at` is the middle of",
    "the part and `size` its reach along x, y and z. `shape` is `box`, `sphere`, `cylinder` or `cone`; a cylinder and a cone stand",
    "along z until `turn: [x, y, z]` (degrees) lays them down — a wheel is a cylinder with `turn: [90, 0, 0]`. `color` is a colour or",
    '`"tint"`, the view\'s own `color`: one model, cars of several paints. `swing: { axis, degrees, seconds, phase?, when? }` rocks the',
    "part to and fro about `pivot` (a place in the model; the part's middle when left out) — legs half a `phase` apart walk; `spin:",
    '{ axis, seconds, when? }` turns it round and round. With `when: "moving"` either happens only while the entity is going somewhere.',
    "Both run on the renderer's clock, like a sprite's frames: nothing of them is in the state, so a rule cannot ask about them.",
    "`glow: true` shows a part's colour or picture as it is, whatever light falls on it and however dark the place: an eye, a lamp, fire.",
    "",
    "Parts that belong together go in a **group**, written in place of a part: `{ parts: [...], at?, turn?, pivot?, swing?, spin? }`.",
    "The parts inside are measured from the group's `at`, and the group's `swing` or `spin` moves them all as one — say it once, not",
    "on every part. A part inside may still move by itself, and groups may lie in groups (four deep): an arm from the shoulder, on it a",
    "hand that turns.",
    "",
    "```json",
    '{ "at": [0, 0.2, 0.9], "swing": { "axis": "y", "degrees": 24, "seconds": 0.9, "when": "moving" }, "parts": [',
    '  { "shape": "box", "at": [0, 0, -0.25], "size": [0.14, 0.14, 0.46], "color": "tint" },',
    '  { "shape": "box", "at": [0.04, 0, -0.53], "size": [0.3, 0.2, 0.2], "color": "#4a4f57" }',
    "] }",
    "```",
    "",
    "A part or a group with `when` (a condition on the entity shown, `it`, and the state) is there only while it holds:",
    '`"when": "flash > 0"` on the flash of a gun, `"when": "it.open == 0"` on a door\'s leaf. One model then serves every state of a',
    "thing; a view's `states` change the whole model, for when little of it stays.",
    "",
    "A model is turned by the view's `angle` and sized by its `scale`; `size`, `width` and `height` are the shape's alone. 64 solid",
    "parts at most, groups counted through.",
    "",
    "## Camera",
    "",
    "Without `camera` the whole map is seen from straight above. `camera: { follow, view: { width, height } }` shows part of a",
    "large map and keeps the first entity of the archetype `follow` in the middle; `zoom` is an expression of the state; `tilt`",
    "(degrees) leans the camera, which shows the board in perspective. For a game seen from behind what the player steers — driving,",
    'flying, running into the picture — `camera: { follow: "car", chase: { angle: "it.a", distance?, height? } }` stands the camera',
    "behind the followed entity, looking the way `angle` points (radians, an expression for that entity; the same angle its view is",
    "turned by). The simulation stays what it was: `pos` on the map, a heading the script keeps, `cos` and `sin` to move along it.",
    "`theme.sky` is the colour above the horizon; `theme.board` is the ground, which then reaches as far as can be seen.",
    "With `level: true` the camera looks level along `angle` instead of down at what it follows; with `distance: 0` — or about 0.35,",
    "standing at the back of its cell, so that a wall straight ahead is seen with the floor before it — that is the followed entity's",
    "own eyes: a maze or a dungeon walked from inside, `height` above the ground (0.5 is the middle of a wall one cell high). Turns and",
    "steps are shown smoothly. Walls are `box`es of `size: 1` with a `height`; what is to be found stands on the ground as solid shapes.",
    "Draw the followed entity itself flat (it lies under the eyes, unseen). `chase.when` (an expression of the state) chases only while",
    'it holds; otherwise the map is seen from above, as without `chase`: `"when": "!mapOpen"` and a button that sets `mapOpen` is a map',
    "of the same world, on which views may show less (`opacity`) of what has not been seen yet.",
    "",
    "A world seen this way is dressed by the theme: `theme.ground: { sheet, frame, cells? }` lays a picture over all the ground, once",
    "every `cells` cells; `theme.ceiling: { height, color?, texture? }` puts a roof over it (gone while the map is looked at from",
    "above); `theme.fog: { color, near, far }` fades what is far away into a colour, from `near` cells off to nothing at `far`.",
    "`chase.fov` is how wide the camera sees, in degrees (default 62).",
    "",
    "A game seen through its own eyes in real time moves by arithmetic: `controls.look` puts `event.look` in every tick — how far the",
    "player turned the mouse (or dragged a finger over the picture) since the last one, in radians — and a rule adds it to the",
    'heading; `look: { button: "fire", second: "swap" }` also holds those buttons down with the mouse\'s own two, and',
    '`when: "!mapOpen"` gives the mouse back to the page while it does not hold (a map to point at: `event.look` is then 0, and a',
    "click is whatever `pointer` makes of it). With the physics kit and no gravity",
    '(`{ "physics.step": {} }`), a body with `middle: true` whose `vel` a rule sets each tick walks and slides along walls;',
    "`ray(it, heading, reach)` says what a shot along the heading meets, and `ray(foe, atan2(dy, dx), reach, 'hero').hit` whether a",
    "foe sees the hero — add `'pane'` after it and the look passes glass that still stops feet and shots. The followed entity's own model turns with the camera exactly, so parts of it placed a little forward of the",
    "eyes (x 0.1 to 0.3, at eye height) are what it holds in its hands.",
    '`text` draws words or a number on the entity: `"text": "it.value"`, or `{ value, color?, size? }`.',
    "",
    "## Buttons",
    "",
    "`controls.buttons` is `{ name: { label, keys?, when?, enabled?, release?, place?, size?, color?, shape?, pad?, turned? } }`. A button is always drawn on screen; `keys`",
    '(`["z", " "]`) adds keyboard keys for it. `when` shows it only while a condition holds; `release: true` also',
    "sends `input.release` when it is let go. `enabled` keeps a button where it is but dimmed, and a press does nothing, while its",
    "condition does not hold: what the player cannot afford yet is shown with its price (`when` is for what does not belong now at all).",
    "",
    "## Panels",
    "",
    "`panels` is `{ name: { title?, when?, place?, layout?, items: { in, as?, label, enabled?, emit, with? } } }`: a list of buttons made from a list",
    "in the state or in `data` — a shop, a satchel, a choice of stakes. `label` is a template of the item; picking one raises `emit`",
    "with the fields of `with`. `enabled` (an expression of the item) lists an item dimmed that cannot be picked now.",
    '`layout: "list"` puts one item under another, each a full line (a shop with prices, under a thumb); left out, they stand in a row:',
    "",
    "```json",
    '"panels": { "shop": { "title": "Shop", "place": "bottom", "layout": "list", "items": { "in": "data.goods", "as": "g", "label": "{g.name} {g.cost}", "enabled": "coins >= g.cost", "emit": "buy", "with": { "id": "g.id" } } } }',
    "```",
    "",
    "## Two players at once",
    "",
    "`controls.pads` is `{ name: { keys?, place, color?, when? } }`: direction keys for several players on one screen, in a game",
    "with a `clock`. Every `tick` then carries `event.dirs.<name>` — the direction that player holds, or null — beside the `event.dir`",
    "of `dpad`, which may be left out. `keys` is that player's keys on a shared keyboard: `arrows`, `wasd` or `ijkl`. Where there are",
    "fingers the shell draws each pad a cross of its own at its `place`, in its `color`, and two can be held at the same time: put them",
    "at opposite ends (`bottom-right` and `top-left` are under the right thumbs of two people facing each other across a phone).",
    "A pad with `when` is there only while it holds and steers nothing otherwise — the second player's, while the script plays that side.",
    "",
    "- A button with `pad: name` is that player's: it sits in the middle of the pad's cross (one a pad) and is there while the pad is.",
    "  Its `keys` should be beside that player's direction keys.",
    "- `turned: true` on a read-out or a button writes it upside down where fingers play, for the player at the far side of a screen",
    "  lying between two; at a keyboard both sit on one side and it is written as usual.",
    "- Both players are moved in the same `tick`, by the script: decide there who goes first (in turn, tick by tick, is fair). A pad",
    "  that holds nothing gives null: test for it before stepping.",
    '- A game for two has no winner the shell knows: end it with `"result": "end"` and a `message` that names who won. To be played',
    "  alone as well, let the script play one side (a variable says which) and keep `win` and `lose` for that.",
    "",
    "```json",
    '"controls": {',
    '  "pads": { "one": { "keys": "arrows", "place": "bottom-right" }, "two": { "keys": "wasd", "place": "top-left", "when": "!rival" } },',
    '  "buttons": { "dash2": { "label": "Dash", "keys": ["q"], "pad": "two", "turned": true } }',
    "},",
    '"rules": [',
    '  { "on": "tick", "when": "event.dirs.one != null", "do": [{ "grid.step": { "entity": "\'red\'", "dir": "event.dirs.one" } }] },',
    '  { "on": "tick", "when": "event.dirs.two != null", "do": [{ "grid.step": { "entity": "\'blue\'", "dir": "event.dirs.two" } }] }',
    "]",
    "```",
    "",
    "## Where the interface goes, and how it looks",
    "",
    "Every game lays out its own interface: decide where the player's eye and thumb should be, do not leave it to the default.",
    "A read-out (`hud`), a button (`controls.buttons`), a panel (`panels`) and the Undo/Restart pair (`controls.tools`) each take",
    "a `place`: `top-left`, `top`, `top-right`, `left`, `right`, `bottom-left`, `bottom`, `bottom-right`. The board is drawn in",
    "the room that is left; under a camera that follows or chases, they lie over the world instead.",
    "",
    "- A read-out takes `size` (`small`, `medium`, `large`) and `color` for its value: the number the game is about is `large`,",
    "  what is only kept count of is `small`.",
    "- A button takes `size`, `color` and `shape` (`rounded`, `pill`, `square`, `circle`): the action under the thumb is a",
    "  `large` `circle` at `bottom-right` or `bottom-left`.",
    "- `theme` sets the look of the whole game: `font` (`system`, `serif`, `mono`, `rounded`, `slab`, `condensed`), `text`,",
    "  `accent` (labels), `button` and `buttonText` (colours), `buttonShape`, and `readout` (`pill`, `plate`, `plain` — plain is",
    '  bare text with a shadow, for over a world). `result: "strip"` announces the end of a play in a strip along the bottom and',
    "  leaves the picture in view, where the finished board is the reward; otherwise it is laid over the whole picture.",
    "  `letters: 40` writes the words of every `say` and `ask` out so many letters a second (a story); a tap shows the rest.",
    "",
    "```json",
    '"hud": [{ "label": "Score", "value": "score", "place": "top", "size": "large", "color": "#fff1b8" }],',
    '"controls": { "tools": "bottom-right", "buttons": { "jump": { "label": "Jump", "place": "bottom-right", "size": "large", "shape": "circle" } } },',
    '"theme": { "font": "rounded", "accent": "#7dcfff", "readout": "plain" }',
    "```",
    "",
    "## Dragging things to places",
    "",
    "`controls.drop` is `{ on?, when?, with? }`. The pointer goes down on an entity (of the archetype `on`, when given), is",
    "dragged and let go; the script then gets `input.drop` with `event.from` and `event.to` and decides what that means. The",
    "shell only draws the entity following the pointer: nothing in the state moves until a rule moves it, so a drop the rules",
    "refuse (they change nothing) lets it glide back by itself. `when` is an expression of the entity under the pointer (`it`):",
    "whether it may be picked up at all. `with` is an expression of it too, giving the entities that travel along — the cards",
    "lying on the one taken from a column — so a whole run is carried as one:",
    "",
    "```json",
    '"controls": { "drop": { "on": "card", "when": "free(it)", "with": "filter(\'card\', c => c.pile == it.pile && c.n > it.n)" } }',
    "```",
    "",
    "Entities drawn over one another with `lift` are picked up as they are seen: the one on top where the pointer is. The rule",
    "finds the entity from `event.from` and the place from `event.to` by its own arithmetic; both are in the units of `pos`.",
    "",
    "## Points where they are won, and a play that just ends",
    "",
    '`{ "pop": { "at": "event.cell", "text": "+{n * 10}", "color": "#fff1b8" } }` shows words at a cell or an entity for a',
    "moment, rising and fading: what a move was worth, where it was made. It is not state.",
    'A game played again and again for a score has no `win`: its outcome is `"result": "end"`, with a message filled in',
    'from the state (`"{score} points"`). `best` (an expression, usually `"score"`) is what the shell keeps the highest of and',
    'shows as Best. With `random: "fresh"` and a `generate` without a `seed`, every play is a new board.',
    "",
    'Such a game can also have a **board of the day**: `"daily": { "level": 0, "epoch": "2026-12-01" }` makes the shell offer,',
    "beside the free play, one board that is the same for everyone and changes each day (the date in UTC) — `level`, counted",
    "from 0, dealt from a seed made of the game's id and the date; the days are numbered from `epoch`, and the day's best is",
    'kept apart. A puzzle of drawn levels has `"daily": { "levels": "each" }` instead: the day\'s board is one of its levels, each',
    'in its turn. A game with something to guess (a word) has `"daily": { "level": 0, "secret": { "var": "answer", "from": "words" } }`:',
    "where a site holds the day, it begins `level` with `var` set to one of the texts of `data.words`, chosen in secret, plays every",
    "input itself and shows the page the state without it — one play a person a day. Played anywhere else, the game has no day and",
    "its levels are as they are drawn, so a level still gives `var` a value of its own. `share` is what a player hands on when a play ends, filled from the state at the end:",
    "`\"share\": \"{score} points, {count('pebble')} left\"`. The shell puts the game's name (and the day's number) above it and the address of the",
    "same board below, and copies it or gives it to the device to share; nothing is sent anywhere. Keep it to what does not",
    "give the board away.",
    "",
    'A level may say what its own place looks like, where that is not the game\'s `theme`: `"scene": { sky?, board?, ground?, ceiling?,',
    'fog? }`, each as in `theme`, and `null` to take away what the theme has (`"ceiling": null` out of doors). In a level of several',
    "`maps` each map may have its own `scene` on top. Only looks: nothing of it is in the state.",
    "",
    "A level's `things` may lie between cells (`\"at\": [2.5, 1.5]`): a tile laid across the joint of others. A view's `width`",
    "makes a picture taller or shorter than its `size` (a sheet's `cell` may be `[w, h]`). A sheet that is a picture file (`src`) may say",
    "`grid: [columns, rows]` in place of `cell`: how many cells it is cut into, whatever its size in pixels — `[1, 1]` is the whole",
    "picture, as for a picture attached with upload_image, whose size is not known when the game is written. With `cutout: true`",
    "the plain colour around each cell's figure is made see-through: a generated picture has no transparency, so a figure that",
    "stands on a map is asked for on one flat colour it does not wear (plain magenta is safe), with no shadow and no border.",
    "",
    "## Sounds",
    "",
    "A sound in `sounds` is one of four things. The first two are plain and always enough for a blip:",
    "",
    "```json",
    '"sounds": {',
    '  "take":  { "tone": { "freq": 880, "ms": 80, "wave": "triangle" } },',
    '  "tune":  { "notes": [{ "freq": 440, "ms": 120 }, { "rest": 60 }, { "freq": 660, "ms": 200 }] },',
    '  "boom":  { "sfx": "explosion", "variant": "large" },',
    '  "chime": { "sfx": "marimba", "pitch": "C5", "reverb": "room" },',
    '  "storm": { "sfx": "rain", "variant": "heavy", "len": 8 },',
    '  "theme": { "jingle": { "format": "jinglescript/1", "tempo": 96, "length": { "beats": 8 }, "tracks": [',
    '    { "instrument": "musicbox", "notes": [{ "at": 0, "pitch": "C4" }, { "at": 1, "pitch": "E4" }, { "at": 2, "pitch": "G4" }, { "at": 4, "pitch": ["C4", "E4", "G4"], "len": 2 }] }',
    "  ] } }",
    "}",
    "```",
    "",
    '`sfx` sounds one instrument or effect of JingleScript once: `variant` where it has several, `pitch` (a note name like `"C5"`)',
    "where it is pitched, `len` (seconds, 2 when left out) for how long — the ones that last (`rain`, `wind`, `ocean`, `organ`) fill it.",
    "`jingle` is a whole JingleScript score — chords, several instruments, a tune — and is what to loop as `music`: it goes round",
    "without a seam, as long as its `length`. `gain` (0.05 to 2) sets either beside the game's other sounds. Both are checked when",
    "the game is loaded, with the path of what is wrong. They are made into audio by the browser, never by the rules: a rule only",
    "says which sound.",
    "",
    "**Give every game background music** unless silence is the point: one `jingle` of whole bars (`fadeOut: 0`, a `gain` of about",
    '0.2 so that it stays behind the game\'s other sounds), and `"music": "\'theme\'"` — or an expression that changes the tune with',
    "the state (a story's places, a fight). The player can turn the sound off.",
    "",
    'A rule may play any sound other than as written: `{ "sound": { "name": "\'pop\'", "pitch": "1 + chain * 0.12" } }` rings higher',
    "at every link of a chain; `gain` is the same for loudness. For a tone or notes `pitch` raises the frequency and keeps the",
    "length; for `sfx` and `jingle` it plays the audio faster, so higher is also shorter.",
    "",
    "Only what is synthesized is taken — nothing is fetched to play a game:",
    "",
    "| `sfx` | | `pitch` | `variant` | |",
    "| --- | --- | --- | --- | --- |",
    ...listInstruments()
      .filter((instrument) => !instrument.sampled)
      .map(
        (i) =>
          `| \`${i.name}\` | ${i.kind === "sfx" ? "effect" : "instrument"} | ${i.range ? `${i.range.low} to ${i.range.high}` : "—"} | ${i.variants.join(", ") || "—"} | ${i.description.split(/[.:(]/)[0]!.trim()} |`,
      ),
    "",
    `At most ${MOST_MADE} sounds of these two kinds in a game, each at most ${MOST_SECONDS} seconds and ${MOST_TRACKS} tracks, ${MOST_SECONDS_IN_ALL} seconds in all.`,
    `Within a score: at most ${MOST_NOTES} notes (repeats counted), a note repeated at most ${MOST_REPEATS} times and held no longer than a sound may be,`,
    `at most ${MOST_TOGETHER} pitches in a chord, and JingleScript's own instruments only (no \`instruments\` of the score's).`,
    "",
    "## Limits",
    "",
    "A text is at most 16384 characters, a map 4096 entities, a state 4 MB of JSON; one input may run a bounded number",
    "of actions, and functions and procedures may call each other 40 deep.",
    "",
    "## Functions",
    "",
  );
  for (const kit of KITS) {
    const names = functionKits.get(kit) ?? [];
    if (names.length === 0) continue;
    add(
      `### ${kitTitle(kit)}`,
      "",
      ...names.map((name) => `- \`${FUNCTIONS[name]?.split(" — ")[0] ?? name}\` — ${FUNCTIONS[name]?.split(" — ").slice(1).join(" — ") ?? "(not described)"}`),
      "",
    );
  }
  add("## Actions", "");
  for (const kit of KITS) {
    const names = actionKits.get(kit) ?? [];
    if (names.length === 0) continue;
    add(`### ${kitTitle(kit)}`, "", "| Action | Parameters | What it does |", "| --- | --- | --- |");
    for (const name of names)
      add(`| \`${name}\` | \`${shapeOf(marked(actions.get(name)!.schema)).replaceAll("|", "\\|")}\` | ${ACTIONS[name] ?? "(not described)"} |`);
    add("");
  }
  add("## What the kits go by", "", "Each kit acts on components with fixed names. From the head of its file:", "");
  for (const [kit, file] of [
    ["grid", "src/kits/grid.ts"],
    ["platform", "src/kits/platform.ts"],
    ["physics", "src/kits/physics.ts"],
  ] as const)
    add(`### \`${kit}\``, "", "```text", headerOf(file), "```", "");
  return lines.join("\n");
}

/** Every file this script writes, by its path from the root. */
export function build(): Record<string, string> {
  const action = {
    description: "An action: an object with exactly one key, the action's name; the value is its parameters.",
    oneOf: [...actions].map(([name, def]) => ({
      type: "object",
      properties: { [name]: stripSchema(jsonSchema(def.schema)) },
      required: [name],
      additionalProperties: false,
    })),
  };
  const withActions = (schema: z.ZodType, title: string) => {
    const out = jsonSchema(schema);
    return JSON.stringify({ ...out, title, $defs: { ...(out.$defs as object | undefined), action } }, null, 2) + "\n";
  };
  return {
    "docs/game.schema.json": withActions(gameSchema, "A MulmoGameScript game"),
    "docs/level.schema.json": withActions(levelSchema, "A level of a MulmoGameScript game"),
    "docs/AUTHORING.md": guide() + "\n",
    // The same guide where an assistant can read it from the site, and the MCP server hands it out.
    "playground/public/authoring.md": guide() + "\n",
  };
}

/** A schema to be put inside another: without its own `$schema` line. */
function stripSchema(schema: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(schema).filter(([key]) => key !== "$schema"));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  for (const [path, text] of Object.entries(build())) {
    mkdirSync(dirname(join(ROOT, path)), { recursive: true });
    writeFileSync(join(ROOT, path), text);
    console.log(`${path}: ${text.length} characters`);
  }
}
