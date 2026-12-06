# MulmoGameScript — Plan

This file is the brief for building MulmoGameScript. Read it top to bottom before writing code. What
is genuinely undecided is listed under [Open questions](#open-questions) — ask the user about
those instead of guessing. Keep the [Progress](#progress) section up to date.

## What it is

MulmoGameScript is a **script language for games that an AI writes**, and an engine that plays it in
the browser. It belongs to the same family as MulmoScript, JingleScript, ShapeScript,
AvatarScript and YomiScript: the script is the product, the author is an LLM, and the runtime
exists to play the script faithfully.

```
request ─► LLM ─► game (MulmoGameScript JSON) ─► check + headless playtest ─► play in a card
                                                                     └─► share ─► URL
other creators ─► LLM ─► level (MulmoGameScript level JSON) ─► check ─► added to the shared game
players (browser only) ─► URL ─► play ─► scores and times ─► leaderboards
```

- **AIs write it, not humans.** The format is judged by how often an LLM gets a game right on
  the first try, and by how precisely the checker tells it what is wrong.
- **2D and 3D, in the browser**, rendered with three.js / WebGL. Nothing to install to play.
- **Created inside MulmoClaude / MulmoTerminal** through one tool, `manageGame`, offered as an
  MCP server and as a GUI Chat Protocol plugin whose card is the playable game.
- **Shared on a web service we run.** A shared game has a URL; players need only a browser.
- **Every game is a mini-platform.** Other MulmoClaude / MulmoTerminal users add levels to a
  shared game. A level is data, never behaviour.
- **Every game is a small social network.** Players compete on high score and on speed, per
  game and per level.
- **Assets are scripts where they can be**: 3D models as ShapeScript, music and sound effects as
  JingleScript, characters as AvatarScript, speech as YomiScript; images are uploaded files.

### Who it is for

| Role          | Needs                        | Does                                                   |
| ------------- | ---------------------------- | ------------------------------------------------------ |
| Game creator  | MulmoClaude or MulmoTerminal | Asks for a game; the AI writes MulmoGameScript; shares |
| Level creator | MulmoClaude or MulmoTerminal | Asks for a level of an existing shared game            |
| Player        | A browser and a URL          | Plays, appears on leaderboards                         |

### Roadmap of genres

Start with simple grid puzzles, and design so that the later ones are additions, not rewrites.

1. **Turn-based grid puzzles** — box pushing, cluster clearing, slide-fall-match, match-3.
2. **Real-time grid and platform action** — run, climb, dig, chase.
3. **2D RPG** — maps, dialogue, inventory, quests, turn-based combat.
4. **3D** — the same simulation with a third axis, a perspective camera and models.

The games we ship are original takes on these genres, with their own names, art and levels. A
well-known game is a reference for a mechanic, not something to copy.

## Design principles

1. **Declarative rules over a generic entity/component model.** No genre templates, no embedded
   JavaScript. (Decided 2026-12-03.)
2. **Three layers, with a trust boundary between the second and third.**
   - **Components** are data on entities.
   - **Kits** are engine code (TypeScript, trusted, shipped by us): they define the components,
     actions, functions and events of one domain — grid movement today; physics, dialogue and
     3D later. New genres are new kits.
   - **Rules** are MulmoGameScript (untrusted, written by an AI): `on` an event, `when` a condition
     holds, `do` actions. Rules can only call what the kits registered.
3. **Game and level are separate documents.** A game declares archetypes, rules and a legend; a
   level is a map in that legend plus starting values. A level cannot add rules, so accepting
   levels from strangers is safe.
4. **The simulation is deterministic and runs without a renderer.** Same game, level and inputs
   give the same state on every machine. No `Math.random`, no clock: randomness comes from a
   seeded generator in the state, and time (later) from fixed ticks. This is what makes
   automatic playtesting, level solving, undo, replays and leaderboard verification possible.
5. **State is plain JSON.** Snapshot, undo, hashing and replay are then one line each.
6. **The renderer is a function of state.** It never holds game logic. 2D is three.js with an
   orthographic camera, so 3D is a camera and models away, not a second renderer.
7. **Bounded.** Each input may run a fixed budget of actions; a script that loops is stopped and
   reported, never hangs a player's tab.
8. **Errors are written for an LLM to act on**: the path in the document, what was found, what
   is allowed.

## The format (`mulmogamescript/0`)

A prototype format, expected to change until the first LLM evaluation. One JSON document:

| Key           | What it holds                                                            |
| ------------- | ------------------------------------------------------------------------ |
| `format`      | `"mulmogamescript/0"`                                                    |
| `id`,`title`  | A slug and a display name; `description`, `howToPlay` are optional text  |
| `kits`        | Kits the game uses, e.g. `["grid"]`                                      |
| `controls`    | Inputs the game listens to: `dpad`, `pointer`, `drag`, `undo`, `restart` |
| `state`       | Global variables and their starting values (`{ "moves": 0 }`)            |
| `archetypes`  | Entity types: `components` (data) and `view` (how it is drawn)           |
| `legend`      | One character → the archetypes a level map places there                  |
| `rules`       | `{ on, let?, when?, do }` — the game's behaviour                         |
| `outcomes`    | `{ result: "win" \| "lose", when, message }`, checked after every input  |
| `levelChecks` | `{ check, message }` conditions every level must satisfy when it starts  |
| `hud`         | `{ label, value }` read-outs                                             |
| `sounds`      | Named sounds; a tone for now, a JingleScript score later                 |
| `theme`       | Background and board colours                                             |

**Rules.** `on` names an event. Inputs arrive as `input.move` (`dir`), `input.select` (`cell`),
`input.drag` (`cell`, `dir`), `input.undo`, `input.restart`; a level begins with `start`; kits
and the `emit` action raise more. `let` binds names, `when` gates the rule, `do` is a list of
actions, each an object with exactly one key:

- core: `set`, `update`, `destroy`, `spawn`, `emit`, `if`, `each`, `sound`, `undo`, `restart`
- grid kit: `grid.step` (move one cell, optionally pushing), `grid.fall`, `grid.closeGaps`

**Expressions** are strings in a small language with no assignment, no loops and no access to
the host: literals, state variables, `it` / `event` / `let` names, member access, arithmetic,
comparison, `&&` `||` `!`, `?:`, and calls to registered functions — `count`, `any`, `all`,
`filter`, `size`, `first`, `is`, `random`, and from the grid kit `at`, `on`, `connected`,
`groups`, `neighbor`. A predicate argument sees each candidate as `it`:
`count('lantern', !on(it, 'pedestal')) == 0`.

**Levels** (`mulmogamescript-level/0`) name their game and carry either a `map` (rows of legend
characters) or a `generate` block (size, symbols, seed), plus optional `vars` that override
starting state (a score goal, for instance).

## Engine

```
src/
  schema.ts      zod schemas for game and level; LLM-readable problems
  expr.ts        expression parser and evaluator
  registry.ts    what kits register: actions, functions
  engine.ts      load, start a level, dispatch an input → new state + effects
  kits/grid.ts   the grid kit
  session.ts     history for undo and restart, and the input log
  solve.ts       generic search over inputs: prove a level solvable, measure a playout
  render/        three.js renderer (browser only)
  player.ts      browser shell: input, HUD, sound
games/<id>/game.json, levels/*.json
playground/      vite page to play the games
tests/
```

- `dispatch(game, state, input)` is pure: it returns the next state, the sounds to play, and a
  request (`undo` / `restart`) if a rule asked for one. The session and the solver are both
  built on it.
- Variables that are only ever counted (moves, pushes) are detected and left out of the solver's
  state hash, so searches converge.
- The checker runs in this order: schema → references (archetypes, variables, functions,
  actions) → `levelChecks` on each level → headless playtest (solver or playouts).

## Tool, sharing, levels, social

**`manageGame`** (MCP server + GUI Chat Protocol plugin), actions modelled on
`manageJingleScript`: `getGuide`, `getSchema`, `checkGame`, `playtest` (headless; reports
solvability, solution length, score reached), `presentGame` (the card plays it), `checkLevel`,
`shareGame`, `shareLevel`.

**Sharing service.** Stores game documents, level documents and uploaded assets; serves a
player page per game. The player page is the same engine bundle the card uses. A level is
pinned to the game version it was checked against. The service re-runs the checker on
everything it accepts; it never trusts the client's verdict.

**Levels by others.** A level submission passes schema, `levelChecks` and the playtest before it
is listed. Whether the game's owner must approve it is an open question.

**Leaderboards.** A game declares what is ranked (`score` higher-is-better, `moves` or time
lower-is-better), per level and overall. Because the simulation is deterministic, a player's
result is submitted as the **input log**, and the service replays it to confirm the score before
ranking it. Speed is measured in inputs for turn-based games and in ticks for real-time ones;
wall-clock time is recorded but can only be trusted as far as the client.

**Assets.** A game refers to assets by name; the service stores them per game. Scripts
(JingleScript, ShapeScript, AvatarScript, YomiScript) are stored as scripts and rendered either
at share time or in the browser — decided per type when each is integrated.

## Milestones

- **M0 — Prototype (now).** Engine core, grid kit, three.js renderer, playground, and three
  original games that share one engine with no game-specific code: a box-pushing puzzle, a
  cluster-clearing puzzle, and a slide-fall-match puzzle. Headless tests prove the levels
  solvable.
- **M1 — Format hardening.** Reference checks at load time (unknown names found before play),
  JSON Schema output, authoring guide, first LLM evaluation (first-try pass rate over a set of
  game requests). Match-3 as the fourth game.
- **M2 — `manageGame`.** MCP server and GUI Chat Protocol plugin; the card plays the game.
- **M3 — Sharing.** Hosting choice, game and level upload, player page, level submission.
- **M4 — Social.** Player identity, leaderboards with replay verification.
- **M5 — Assets.** Images, JingleScript sound and music, then ShapeScript models.
- **M6 — Real time.** Fixed-tick loop, a movement/physics kit, a platform-action game.
- **M7 — RPG kit.** Maps and rooms, dialogue (YomiScript, AvatarScript), inventory, quests.
- **M8 — 3D.** Third axis in the grid and physics kits, perspective camera, models.

## Open questions

1. **Hosting**: Cloudflare or Firebase.
2. **Player identity**: anonymous nickname, or sign-in; and how names on leaderboards are
   moderated.
3. **Level approval**: listed automatically after the checks pass, or approved by the game's
   owner.
4. **Moderation of uploaded assets and text.**
5. **Existing open-source level packs** (for example the GPL packs of the slide-fall-match game
   the user named): importing them would put those levels, and possibly a game that bundles
   them, under their licence. The prototype uses its own levels; decide before importing any.
6. ~~Intermediate frames~~ — decided 2026-12-03: `dispatch(…, { frames: true })` returns the
   visible steps of an input (each action that changes what is on screen marks one), with the
   sounds that belong to each. The player shows them in order; a vanishing piece flashes, swells
   and shrinks before anything falls into its place. Timing belongs to the engine, never to the
   script; a script only controls order, by the order of its actions.
7. **Package and repository name**, licence, and whether the engine and the service live in one
   repository.

## Progress

- 2026-12-03 — Plan written.
- 2026-12-03 — **M0 done.** Engine core (`src/`), grid kit, three.js renderer, browser shell and
  playground (`yarn dev`). Three games in `games/`, none with game-specific engine code:
  `lantern-keeper` (box pushing, 4 levels), `pebble-pop` (cluster clearing, 5 levels),
  `mosaic-drop` (slide-fall-match, 5 levels). `yarn test` (29 tests) wins every level headlessly
  — by exhaustive search for the two move-counted games, by beam search on score for
  `pebble-pop` — and replays the winning inputs to the same result. Checked in a browser: all
  three render and take keyboard, click and drag input with no console errors.
  Not done in M0: unknown names inside expressions are found at run time, not at load (M1);
  chain reactions animate from first state to last only (open question 6); sounds are plain
  tones, not JingleScript (M5).
- 2026-12-03 — CI (GitHub Actions), determinism and browser tests, lint. Published as
  `receptron/MulmoGames`.
- 2026-12-03 — **Real time (the first part of M6).** `clock: { ticksPerSecond }` makes a game
  real-time: the shell sends `tick` at a fixed rate with the held direction in `event.dir`, so
  the input log still replays the play exactly. `controls.buttons` adds named buttons
  (`input.button { name }`). New **platform kit** (`src/kits/platform.ts`): a grid seen from the
  side — `platform.move`, `platform.fall`, and the functions `supported`, `canMove`, `pathDir`,
  driven by the components `solid`, `climbable`, `hangable`, `standable`. Shapes `ladder` and
  `bar`. Fourth game, `glowroot` (run, climb, dig, be hunted; 4 levels), written entirely in
  MulmoGameScript: digging, pits that grow back, the hunters and the exit are rules, not engine code.
  The solver gained `prefer` (explore states with more progress first) and `blur` (treat
  countdowns as equal), because a real-time game has far too many states to list; a solution it
  returns is still a real winning input sequence, replayed by the tests.
  Not done: movement is a cell per tick with easing, not continuous physics; no touch d-pad for
  held directions; hunters do not carry seeds or climb out of pits.
- 2026-12-03 — Fix: a hunter stood still while its target was inside a pit (`pathDir` took the
  target's own cell for solid). Every `glowroot` level now has a beetle; the fingerprint of
  level 1 in the determinism test changed because the level did, not the engine.
- 2026-12-03 — **RPG slice (the first part of M7).** Fifth game, `dawn-bell`: a top-down RPG with
  a village, a valley and a cave, talk, a shop, a locked gate, chests, random encounters fought
  through menus, levels, and a quest that ends where it began. Engine additions, none of them
  specific to this game:
  - **Levels of several maps** (`maps`, `start`) and the `travel` action; entities with
    `travels: true` go along, the map left behind is kept as it was (`state.stash`).
  - **`things`** in a level: entities with values of their own (what a villager says, where a
    door leads). Still data, never behaviour.
  - **Messages**: `say` and `ask` put text, or a question with choices, into `state.messages`;
    while one shows, the only input that counts is `input.confirm` or `input.choose`. Talk,
    shops and fights are all built from these two actions. `{expression}` parts are filled in.
  - **Camera** (`camera: { follow, view }`): the renderer shows at least `view` cells and keeps
    the followed entity in the middle, stopping at the map's edges.
  - **`data`**: read-only tables for the rules (foes, prices). `grid.blocked` now carries the
    `blocker`; `cell(x, y)`.
    The state gained `map`, `stash` and `messages`, so every fingerprint in the determinism test
    changed with it. The RPG is tested by a scripted hero that finishes the quest
    (`tests/dawn-bell.test.ts`), not by search.
    Not done: tiles are still coloured shapes (sprites are next); one tile is one entity, which is
    simple but heavy for large maps; no saving; no party, magic or equipment beyond one blade;
    touch has no way to walk continuously.
- 2026-12-03 — **Sprites and sprite animation (the start of M3's assets).** A game may declare
  `assets.sheets` (an image cut into equal cells) and a view may name a `sprite`: one frame, a
  list played at `fps`, or — with `by` — frames chosen by a component's value, which is how the
  hero faces the way it walks. `animate: "moving"` plays only while the entity is between
  cells. The shape and colour stay in every view: they are what shows before a sheet loads,
  and all a headless run ever needs.
  - Animation time belongs to the renderer. The simulation never sees a frame number, so
    sprites change nothing about determinism; the only state added is what the script itself
    keeps (`facing`, set by a rule).
  - `mountGame` takes a function from a sheet's `src` to a URL; the playground builds it from
    `games/*/assets/`. A hosted service will pass its own.
  - The Dawn Bell's art was made with an image generator: three pictures, their prompts beside
    them (`games/dawn-bell/assets/source/`), cut into sheets by
    `scripts/make-art.py`. Generated sheets are not exact grids — the hero came back
    as six poses a row, with lines between cells — so the script finds figures by outline.
    - All five games now draw from sheets, one generated picture each for the four older ones.
      A vanishing sprite flashes as its own white outline; in a game with a clock a walking
      sprite crosses a cell in one tick. Lessons for prompts: say what the legs do in each frame;
      ask for "no soft glow"; and keep the background colour away from the palette — a violet
      pebble was first eaten as magenta.
      Not done: no per-frame durations, no one-shot
      animations (an attack, a chest opening); a sprite fills one cell, so nothing is taller than
      its tile; the message window has no portraits.
- **Three action genres, and what the engine needed for them.** Each is an original game in its
  genre — its own name, art and levels — not a copy of the game that made the genre famous.
  - **Stoneloft** (falling blocks). New in the grid kit: `grid.shift` moves a group as one piece
    or not at all (`far` drops it all the way), `grid.turn` gives it a quarter turn with an
    optional nudge sideways, `grid.stamp` draws a shape from rows of text in `data`, and
    `grid.clearLines` removes full rows and lowers the rest. The piece set is the game's data.
  - **Moth Watch** (fixed shooter). No new kit: the formation is one `grid.shift`, shots are
    `grid.step` that report what blocked them. New in core: `pick(list)`, `alive(entity)`,
    `mapWidth()`, `mapHeight()`. Two rules can catch the same collision in one tick; `alive`
    is how a rule declines the second report.
  - **Juniper Hop** (run and jump). A third kit, `physics`, in cells and seconds. A body has a
    box (`w`, `h`), and optionally a `mass`, `bounce`, `friction`, its own share of gravity, and a
    motor: `drive` is the sideways speed it wants, `accel` / `airAccel` how fast it gets there.
    `physics.step` moves every body for one tick, in sub-steps short enough that nothing passes
    through anything. Bodies stop against `solid` cells, the top of `oneWay` cells, and
    `kinematic` bodies (moving platforms, which carry whoever stands on them). Bodies that both
    have a mass push each other apart by mass and share their speed — a log can be pushed and
    stood on. It reports `physics.hit { side, into, speed }` and `physics.contact { other, side }`,
    and writes back `grounded`, `air` (ticks since leaving the ground) and `standing`.
    The jump is the script's: the press is remembered for a few ticks, it still counts just after
    running off an edge, and letting go early cuts it short. Numbers are checked against the
    formulas of motion in `tests/physics.test.ts`. Positions are rounded to 1/4096 of a cell so
    states stay equal on every machine. The renderer draws a body between ticks at an even pace.
    (The first version was a per-tick move with a fixed jump; the user asked for real physics.)
  - Shell: a button may claim an arrow key (Up to jump or turn); a direction tapped and released
    between two ticks still reaches the next tick; each tick carries the buttons being held
    (`event.buttons.jump`), from the keyboard or the on-screen button.
  - None of the three can be searched move by move. `tests/bots.ts` holds players that know a
    genre — one stacks blocks by trying every placement, one runs and jumps by keeping the lines
    of play that got furthest — and the shooter is played by `playBest`. Every level is still
    won headlessly before it ships. The bots found two bad levels: a pit one cell too wide, and
    a ledge that a jump bumped into.
  - Not done: no slopes, no rotation, boxes only; bodies without a mass pass through each
    other (they are only reported); the hare has no second life or checkpoint;
    Moth Watch has no bonus flyer; Stoneloft shows the next piece by name only. The whole test
    suite now takes about 50 s, mostly the bots.
- **More levels for sharing.** Lantern Keeper 4 → 8, Mosaic Drop 5 → 8, Pebble Pop 5 → 8,
  Glowroot 4 → 7. Candidates came from random generation filtered by the solver (Mosaic Drop,
  Pebble Pop) or were drawn by hand and solved (Lantern Keeper, Glowroot); four-lantern rooms
  were dropped because the search did not finish in test time.
- **Grove Doubles** (slide and merge). Every stone slides at once; equal stones that meet become
  one of double the number; a new stone appears after each slide. Its own take: standing stones
  that block the way, boards of different sizes, and a goal per level (64 up to 2048).
  New in the grid kit: `grid.slide { entity, dir, merge }` — the kit moves and joins, and reports
  `grid.merged`; doubling and scoring are a rule — and `emptyCells()`. The loss test is the
  script's: no empty cell and no `groups('stone', 'value', 2)`. The numbered stones are drawn by
  `scripts/make-art.py` with Pillow rather than generated, because a number must be exact.
  `playBest` on the score wins every level, the last after about 1600 moves.
- **Three games as a test of how general the engine is**: Harbour Fresco (a picture cut into
  squares, slid through one gap; 6 levels), Glassworks (ball and paddle; 4 levels) and Ivory Pairs
  (layered tiles taken away in matching pairs; 4 layouts). The measure was how much of `src/` each
  one needed:
  - Harbour Fresco: **nothing**. Rules, `emptyCells()`, `grid.step`, a sprite chosen `by` a
    component. Its levels are shuffled from the finished picture, so they can always be solved.
  - Ivory Pairs: no kit code. Layers are a component (`z`); "can this tile be taken" is an
    expression. The one addition is a view option, `lift { by, dx, dy }`, which draws an entity
    moved and nearer by a component — several entities in one cell had no way to be seen.
  - Glassworks: no kit code either — the physics kit already bounces a body (`bounce: 1`,
    `gravity: 0`). Added `sqrt()`, and `update` now treats a new `pos` nearby as a move rather
    than a jump (the marble riding the tray flashed every tick).
    For the tests: `solve` takes `inputs` to search with some of the controls only, and two more
    bots (`keepUp`, `takePairs`). What the engine still lacks to make this the rule rather than
    luck is listed in the reply that came with this change: text drawn in the world, arithmetic
    over lists, functions defined in a script, timers, and checking names inside expressions.
- **The seven general building blocks** named after the three games above, so that the next game
  is a script and not a change to a kit:
  1. _Lists and numbers_: list literals, `range`, `map`, `sum`, `sortBy`, `most`, `least`,
     `reverse`, `last`, `concat`, `contains`, `unique`, `clamp`, `round`, `ceil`, `sign`; `count`,
     `any`, `all`, `filter` and `each` now go through any list, not only entities.
  2. _Functions and procedures defined in the script_ (`functions`, `procedures`, the `call`
     action), each seeing only its arguments, the state and `data`; nesting is capped at 40.
  3. _Text in a view_: `view.text { value, color, size }`, also inside `states`.
  4. _Timers_: `after` and `cancel`, kept in `state.timers` and counted down by `tick`.
  5. _Names checked at load_ (`src/check.ts`): an unknown name in any expression, a call with the
     wrong number of arguments, an unknown procedure — each with its path and what is allowed.
     This was the "names inside expressions" item planned for M1.
  6. _Entities of several cells_: the component `cells { w, h }`, honoured by `at`, `on`,
     `emptyCells`, `grid.step`, `grid.fall`, `grid.shift`, the renderer and the pointer.
  7. _More input_: `pointer.hold`, `drag.path`, `aim`.
     Used in the shipped games so that each is exercised for real: Ivory Pairs (functions, a
     procedure, `most`), Harbour Fresco (a function; the Numbers button shows `text`), Glassworks
     (the tray follows the pointer), Lantern Keeper (a bench of two cells, level 9). Fingerprints:
     only Harbour Fresco's changed, because it gained a variable and a button.
     Still open: the event names in `on` are not checked; `grid.slide`, `grid.turn`,
     `grid.closeGaps` and `grid.clearLines` treat every entity as one cell; no shipped game uses a
     timer, a long press or a dragged path yet.
- **Six more games, each a script alone** — the test of the building blocks above. None added
  an action or a function to a kit:
  - _Ninefold_ (number placement; 7 boards from 4×4 to 9×9, each with one solution): beds of any
    size from two variables; the clash test is a function; the number keys are entities.
  - _Letter Loom_ (find the hidden word; 6 levels of 4, 5 and 6 letters): the marking rule for
    repeated letters is two `count`s over `range`; the keyboard on screen is drawn by the level.
  - _Bramble Patch_ (count what is hidden; 5 fields, some not rectangular): brambles are sown on
    the first dig, away from it; the dig spreads through an event per square.
  - _Ivy Trail_ (a vine that grows; 5 gardens): the first shipped use of a timer (`after … repeat`).
  - _Millrace_ (turn the pipes; 6 boards): which sides a pipe opens is a table in `data`; water
    spreads through an event per pipe; pieces are drawn by `scripts/make-art.py` so ends meet.
  - _Orchard Tumble_ (falling pairs, chains): every level asks for a chain of a given length;
    timers pace a chain so each step is seen — tumble, a pause on the four about to go, pick.
    What the engine did gain is general: `controls.typing` (`input.key`), text functions (`chars`,
    `length`, `upper`, `lower`, `join`, `slice`, `number`), `text[i]`, `table[name]`, and a right
    click as a hold. Each game has a bot in `tests/bots.ts`; Bramble Patch's levels are seeds that
    its counting bot clears without a wrong guess.
- **A pass for quality, phone first.**
  - _Art_: every game but the RPG was repainted (smooth, 128-pixel cells; `pixelated` keeps Dawn Bell's hard
    pixels). Ivory Pairs now uses a mahjong set drawn by `make-art.py`; Harbour Fresco has a new painting.
  - _Levels_: 180 in all (were 99). Mosaic Drop 30, Lantern Keeper 20, Ninefold 16, Letter Loom 24 (all five
    letters, from a list of 250 words), Millrace 12, Ivy Trail 10, Ivory Pairs 10, Bramble Patch 8 — each
    generated and then won by the solver or the game's bot. Grove Doubles has no levels and no end.
  - _Phone_: the playground is one column — a grid of games, then a game filling the screen — with a direction
    pad, large buttons and folded instructions (`src/player.ts`, `playground/style.css`).
  - _Pantry Run_ (a maze with hunters, 6 levels) — the nineteenth game, again a script alone: each cat's habit
    is one expression (`least(ways(c), dist(…))`), a bell turns the hunt round, and a bot that looks a few ticks
    into the exact simulation wins every level.
- **Generalising, after a review of the language** (`GENERALIZATION_PLAN.md`; phase 1, and what three new
  genres needed of phases 2 and 3).
  - _Checked before play_: a game may use only what its listed kits define (`kits` may be empty: the core alone);
    every event must have someone who raises it and a rule that waits for it; what a procedure sets, sounds and
    spawns is checked like a rule's. All nineteen games passed unchanged.
  - _Bounded_: a text is at most 16384 characters, a map 4096 entities, a state 4 MB of JSON; the cache of
    parsed expressions is bounded.
  - _Language_: `state` holds lists and records; records `{ x: 1 }`; text escapes; a function of each item
    (`c => …`, so one list can be gone through inside another) and `fold`; `shuffle`, `put`, `indexOf`, `keys`,
    `values`, `merge`; a `let` action. Trigonometry was left out on purpose: its last bits differ between
    engines, which would break "the same inputs give the same state".
  - _World and interface_: a level may be an empty `board`; `say` can raise an event once read (`then`); `ask`
    can make its choices from a list, and a choice's event can carry values; `random: 'fresh'` lets the shell
    pick the seed of each play (kept with the session for a replay); sounds can be tunes (`notes`) and hiss
    (`noise`), and `music` names the sound that plays behind the state.
  - _Three games_ (22 in all): **Backroom Blackjack** (no kit at all; 3 tables), **Backroom Draw Poker** (hand
    ranking as a dozen script functions; 3 tables) — both won by a bot that tries every line of a hand — and
    **霧笛の夜**, a sound novel whose story is a table of data (17 scenes, 4 endings), searched by the solver.
- **The rest of phases 2 and 3 of that plan.**
  - _Language_: `sin`, `cos`, `atan2`, `pi`, `hypot`, `pow` — worked out by series from + − × ÷ and the square
    root alone, so their digits are the same on every engine (which is what had kept them out); `push`,
    `removeAt`; `break` ends an `each`, `return` a procedure or a rule. A `let` that names an outer `let` again
    inside an `if` or `each` is refused when the game is loaded: the first script written with it made exactly
    that mistake, silently.
  - _Interface, beside the board and not on it_: a button can have `when` (it is there only then, and a press at
    another time does nothing), a label with `{expressions}`, and `release` (`input.release`, for a throw charged
    while held); a HUD read-out can be a gauge (`bar`) and have `when`; `toast` shows a notice for a moment without
    stopping the game (like a sound, it is not state); `panels` are lists of buttons made from the state
    (`input.pick` raises the item's event with what it carries); `say` and `ask` can show a `portrait` from a
    sheet. The solver tries only the buttons and panel items that are there.
  - _Continuous pointer_: `controls.drop` sends `input.drop { from, to }` in the units of `pos`, not whole cells,
    and the shell draws the entity under the pointer on the way.
  - _Frost Bowl_ (the twenty-third game, 4 rinks): stones pulled back and let fly over ice, with the slide, the
    walls and the knocks off other stones as arithmetic in a procedure — no kit. Won by a bot that tries a fan of
    throws in the exact simulation. Blackjack's stake is now a panel and both card games show only the buttons
    that apply; the novel's keeper and captain speak with their faces.
- **Generalization, phases 4 and 5** (GENERALIZATION_PLAN.md):
  - _How a thing looks_: a view takes `angle`, `scale`, `opacity`, `flipX`, `flipY` (expressions of the entity,
    also inside `states`), a `bar` gauge over the entity and `stand`; `pos` may carry a height `z`.
  - _Camera_: `camera.zoom` is an expression, `camera.tilt` shows the board leaning (a perspective camera),
    `follow` is optional; `shake` is an action whose strength comes back from `dispatch` like a sound — never
    state. Aimed ticks carry `pointerDown`.
  - _Thistle Drift_ (the twenty-fourth game, 4 levels): a glider that turns by an angle and throws sparks the way
    it points, at gloom that closes in from every side — no kit, positions in fractions. Won by a bot that turns
    and shoots. Frost Bowl's rink now leans and its aim marker turns.
  - _Speed_: look-ups made inside one expression share an index (`select` by archetype, `at`/`on` by cell) that
    is dropped when the expression ends, so it cannot go stale; `dispatch` writes the state out once instead of
    twice and remembers what it wrote. Dawn Bell's `dispatch` went from 0.57 to 0.25 ms. No fingerprint changed.
  - _For the author_: `yarn docs` writes `docs/game.schema.json`, `docs/level.schema.json` and
    `docs/AUTHORING.md` from the schema and the registry, with an example that is loaded and solved; a test fails
    when they fall behind or a function or action is not described.
  - _Measuring_: `judge` (`src/judge.ts`) says whether a game loads, starts and can be played without a rule
    failing, in words its author can act on. `yarn eval --dir games` judges games on disk;
    `yarn eval --generate` asks Claude for each kind in `eval/prompts.json` and reports how many pass at the
    first attempt and after being shown their problems. The generating run has not been made yet: it calls the
    API and costs money.
  - Not done from that plan: state that is copied only where it changed (the clone is still whole), 3D models
    and lights (M8), and a first measured one-shot rate.
- **M8 begun — a first game in three dimensions** (Larkspur Rally, the twenty-fifth game, 3 circuits):
  - _Solid shapes_: `box`, `sphere`, `cylinder`, `cone` stand on the ground under a fixed light, with `height` and
    `width` beside `size`; an `inner` shape sits on top (a cabin, a crown of leaves). Seen from straight above
    they are their footprints, so they work under every camera.
  - _A camera that chases_: `camera.chase { angle, distance, height }` stands behind the followed entity and
    looks the way an expression of it points; the ground then reaches to the horizon and `theme.sky` fills the
    rest. `stand` pictures turn to face it. All of this is the renderer: `dispatch` and the state are untouched,
    and no fingerprint changed.
  - _The game_: three laps against two rivals round lanes laid as rectangles of road. No kit: a heading, a speed,
    `cos` and `sin`, grass that slows, trees and bales that stop, cars that push each other apart — all in the
    script. The rivals drive by the same marks the laps are counted by. Won by a bot that steers at the next
    mark, goes round whoever is in its way and brakes for sharp turns.
  - Not done: a third axis in the grid and physics kits (layers, `above`/`below`), models (ShapeScript, M5),
    shadows, a camera that hides what stands between it and the player, a look control for a first-person view.
- **Feedback on the games themselves — the interface belongs to each game**:
  - _Placement and look_: read-outs, buttons, panels and Undo/Restart take a `place` (eight edges and corners) and a
    `size`; buttons a `shape` and `color`; `theme` a `font`, colours for labels and buttons, a button shape and a
    kind of read-out. The board is drawn in the room left over. All twenty-five games were given their own.
  - _Pebble Pop is played for a score_: a new beach on every play, an outcome that is `end` rather than won or lost,
    a best kept by the shell (`best`), and `pop` — the points of a move shown where it was made.
  - _Letter Loom takes only words_: a lexicon of 8,636 five-letter words (from the public-domain ENABLE list).
  - _Ninefold is nine by nine from the first level_ (seven new puzzles with one solution each).
  - _Ivory Pairs has tall tiles, each layer half a tile across the one below_ (a tile rests on four); `things` may
    lie between cells, a picture may be taller than wide. Ten new layouts, each dealt so that it can be cleared
    and cleared by the bot.
  - Fingerprints of ivory-pairs, ninefold and pebble-pop changed, on purpose.
  - Not done: the request to bring in the levels of an existing open-source game under its name (see open
    question 5: shipped games stay original takes; more levels come from a generator checked by the solver).
- 2026-12-05 — **Sounds by JingleScript.** `sounds` takes `sfx` and `jingle` beside `tone` and `notes`, checked at load
  by JingleScript itself (synthesized instruments and effects only: nothing is fetched), made into audio in a worker by
  the browser and never by the simulation; `sound` takes `pitch` and `gain`, which leave `dispatch` as `tuned`. Foghorn
  Night (the sea, the horn, the knock, both moods), Rustvault (the tools, the blast, doors, what is found), Orchard
  Tumble (a chain rings higher at every link) and Juniper Hop use them. Not yet: recorded instruments (where from, and
  what when it fails). The user has listened to the effects and found them good.
- 2026-12-05 — **Background music.** Eleven games have a tune of their own, original and written as chords and a melody
  in `scripts/make-music.py` (Larkspur Rally, Juniper Hop, Orchard Tumble, Mosaic Drop, Pantry Run, The Dawn Bell — the
  road and the fight —, both back rooms, Yewgate, Thistle Drift, Stormglass Run), and the shell a Sound on/off button.
  The tunes have been measured, not yet listened to.
- 2026-12-06 — **Making and sharing, for anybody** (`SHARING_PLAN.md`). `/make` turns any assistant's answer into a
  game checked and played at once; **Share** keeps it at an address nobody can guess (`/p/<id>`): no list, not indexed,
  the maker's name as they gave it, a notice that it is a user's, a report button, and a key that takes it down. `/mcp`
  is the same service as an MCP server with an MCP Apps view, so that ChatGPT or Claude makes a game and it is played
  in the conversation. On Cloudflare Pages Functions with a KV namespace; deployed to a preview address only
  (`share-preview.mulmogames.pages.dev`), not to the site. Not yet: tried in ChatGPT or Claude by a person; the keeper's
  token set (so `/admin` answers nobody); a limit by user rather than by address for what comes through an assistant
  (all of ChatGPT is a few addresses); sign-in; how long an unplayed game is kept.
- 2026-12-06 — **Pictures a script draws.** A shared game is played with no file fetched, so a story made through an
  assistant had no pictures. A sheet may now be `draw`: cells of shapes (rect, circle, ellipse, polygon, line, an SVG path,
  text) with shaded fills, painted on a canvas and used wherever a sheet is — sprites, a story's scene, a face beside a
  line. Still data: nothing is uploaded and nothing fetched. The view inside an assistant is marked "MulmoGames" and shows
  the game's data on request. Not yet seen: how well an assistant draws with it.
- 2026-12-05 — **After two reviews of the 3D work** (Codex on the code, Gemini on how far the language reaches).
  - Fixed: `pads` with `look` in one tick; the trigger let go when pointer lock is lost; the shell's clock, which played
    no tick at all on a machine slower than four ticks a picture; a shake through the hero's own eyes.
  - Added, all general: groups of parts and `glow` in a model; a part's `when`; `look.second` and `look.when`; `ray`'s
    `through`; a level's `scene`; `?seed=` for the first play of a game dealt afresh. Rustvault uses each (glass in the
    Press Hall, three levels with their own dark, one model a gun).
  - Left for the game that needs them, by decision: looking up and down (it will be a field beside `event.look`, which
    stays the turn sideways), rays and floors with height, camera modes apart from `chase`, ShapeScript as a model.
- 2026-12-05 — **Models, textures and a shooter: thirty-six games** (270 levels).
  - Engine, all general: `assets.models` (things built of solid parts, with parts that swing or spin on the renderer's
    clock) and a view's `model`; `texture` on a `square`, a solid shape, an `inner` and a model's part; `theme.ground`,
    `theme.ceiling`, `theme.fog`; `camera.chase.fov`; `controls.look` (`event.look`: pointer lock, or a finger dragged);
    in the physics kit `ray` (a shot, a line of sight) and bodies with `middle: true` (a world seen from above).
  - _Rustvault_ (a first-person shooter, five levels): looking, walking, hit-scan shots, three tools, key cards and
    doors, barrels that go up in chains, and three kinds of machine that wake on sight or on a shot heard and find
    their way with `wayTo` — all in the script. Won by a bot that finds its way by the map and turns at inhuman speed:
    how hard it is for a person is not tested.
  - _Larkspur Rally_ now has models (buggies with turning wheels, trees, bales, flag posts), a textured road and
    fields, and haze. Its rules are untouched; its fingerprints did not change.
  - Textures are made by `scripts/make-textures.py`, not painted: tileable by construction.
- 2026-12-04 — **Ten more games, thirty-five in all** (265 levels), each made to prove something the first
  twenty-five did not. Drawn with shapes for now; painted art is still to do.
  - _Hearthfrost_ (a board game against the Frost): the opponent's look-ahead, up to three moves, is functions in
    the script. No engine change.
  - _Kiln Hollow_ (a dungeon crawl): floors dug by the script from the play's seed, fog of war, an inventory panel;
    `wayTo` in the grid kit finds a creature's way. Only each level's default floor is proven winnable.
  - _Rime Road_ (tower defence): dozens of creatures on a clock, paths traced from the map, building by spending,
    waves on timers. No engine change.
  - _Saltmarsh Patience_: dragging a card and a run of cards (`controls.drop` with `when` and `with`). Only each
    level's default deal is proven winnable.
  - _Dripstone Chimes_ (rhythm): one list in `data` drives both the tune and the marks; the shell's clock follows the
    page's time and tick sounds are scheduled on the audio clock. Nobody has listened to it yet.
  - _Yewgate_ (a maze seen from inside): `camera.chase` with `level`, `distance: 0`, and `when` for the map from above.
  - _Stormglass Run_ (a scrolling shooter): a camera following an entity the script moves; about 290 entities in a
    tick of under a millisecond; `event.held` for diagonals.
  - _Fernwick Glasshouse_ (management): an interface of panels made from the state; `enabled` on buttons and panel
    items; `layout: "list"`.
  - _Scuttle Cove_ (two players on one screen): `controls.pads`, `event.dirs.<name>`, two pads held by two fingers,
    `turned` read-outs; alone it is played against a rival in the script.
  - _Thimble Sampler_ (picture logic): a level is only the picture; the clues are counted by the script
    (`grid.grow` makes the margin); `vetLevel` proves a level has exactly one solution — what a level-submission
    service would call.
  - Not done: a game needing bodies that turn (pinball, toppling stacks) and online multiplayer.
- **Spoken lines** (`YOMISCRIPT_PLAN.md`, phase 1 and part of 2): `voices`, and `yomi` / `voice` on `say` and `ask`, checked
  at load by YomiScript's parser; the browser speaks them with Kokoro-82M (`@yomiscript/kokoro`, `onnxruntime-web`) in a
  worker, makes every written-out line ahead of time and keeps it. The Dawn Bell and Foghorn Night are spoken (their
  fingerprints changed with that); a Voice button turns it off. The guide and the MCP server tell an AI to voice a
  role-playing game or a story, and to give every game background music.
  - Not done: the words lit as they are spoken, a mouth that moves (`times`), and the voice inside an assistant's
    conversation — the model would have to come from this site's own origin (phase 3). Nobody but a headless browser
    has listened to a whole game yet; lines with numbers in them (a fight's) are not spoken.
