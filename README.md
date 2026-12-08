# MulmoGames

Browser games that an AI writes — in **MulmoGameScript**, a JSON language made for that purpose — and
the engine that checks, play-tests and plays them.

**Play them in your browser: [mulmogames.pages.dev](https://mulmogames.pages.dev/)** — nothing to install.

```
request ─► LLM ─► game (MulmoGameScript JSON) ─► check + headless playtest ─► play in the browser
                                                                        └─► share ─► URL
other creators ─► LLM ─► level (JSON, data only) ─► check ─► added to the shared game
```

This repository holds the language, the engine (TypeScript, three.js), a playground, and thirty-six
original games with 270 levels that exist to prove one engine plays them all — with no line of
game-specific code in it.

**Status: an early prototype.** The format is `mulmogamescript/0` and will change. The sample games are
playable at the link above; nothing is published to npm, and the service for sharing your own games,
described below, is not built yet.

## Why this exists

### An AI can already write a game. That is not the problem.

Ask a current model for a game and it will hand you a few hundred lines of JavaScript that mostly
run. The trouble starts the moment you want to do anything with that game beyond looking at it once
on your own machine:

- **You cannot safely run a stranger's game.** Generated JavaScript is a program with the full power
  of the page it runs in. A place where people share AI-made games would be a place where people
  run each other's arbitrary code.
- **Nobody knows whether it works.** A program that starts is not a game that can be won. Models
  routinely produce levels that are impossible, rules that deadlock, and loops that freeze the tab —
  and neither the model nor the person who asked finds out without playing through by hand.
- **The model gets no useful answer back.** When generated code fails, the feedback is a stack trace
  from somewhere inside it. There is nothing that says _what_ in the design is wrong, in terms the
  model can act on.
- **Nothing can be built on top of it.** Every generated game is a one-off with its own structure.
  You cannot add a level without reading its code, verify a high score without trusting the
  browser that reported it, or undo a move unless that particular game happened to implement undo.

These are not failures of the model. They follow from the choice of output: general-purpose code
written for a person to read and maintain. An AI does not need that.

### So the script is the product

MulmoGameScript is the answer to one question: _what should an AI write, if the result has to be
checked, play-tested, shared and extended by people who never see it?_

A game is a JSON document of **data and declarative rules** — `on` an event, `when` a condition
holds, `do` these actions. There is no embedded JavaScript and there never will be. A rule can only
call what the engine has registered. Everything else follows from that one decision:

| Because a game is…                 | …the engine can                                                                                           |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------- |
| data, not code                     | run a game written by anyone, in anyone's browser, without trusting its author                            |
| bounded (a work budget per input)  | stop a runaway script and report it instead of hanging the player's tab                                   |
| deterministic and headless         | play it without a screen: a solver or a bot **wins every level before it ships**                          |
| plain JSON state                   | give every game undo, restart, replay and snapshots for free                                              |
| checked against a schema and names | tell the model exactly where it went wrong — a path, what was found, what is allowed — so it fixes itself |
| split into game and level          | accept new levels from strangers: a level is a map and starting values, and **cannot add behaviour**      |
| replayable from its inputs         | verify a score by replaying the inputs, instead of believing the number a browser sent                    |

The language is judged by one measure: how often a model gets a game right on the first try, and
how precisely the checker tells it what to mend when it does not. Humans are not expected to write
it. They ask for a game.

### Where it is going

MulmoGameScript belongs to a family of script languages with the same premise — the script is the
product, the author is an LLM, the runtime plays it faithfully: MulmoScript (presentations and
video), [JingleScript](https://github.com/receptron/jinglescript) (music and sound effects),
[AvatarScript](https://github.com/receptron/avatarscript) (characters), ShapeScript (3D models).

The plan (in [PLAN.md](PLAN.md)) is that:

- a game is **created by asking for it** inside MulmoClaude or MulmoTerminal, through one tool;
- a shared game has **a URL, and players need only a browser**;
- **every game is a small platform**: other people ask their AI for new levels of a game they like,
  and those levels are safe to accept because they are data;
- **every game is a small social place**: players compete on score and speed, per game and per
  level, with results the server can verify.

None of that is possible with generated JavaScript. All of it becomes ordinary engineering once the
game is a document the engine understands.

### Why thirty-six games

A language like this is only convincing if it is general. It would be easy to build an engine with
a "box-pushing mode" and a "falling-blocks mode" and call the configuration a script. The games in
this repository are the evidence that this is not what happened: they cover turn-based puzzles,
real-time action, physics, cards, a story, an RPG, a board game whose opponent thinks in the script, a
dungeon the script digs afresh each play, tower defence, a rhythm game, a game for two on one screen, and three
games in 3D — one of them a shooter walked through its own eyes, its models and textures declared in the script —
and **the engine contains no code
for any of them**. When a game needed something new, the engine gained a general action or function
— or the game expressed it in its own rules.

## What a game looks like

The whole behaviour of Lantern Keeper, a box-pushing puzzle, is a handful of rules like these:

```json
{
  "rules": [
    { "on": "input.move", "do": [{ "grid.step": { "entity": "'keeper'", "dir": "event.dir", "push": 1 } }] },
    { "on": "grid.moved", "when": "is(event.entity, 'keeper')", "do": [{ "set": { "moves": "moves + 1" } }, { "sound": "step" }] }
  ],
  "outcomes": [{ "result": "win", "when": "count('lantern', !on(it, 'pedestal')) == 0", "message": "Every lantern is lit." }],
  "levelChecks": [{ "check": "count('keeper') == 1", "message": "A level needs exactly one keeper (k or K)." }]
}
```

and a level is a map in the game's legend:

```json
{
  "format": "mulmogamescript-level/0",
  "game": "lantern-keeper",
  "title": "First Light",
  "map": ["#######", "#.....#", "#.k.o_#", "#.....#", "#######"]
}
```

Expressions (`count('lantern', !on(it, 'pedestal')) == 0`) are a small language with no assignment,
no loops and no access to the host. A game also declares its own interface — where each read-out and
button sits, its font, colours and button shapes — so games do not all look alike.

The full reference, written for a model to read, is [docs/AUTHORING.md](docs/AUTHORING.md); the JSON
Schemas are [docs/game.schema.json](docs/game.schema.json) and
[docs/level.schema.json](docs/level.schema.json). All three are generated from the engine's own
schema and registry, so they cannot drift from it.

## How it is built

Three layers, with the trust boundary between the second and the third:

1. **Components** — plain data on entities (`pos`, `solid`, `pushable`, anything a game invents).
2. **Kits** — trusted engine code that registers actions and functions: the core, `grid`,
   `platform` and `physics`. A new genre is a new kit.
3. **Rules** — MulmoGameScript: untrusted, written by an AI, able to call only what a kit registered.

`dispatch(game, state, input)` is a pure function: the same game, level and inputs give the same
state on every machine. There is no `Math.random`, no clock and no DOM anywhere in the simulation;
randomness comes from a seeded generator kept in the state, and real time arrives as fixed ticks.
The renderer (three.js) is a function of state and holds no game logic, which is why 3D is a camera
and some shapes rather than a second engine.

## The games

All are original takes on a genre, with their own names, art and levels. Every bundled level is won
headlessly in the test suite — by a generic solver, or by a bot for its genre — before it is allowed
in.

| Kind                       | Games                                                                                                                                    |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Turn-based puzzles         | Lantern Keeper, Pebble Pop, Mosaic Drop, Harbour Fresco, Millrace, Grove Doubles                                                         |
| Logic and words            | Ninefold, Bramble Patch, Letter Loom, Ivory Pairs, Thimble Sampler (picture logic)                                                       |
| Falling pieces             | Stoneloft, Orchard Tumble                                                                                                                |
| Real-time action on a grid | Ivy Trail, Pantry Run, Moth Watch, Glowroot                                                                                              |
| Physics and free movement  | Glassworks, Juniper Hop, Frost Bowl, Thistle Drift, Stormglass Run (a scrolling shooter)                                                 |
| Cards                      | Backroom Blackjack, Backroom Draw Poker, Saltmarsh Patience                                                                              |
| Against an opponent        | Hearthfrost (a board game; the opponent's look-ahead is in the script), Scuttle Cove (two players on one screen, or one against a rival) |
| Strategy and management    | Rime Road (tower defence), Fernwick Glasshouse (running a small glasshouse)                                                              |
| Story and role-playing     | Foghorn Night (an interactive story, told in Japanese), The Dawn Bell, Kiln Hollow (a dungeon dug anew each play)                        |
| Music                      | Dripstone Chimes (a rhythm game)                                                                                                         |
| Three dimensions           | Larkspur Rally (models and textures), Yewgate (a maze seen from inside), Rustvault (a first-person shooter)                              |

The Dawn Bell and Foghorn Night are spoken: their lines carry YomiScript (`yomi`), and the browser makes the voices itself
(Kokoro-82M, fetched once — about 160 MB — and kept); the Voice button beside the levels turns it off.

Larkspur Rally and Rustvault are drawn with models built of solid parts and with textures, both declared in the
script (`assets.models`, a view's `texture`); the textures are made by `scripts/make-textures.py`. Ten of the newer
games are drawn with plain shapes for now; the others have painted art.

## Try it

Node ≥ 22.18 and yarn 1. TypeScript runs directly; there is no build step for the library.

```sh
yarn install
yarn dev                 # the playground: every game under games/ is picked up
```

```sh
yarn test                # all tests, including winning every level headlessly
yarn e2e                 # Playwright plays each game in Chromium (yarn playwright install chromium once)
yarn run check           # everything CI runs: format, lint, typecheck, tests, browser tests
yarn docs                # regenerate docs/ from the schema and the registry
yarn eval --dir games    # judge games on disk: do they load, start, and play without a failing rule?
```

`yarn eval --generate` asks Claude to write games from the prompts in `eval/prompts.json`, judges
them and lets the model mend what the checker reports. It calls the Claude API and costs money.

## Make one and share it

A game is data, so one that a stranger made is safe to open. The site has three ways in, all the same service:

- **`/make`** — describe a game to any assistant (the page writes the request), paste its answer, and it is checked
  and played at once; what is wrong is given back in words to hand to the assistant. **Share** puts it at an address.
- **`/p/<id>`** — a shared game, played from its address. There is no list of shared games: an address nobody can
  guess is the only way in, it is not indexed, and the page says who claims to have made it and that MulmoGames did
  not. Anybody can report it; whoever shared it holds a key that takes it down.
- **`/mcp`** — the same for an assistant itself, as an MCP server: it reads the guide, writes a game, has it checked
  (`check_game`), shows it to be played **inside the conversation** (`play_game`, an MCP Apps view) and shares it when
  asked (`share_game`). Add `https://<site>/mcp` as a custom MCP server in ChatGPT or Claude (no sign-in).
- **`/mcp/novel`** — the Sound Novel Maker: the same server for one kind of work. An assistant connected to it is told
  only how a sound novel is made — a whole one to copy, whose story is a table of scenes, lines, choices and endings —
  and its story is checked as a story (a choice that leads nowhere, a scene nothing reaches). Add
  `https://<site>/mcp/novel` in place of `/mcp` for an assistant that should make sound novels.

A shared game is played with no picture fetched for it and its words only ever shown as text: it asks nothing of any
other site. The service is `share/` (plain request-and-response code, tested with a Map), run on Cloudflare Pages by
`functions/` with a KV namespace (`wrangler.toml`); the keeper's token for `/admin` is the project's `ADMIN_TOKEN` secret.

## Where things are

```
src/            the engine: schema, expressions, registry, kits, solver, renderer, browser shell
games/<id>/     game.json, levels/*.json, assets/
playground/     the site: the games (index), make, play (/p/<id>), view (inside an assistant), admin
share/          the sharing service and the MCP server; functions/ runs them on Cloudflare Pages
docs/           the authoring guide and JSON Schemas (generated)
tests/, e2e/    unit tests, level-solving tests, genre bots, browser tests
PLAN.md         the brief: principles, milestones, open questions, progress
```

## Licence

MIT.
