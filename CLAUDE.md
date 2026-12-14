# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

MulmoGameScript is a script language for games that an **AI writes**, and a browser engine that plays
it. **PLAN.md is the brief** — read it first: it holds the design principles, the format, the
milestones (M0 done; M1–M8 ahead), the open questions (ask the user about those, don't guess) and
a Progress section to keep up to date. Sister projects with the same conventions live beside this
repo (`../jinglescript`, `../avatarscript`); look there when unsure about setup.

## Commands

Package manager is **yarn 1** (add dependencies with `yarn add`, not by editing package.json).
TypeScript runs directly — there is no build step for the library.

- `yarn test` — all tests (about 50 s; the level-solving tests dominate)
- `yarn vitest run tests/expr.test.ts` — one file
- `yarn vitest run -t "pushes one lantern"` — tests whose name matches
- `yarn typecheck` — `tsc --noEmit`; covers `src`, `tests`, `playground`, `e2e`, `scripts` only (add a new top-level
  folder of `.ts` to `tsconfig.json` or nothing checks it)
- `yarn lint` — eslint; every warning is an error. It also guards determinism: no `Math.random`,
  clock or DOM in the simulation (everything in `src/` except `src/render/` and `src/player.ts`)
- `yarn format` / `yarn format:check` — prettier (160 columns)
- `yarn e2e` — Playwright plays each game in Chromium against the built playground
  (`yarn playwright install chromium` once); `yarn playwright test -g "Pebble Pop"` for one
- `yarn run check` — everything CI runs and more, in CI's order: CI is a confirmation and leaves out the browser tests
  tagged `@long` (`{ tag: "@long" }`: whole plays, several to a test) and the ones that are one game's own
  (`e2e/<id>.spec.ts`, by its name: `playwright.config.ts`), which are run here. Run it before committing. (Plain `yarn check` is yarn's own
  command, which only verifies `node_modules`.)
- `yarn docs` — rewrites `docs/` (JSON Schemas and `AUTHORING.md`) from the schema and the registry; run it after
  changing either, and describe a new function or action in `scripts/make-docs.ts` — `tests/docs.test.ts` fails otherwise
- `yarn eval --dir games` — judges games on disk (`src/judge.ts`: loads, starts, plays without a failing rule);
  `yarn eval --generate` asks Claude to write games from `eval/prompts.json` (calls the API: ask the user first)
- `yarn dev` — the playground at a vite dev server; every game under `games/` is picked up
  automatically
- `yarn build:playground` — the whole site (`playground/dist`); `yarn build:featured` — the site that shows only what is
  finished (`featured/dist`)

`erasableSyntaxOnly` is on: no enums, no constructor parameter properties. Imports carry the
`.ts` extension.

## Architecture

Three layers, with the **trust boundary between the second and third**:

1. **Components** — plain data on entities (`pos`, `solid`, `pushable`, `falls`, anything a game
   invents).
2. **Kits** — trusted engine code that registers actions and functions (`src/core.ts` for every
   game, `src/kits/grid.ts` for grid worlds, `src/kits/platform.ts` for a grid seen from the side,
   `src/kits/physics.ts` for bodies that move freely: boxes, mass, gravity, platforms). A new genre is a new kit, registered through
   `defineAction` / `defineFunction` / `defineLazyFunction` in `src/registry.ts` and imported for
   its side effect in `src/engine.ts`.
3. **Rules** — MulmoGameScript JSON (`games/<id>/game.json`), untrusted: `{ on, let?, when?, do }`.
   A rule can only call what a kit registered. There is no embedded JavaScript and there must
   never be.

Consequences that span files:

- **No game-specific code in `src/`.** The thirty-six games exist to prove one engine plays them all.
  If a game needs something new, add a general action or function to a kit — or express it in the
  script — never a special case.
- **The simulation is deterministic and headless.** `dispatch(game, state, input)` in
  `src/engine.ts` is pure: it clones the state, drains an event queue through the rules, and
  returns the next state. No `Math.random`, no `Date.now`, no DOM in anything `dispatch` reaches;
  randomness comes from `state.rng` (`randomInt` in `src/types.ts`). State is plain JSON. The
  solver, undo, replay and the planned leaderboard verification all depend on this.
- **Game and level are separate documents.** A level (`games/<id>/levels/*.json`) is a map in the
  game's `legend` plus starting `vars`; it cannot add behaviour. `levelChecks` in the game are
  conditions every level must meet at start.
- **Validation is the schema plus the registry.** `src/schema.ts` (zod) defines the documents;
  expression strings and actions validate against what is registered (`expr`, `actionSchema` in
  `src/registry.ts`), then `loadGame` adds reference checks. Problems carry a path and list what
  is allowed, because the reader is an LLM that must fix its own script. Names _inside_
  expressions are still only caught at run time (planned for M1).
- **Loading a game checks more than its shape** (`src/check.ts`): a function, action or event of a kit the game
  does not list in `kits` is refused (a kit's file starts with `beginKit` and names its events with
  `defineEvents`; `kits: []` is the core alone); a rule waiting for an event nothing raises, and an event no
  rule waits for, are both errors. An action that raises an event types that field `eventName`, which is how the
  checker finds it. Test fixtures need a listener for what they emit.
- **A script is bounded in memory too**: texts (16384 characters), entities on a map (4096), the state as JSON
  (4 MB), on top of the action budget, call depth and list length.
- **State is plain JSON, lists and records included** (`deck: []`). Lists are never changed in place — `put`,
  `concat`, `push`, `removeAt`, `slice`, `shuffle` make new ones — because states share them. `sin`, `cos`, `atan2`, `hypot`
  and `pow` are in the core, worked out from + − × ÷ and `Math.sqrt` alone: `Math.sin` and its kin differ between
  JavaScript engines in the last bits and must never be called in the simulation.
- **An item can be named**: `filter(hand, c => count(hand, d => rank(d) == rank(c)) == 2)`; plain `it` still
  works and nests badly. `fold(list, start, (total, item) => …)`. `{ "let": { … } }` names a value for the
  actions after it in the same list, and ends with that list — so naming an outer `let` again inside an `if` is
  refused at load (use `?:`). `break` ends an `each`; `return` ends a procedure or a rule (`ctx.flow`).
- **The interface beside the board is declared, not drawn by the script**: buttons with `when`, `{…}` labels and
  `release` (`input.release`); HUD read-outs with `bar` and `when`; `panels` (lists of buttons made from the state;
  `input.pick`); `toast` (a notice of one input, returned by `dispatch` like sounds, never state); `portrait` on
  `say`/`ask`. `buttonsOf`, `panelsOf` and `hudValues` in `src/engine.ts` work them out for the shell and the solver.
- **Every game lays out and styles its own interface** — nothing is in a fixed bar. A read-out, a button, a panel and
  `controls.tools` (Undo/Restart) take a `place` (eight edges and corners), `size`, `color`, and a button a `shape`;
  `theme` carries `font`, `accent`, `button`, `buttonText`, `buttonShape`, `readout`. The shell (`layout()` in
  `src/player.ts`) draws the board in the room that is left, or lays them over a followed or chased world. A new game must
  choose these; browser tests read read-outs from `.gs-player`, not from the header.
- **A play need not be won**: an outcome may be `"end"`, its `message` a template; `best` is what the shell keeps the
  highest of (localStorage); `generate` without a `seed` deals from the play's seed (Pebble Pop). `pop` shows words at a
  cell for a moment and leaves `dispatch` like a sound (`pops`), never state.
- **A board of the day, and a result to hand on** (`LEADERBOARD_PLAN.md` is the brief; Pebble Pop is the first). A game
  with `random: "fresh"` may have `daily: { level, epoch }`: the shell (`.gs-daily`, or `?daily` in the address) deals that
  level from `dailySeed(game.id, date)` — the date in UTC, read by the shell alone; `src/daily.ts` is arithmetic on dates as
  text, no clock — keeps the day's best apart, and writes `daily` and `dailyNumber` to `data-state`. `share` is a template
  filled at the end (`shareOf`); the shell adds the game's name and the address of the same board (`PlayerOptions.address`;
  `?seed=…&level=…` for a free play) and copies it or hands it to the device (`data-share` holds the words). Nothing is
  sent anywhere yet: scores checked by a server are the next step. A browser test of it holds the page's clock still
  (`page.clock.setFixedTime`).
- **Scores are kept by playing the play again** (`LEADERBOARD_PLAN.md`, Step 2; Pebble Pop is the first). A page never
  sends a score: it sends the board (level, day or seed) and `Session.log`, packed (`src/replay.ts`: a run of one input
  written once), and `share/replay.ts` plays it headlessly — only `tick` and `input.*`, every input must change the
  state, no undo, the play must have ended, at most 20,000 inputs — and takes `bestOf` of the end as the score. A day's
  seed is worked out by the service from the date (today's or yesterday's, UTC). `share/leaderboard.ts` keeps each
  player's best on each board (a day's play counts on the day's board and the board of all time; a better play alone
  replaces it) in a D1 database bound as `SCORES` (`migrations/`; `tests/sqlite.ts` gives the tests and the browser test
  SQLite behind the same calls), under a name chosen with the first score and the key the browser already holds for
  sharing (one person, one name in both: a key or a name first known to either is taken by the other). `share/ranked.ts` lists the games it keeps boards of, with their documents, and `share/ranked-ids.ts` their
  ids for the page; without `SCORES` the service says it keeps none and the shell shows no board (asked when the first play ends, not before). The shell is given the boards
  as `PlayerOptions.board` (`playground/scores.ts`): it knows no address and holds no key; it writes what the site
  answered to `data-rank`. Anything that changes how a bundled ranked game plays invalidates the plays kept of it.
- **A best may be the lowest** (`bestIs: "lowest"`: the moves a puzzle was solved in; Lantern Keeper and Mosaic Drop). Then
  only a play that was won is measured (`bestOf` gives null for any other end), the shell keeps the fewest, and a board
  runs the other way (`betters` in the engine; `wayOf` in `share/leaderboard.ts`). Undo stays in such a game: the log
  sent is the solution that remained, and its length is what is counted. `node scripts/rate-levels.ts <id>` says of each
  level the fewest moves, how many shortest ways there are and how many first moves begin one;
  `node scripts/make-levels.ts <id>` draws maps by chance from a seed and keeps the ones whose shortest way is long and
  rare — candidates, to be played by somebody before any is added.
- **A puzzle has a board of the day too: its levels, each in its turn** (`daily: { levels: "each", epoch }`; `dailyLevel` in
  `src/daily.ts`). Nothing is dealt: the day's level is the level as it is drawn, the service works out which from the
  date as the shell does, and the day's play stands on the day's board and on that level's board of all time. Lantern
  Keeper and Mosaic Drop have one, are on the site's boards, and give a point for the day's level solved
  (`MILESTONES`). A level added to either moves which level a coming day gets, never a day that is past.
- **Two sites are built from this repository** (`LEADERBOARD_PLAN.md`, sections 10 and 11). The whole site
  (`wrangler.toml`, `playground/dist`, mulmogames.pages.dev) holds every game, making and sharing, and the MCP server. The
  site that shows only what is finished (`featured/`, mulmogames.com) is `vite build --mode featured`: on its front page
  the games named in `playground/featured.json` and no file of any other; the pages for making, sharing and playing what
  people make (`/make`, `/p/<id>`, `/games/<handle>/<id>`, `/admin`); and the whole of `/api` (`featured/functions`, the
  same service, with the same KV namespace of shared games as the whole site — a game shared at either is found at
  both). It has an MCP server of its own
  (`featured/functions/mcp.ts`, with the view), where an assistant shares a game as somebody signed in. Both get their games from `virtual:games` (`playground/games-plugin.ts`), which writes the
  imports of exactly the games a build holds. `featured/` has a `package.json` only because Cloudflare's tools take the
  nearest one for a site's root — without it they read the whole site's settings — and its build lands beside its
  settings for the same reason. Deployed from inside it: `yarn build:featured && (cd featured && wrangler pages deploy)`.
  Grove Doubles, Lantern Keeper, Mosaic Drop and Pebble Pop are shown there, each with a board of the day and boards of
  scores, and Letter Loom, whose word of the day the site holds.
- **Signing in is with X, and only says who somebody is** (`AUTH_AND_URL_PLAN.md` is the brief; Phase 1 is begun).
  `share/auth.ts` is `/api/auth/*` — the authorization-code flow with PKCE (`x/start`, `x/callback`), `me`, `logout` — as a
  function from a Request and the D1 database (`migrations/0002_auth.sql`: `users`, `identities`, `sessions`), with X
  asked through `env.outside` so `tests/auth.test.ts` plays X itself. X's token is used once, to ask who the account is,
  and kept nowhere; the browser gets a cookie of this site's own (`__Host-mg_session`, its hash kept), and `userOf` tells
  the rest of the service who a request is from. What is somebody's is kept under `users.id`, never under a handle: a
  handle changes, and one given up goes to its new holder. Without `X_CLIENT_ID` and a database a site says it has no
  signing in. Somebody signed in shares with no key (`share()` in `share/api.ts`): the game is kept under `u:<users.id>`,
  its maker is `@handle` as the handle is now (`handleNow`), and its one address is `/games/<handle>/<id>`
  (`functions/games/[user]/[id].ts`; `renderPlayPage` sends any other way of writing it on, 302 — `/p/<id>`, a handle
  given up). A cookie alone does nothing from another site: a change made by it must come from a page of this one
  (`fromHere`). **Where a site has signing in, sharing a game and posting a score need
  it** (`signInNeeded` in `share/api.ts`: 401 with `signIn: true` for anybody else, key or no key). **A site without
  signing in shares nothing and keeps no picture** (403 with `sharing: false`; its MCP server has no `share_game` and
  no `upload_image`, and its make page says so) — unless it says itself that it shares for anybody
  (`SHARE_WITHOUT_SIGN_IN = "1"`, `sharesOpenly`: a machine of one's own and the tests; then with names and keys).
  Posting a score on such a site still goes by a name and a key. The MCP server of such a site shares for whoever its host
  signed in (next point; `Env.asUser`, set by `share/mcp.ts` from a token it checked and by nothing a request carries), and
  what was shared with a key is still its holder's to list and take down. The make page shows who is signed in (`account` in
  `playground/share.ts`). On the boards too (`post` in `share/leaderboard.ts`): somebody signed in stands under
  `@handle` with no name asked and no key told (`players.owner_id` is `u:<users.id>`; the name a board shows is read
  from `users` every time, so it follows the handle by itself, and a handle that changed hands leaves the earlier
  scores under no name), a name on a board that is a handle is a link
  to X (`Listed.top[].link`), and the board offers the way in beside the box for a name (`Listed.signIn`; the page is
  left for it, so it is for the plays after). `playground/scores.ts` asks who is signed in only of a site that has
  boards, and sends no key for them. Where signing in is needed the board has no box for a name: the link is the button (`Listed.signInNeeded`).
- **An assistant is signed in for somebody by OAuth, with this site as its own authorization server** (`share/oauth.ts`,
  `migrations/0006_oauth.sql`; section 4 of `AUTH_AND_URL_PLAN.md`). Where a site has signing in, a host finds
  `/.well-known/oauth-protected-resource` (also under `/mcp`) and `/.well-known/oauth-authorization-server`, registers
  itself (`POST /oauth/register`: no secret, redirect addresses matched exactly), and sends the person to
  `/oauth/authorize` — kept as a waiting request, signed in with X as on any page, asked on a page of words alone, the
  answer taken from this site's own page once — then trades the code at `/oauth/token` (PKCE S256, a code good once and
  five minutes) for a token of thirty days (`mgo_…`, its hash kept). `share/mcp.ts` reads it (`bearer`): no token is
  nobody, and every tool that keeps nothing here is for nobody; `share_game` and `upload_image` without one answer with
  `_meta["mcp/www_authenticate"]`, which is what makes a host show the way in, and with one shares as that person at
  `/games/<handle>/<id>`, no key asked or told (`toolsOf` drops `name` and `key` and declares `securitySchemes`). A
  token not ours or past its time is a 401 with `WWW-Authenticate`. A site with no signing in has none of this and its
  MCP server goes on with keys. The functions are `functions/oauth/` and `functions/.well-known/`.
- **A day with a secret is played by the site, not by the page** (`share/held.ts`, `migrations/0007_daily.sql`; Letter
  Loom's word of the day). `daily: { level, secret: { var, from } }`: the site begins `level` with `var` set to one of
  the texts of `data[from]`, chosen by `HMAC(DAILY_SECRET or X_CLIENT_SECRET, game and day)`, keeps the play as the
  engine's state (`daily_attempts`, one a person a day), and answers `GET|POST /api/daily/<game>` — each input played
  there, the state sent back with `var` emptied until the play has ended (`told`). Somebody signed in alone; the play
  won earns the day's point (`grant` in `share/points.ts`); nothing is taken back or begun again. The shell has no
  play of its own then (`PlayerOptions.held`, `playground/held.ts`: `sendHeld` queues each input and shows what comes
  back), its Daily button is there once the site says it holds the day and is the way to sign in for anybody else. With
  nobody holding it — the whole site, a shared game, the MCP view — the game has no day and plays its levels as drawn:
  what a guest practises on is never the day's word. The games held are `share/held-games.ts`; a game with a clock cannot be.
- **Points are a ledger, and a play earns them only by being played again** (`share/points.ts`,
  `migrations/0003_points.sql`). `MILESTONES` says what each of the site's own games gives points for: `daily` (today's
  board, once a day; `beats: "first"` asks for more than `targetOf` — what always taking the first move scores on that
  day's board, the same for everybody, shown on the board as `Listed.target`) and `once` (the first play that ends
  with a variable so high). `award` is called by `post` for somebody signed in alone, writes an `earn_achievement` row
  under a `source_key` the table lets in once, and sets `users.player_points` to the ledger added up. A day that is
  past and a free play earn nothing. `creator_points` is the other purse (likes and comments, below), and the only one that is spent.
- **A shared game can be liked and talked about** (`share/community.ts`, `migrations/0004_community.sql`; Phase 3 of
  `AUTH_AND_URL_PLAN.md`): `POST /api/games/<id>/like` sets one like a person on or off (`{ liked }`: said, never "the other way"), `GET|POST
/api/games/<id>/comments` and `DELETE …/comments/<id>` (its writer, the game's maker, the keeper; marked, never gone).
  All of it is somebody signed in's, from a page of this site. They earn the game's maker creator points as rows in
  the ledger — a like one, the first comment somebody has standing on a game two — and taking one back adds a row that
  takes the points back; nothing for one's own game, a game shared with a key, or (a row written `void`) an account at
  X younger than thirty days. Earned points are `pending`, and a game taken down takes its pending points with it
  (`forget`). The ledger is brought in line by one statement (`reconcile`), so requests that cross cannot leave it wrong. `settle` counts `game_stats` and `users.creator_points`
  again from the likes, comments and ledger every time. The play page shows a heart and a dialog of comments
  (`talk` in `playground/play.ts`), every word as text and no picture of anybody's fetched; a site with no database
  says it keeps none and the page shows neither.
- **Creator points are turned into something by asking, and by the keeper's hand** (`share/redeem.ts`,
  `migrations/0008_redemptions.sql`; Phase 5 of `AUTH_AND_URL_PLAN.md`). A site offers nothing until it is told what
  (`REDEEM_REWARDS`, a JSON list of `{ id, label, points }`): without, `GET /api/points` only counts. A point waits
  `VEST_DAYS` before it can be spent, and nothing ripens them on a clock: whoever asks has theirs marked `confirmed`
  then, by the date each was earned (`ripen`); a point taken back counts against what can be spent at once
  (`AVAILABLE`). `POST /api/redemptions` writes the request and then its hold — a `redeem_hold` row put in by one
  statement that checks there is enough, so the same points pay for nothing twice — and a request with no hold behind
  it is nobody's (`BACKED`). The keeper's `GET /api/admin/redemptions` and `POST …/<id>` (`approved`, `fulfilled`,
  `rejected`: decided once; refused gives the points back by a `redeem_refund` row the ledger lets in once). Nothing
  here pays anything out. The make page shows the purses and what was asked (`playground/points.ts`); `/admin` the list.
- **A shared game is listed nowhere until a keeper picked it** (or, where the keepers turned listing by points on,
  enough people liked it; see the keepers below) — then it is on the shelf of the front page (`shelf` in
  `share/community.ts`; `GET /api/community/games`, `#community` filled by `playground/main.ts`): while its maker
  shows it and is not set aside, and the keeper has not kept it off (`POST /api/community/games/<id>/hidden`, from
  `/admin`). A game on no list is still reached by its address only. Served by vite alone the question gets an empty shelf (`withoutService` in the
  vite config), so a front page with no service behind it asks without failing.
- **A work's page leads from playing to making to sharing** (`PLAY_MAKE_SHARE_PLAN.md` is the brief; Phase 1 is built).
  A like and a comment are for somebody who played: the page that played it says so (`POST /api/games/<id>/played`,
  `plays` in `migrations/0009_plays.sql` — a novel read to an outcome; any other game ended, or thirty inputs taken —
  the shell writes how many to `data-inputs`, since a piece moved changes nothing in `data-state` — forty times that
  with a clock), which is the page's word and no proof, and `community` refuses
  both without it (403 with `played: false`; a maker answers on their own work, and a like is always taken back). The
  browser keeps the same mark, so that somebody who signs in after reading is known to have read. When a play ends the
  page lays a card under the work (`#end` in `playground/play.ts`): a large like, a link that posts about it on X
  (`x.com/intent/post`: nothing is sent by the site), and — the main one — making one's own, which lands on
  `/make?kind=novel|rpg|game`: three steps with ChatGPT, the way by hand folded under them. A like pressed signed out
  is kept ten minutes in localStorage (`mulmogames.meant`), done once on coming back, and the card is there at once.
  The bar of such a page (`playground/chrome.ts`: the site's name, who is signed in, a `details` menu) has the work's
  title and `by @handle` — a link to the maker's page — beside the site's name, and on a row of their own on a telephone;
  what is not the main way — comments, changing this work, reporting — is under `#more`. `POST …/seen` counts by the
  day how often a work was opened, ended, shared on and left for making (`path_counts`: no person).
- **A shared work may have a cover** (`coverOf`, `serveCover` in `share/assets.ts`): the sheet its maker names when
  sharing (`cover`), or the first attached picture the game uses that is one whole picture (`grid: [1, 1]`, no
  `cutout`) — never a sheet of cells, which is all the RPG template attaches. `GET /api/games/<id>/cover` gives it to
  anybody, to be kept a day, because the addresses a play gets are signed for an hour and a card on X is fetched
  later; `share/ogp.ts` then writes `og:image` and a large card.
- **The shell's own words are read on any ground** (`src/render/ink.ts`): where a game's ink does not stand out from
  its page (pale words kept for a dark box of talk, on a pale page), the title, the voice's progress and the header's
  buttons take a dark or a light ink (`data-ink`, `data-ground` on `.gs-player`); what the game draws is as it said.
- **A maker has a page, and a work is on it from the start, until its maker takes it off** (`share/maker.ts`,
  `migrations/0010_maker.sql`; Phase 2 of `PLAY_MAKE_SHARE_PLAN.md`). `/games/<handle>` (`functions/games/[user]/index.ts`,
  `playground/maker.ts`) shows who it is and the works with `game_stats.shown = 1` — 1 from the start (`migrations/0012`: a work's page names
  its maker with a link there, and its address has the name already), set by
  `POST /api/games/<id>/shown { shown }`, its maker's alone (offered on the work's own page and on the maker's page,
  which to them is "My works": `GET /api/me/works`, every work, shown or not). The shelf asks for `shown` too: a work
  its maker took off is on no list. `stand` writes a work's row in `game_stats` when it is shared (its kind —
  `share/kind.ts`: a story, maps and foes, or neither — and whether it has a cover), and for a work shared earlier
  the first time its maker's list is read. `GET /api/me/news` counts what others liked and said of one's works since
  `users.news_seen_at` (the account's menu says so; reading My works sets the date), `GET /api/me/liked` lists the
  works one liked. The works of one title stand together on that page (`gathered` in `playground/works.ts`: the page's doing, nothing
  written): a row of their own, the first shared first, each saying which it is and when. A handle nobody has now is a page that says so: no handle's history is kept to send one on by.
- **The keepers are people signed in, and the site's lists are what they pick** (`share/lists.ts`,
  `migrations/0011_keepers.sql`; Phase 3 of `PLAY_MAKE_SHARE_PLAN.md`). `ADMIN_X_IDS` — the numbers X gives the
  keepers' accounts, with commas, set on the server — makes somebody signed in a keeper (`keeperOf` in
  `share/auth.ts`: asked from this site's own page; `handle` works it out once a request and puts it in `Env.keeper`,
  which `isAdmin` reads, so everything the token did a keeper does). `GET /api/auth/me` says `keeper: true` to one,
  and `GET /api/auth/keeper` tells anybody signed in their own number. `ADMIN_TOKEN` is for a site with no signing in
  (the page asks for it only there). A work is on a list when its maker shows it, it is not kept off or much reported,
  and a keeper picked it (`game_stats.picked_at`, `POST /api/admin/works/<id>/picked`) — or listing by points lets it
  in: `site_settings` holds `listByPoints` (`off` as the site begins, `auto`, `approve`) and `minPoints`
  (`GET|POST /api/admin/settings`). `GET /api/lists/<novel|rpg|game>` is the list of a kind (`/novels`, `/rpgs`:
  `playground/list.ts` — the picks, what one liked, the way to make one's own); the front page's shelf
  (`GET /api/community/games?kind=game`) is the same list of what is neither. `GET /api/admin/counts` adds up
  `path_counts`. `/admin` (`playground/admin.ts`) shows a keeper all of it at once.
- **A work is updated in place, and a second copy is asked about first** (`share` in `share/api.ts`,
  `migrations/0013_updates.sql`). `POST /api/games` with `update: <id>` replaces a work's documents for whoever shared
  it: the same id and address, its likes, comments and place on its maker's page kept, `Shared.updated` and
  `game_stats.updated_at` written (a card says "Updated …", and asks for the cover anew). Its pictures come from the
  drafts or from what it already keeps, and the ones it left are deleted by the update after (`Shared.dropped`: a page that read the
  work a moment before still asks for them). A keeper's pick says what was looked at (`seen`), and picks nothing
  of a work updated since, or within the last minute (409). One a keeper picked is refused first (409
  with `picked: true`) and, sent again with `unlist: true`, loses its pick before its new documents are kept
  (`replaced` in `share/maker.ts`: `repick = 1`, first among what `/admin` offers to pick, cleared by the next pick) —
  a list never holds documents no keeper saw. `share_game` takes `update`, `unlist` and `fresh`: asked to share for
  somebody signed in who already has a work of that title, or the one this was made from (`alike`), it shares
  nothing and tells the assistant to ask the user whether it is an update or a separate work. A work listed by
  points alone (`auto`) is updated without anybody looking: that is what the keepers chose with that setting — but
  one that waits to be looked at again is not let in by its points.
- **A report is somebody signed in's** (`share/moderation.ts`, `migrations/0005_reports.sql`): `POST /api/reports`
  (`{ targetType: game | comment, targetId, reason, detail? }`, one a person a thing, twenty a day), so nobody sends a
  hundred. The keeper's are `GET /api/admin/reports` (gathered by what they are about, the most reported first),
  `POST /api/admin/reports/dismiss` and `POST /api/admin/users/blocked`; taking a game down and deleting a comment are
  the ways there already were, and close what was said of them (`resolved`). A game three people have open reports
  against is off the shelf until the keeper has looked (`NOT_MUCH_REPORTED`, a condition of the shelf's query: nothing
  is written, so dismissing puts it back). The play page reports this way where the site keeps comments, and the old
  way (words to a KV record, from anybody) where it does not; both lists are on `/admin`.
- **SQL takes plain `?`s.** The SQLite of the oldest Node the tests run on takes no value by number (`?3`); a statement
  that wants one value in several places goes through `named` in `share/community.ts`, and `tests/sqlite.ts` refuses a
  numbered value on every Node.
- **A game's files are its folder plus three of its own**: `tests/bots-<id>.ts` (its bot, if the solver cannot win it),
  `tests/<id>.test.ts` and `e2e/<id>.spec.ts` (the eleven newest games; the older ones are in `tests/games.test.ts`,
  `tests/bots.ts` and `e2e/playground.spec.ts`). A new game is also added, in alphabetical order, to the id list in
  `tests/games.test.ts`, to the title list, the level loop and (if it has no sheet) the shapes-only list in
  `e2e/playground.spec.ts`, and its count; two fingerprints in `tests/determinism.test.ts`.
- **What a tick carries**: `event.dir` (the dpad's direction), `event.held` (every direction held, a list: a diagonal),
  `event.dirs.<name>` (each player's direction with `controls.pads`: two players on one screen), `event.buttons`,
  `event.pointer`. A button or a panel item with `enabled` is shown dimmed and cannot be pressed (`disabled` from
  `buttonsOf`/`panelsOf`; the solver does not list it) — `when` is for what is not there at all.
- **More that games brought**: `controls.drop` with `when` and `with` (a run of cards carried as one; `carriedOf`);
  `wayTo` and `grid.grow` in the grid kit; `sound: { name: expr }`; `pointer.press` (a tap on pointer-down); the shell's
  clock aims at the page's time and tick sounds go on the audio clock (Dripstone Chimes); `camera.chase` with `level`,
  `distance: 0` and `when` (a first-person view, and a map from above: Yewgate); `theme.result: "strip"`; panels with
  `layout: "list"`. A level submitted by a stranger is vetted by one call where a game needs more than `levelChecks`
  (`vetLevel` in `tests/bots-thimble-sampler.ts`: exactly one solution).
- **Browser tests must not measure the machine**: a test that asserts a tick rate or a deadline fails on a loaded
  runner. Assert what the page did, not how fast. A game dealt afresh takes the seed of its first play from the
  address (`/?seed=5#kiln-hollow`; `PlayerOptions.seed`): a test of one starts there, never from a stubbed `Math.random`
  (three.js draws from it too). Chromium without a window refuses pointer lock: `standIn` in `e2e/rustvault.spec.ts` stands
  in for it. The shell's clock still plays one tick however late it is — a slow machine plays slowly, not never.
- **A thing may lie between cells** (`things.at: [2.5, 1.17]`) and a picture may be taller than wide (`view.width`, a
  sheet's `cell: [w, h]`): Ivory Pairs lays each layer half a tile across the one below, counted in half tiles (`hx`, `hy`).
- **A level without a map** is `board: { width, height }` (a card table, a story's page). A game with
  `random: "fresh"` gets its seed from the shell on every play (`Session.seed`, `replay(…, seed)`); tests and
  the solver use the level's fixed default.
- **Sounds are four things**: a `tone`, `notes`, and two that JingleScript makes (the `jinglescript` package): `sfx` (one
  instrument or effect sounded once) and `jingle` (a whole score; what to loop as `music`). `src/sound.ts` turns each into
  a score and checks it when the game is loaded — only what is synthesized, bounded in length and number — and renders
  nothing; `src/audio.ts` (browser only, like `src/player.ts`) makes the audio once in a worker (`src/audio-worker.ts`) and
  plays it. `{ "sound": { name, pitch?, gain? } }` plays any sound higher or louder: `dispatch` returns `tuned` beside
  `sounds` (names as ever), each by its place there. Never draw `random` for a sound's pitch: that changes the state. The
  page writes how many are ready to `data-audio`; no test can say what they sound like. Background music is a `jingle`
  of whole bars with `fadeOut: 0`, written by `python3 scripts/make-music.py` (then `yarn format`) — chords and a melody
  in a few lines a tune — and kept quiet (`gain` about 0.2). The shell gives every game with sounds a Sound on/off button
  (`.gs-sound`, `data-quiet`), kept by the browser — in its header beside the levels, not among the game's own buttons,
  where it crowded a phone's bottom row and made the board resize.
- **The pages speak English or Japanese** (`plans/feat-i18n.md`, #67). `languageOf` (`src/language.ts`, pure) chooses:
  `?lang=`, then the reader's choice kept by the browser (`mulmogames.language`), then the first of the browser's
  languages that is ours. `playground/language.ts` reads those, sets `<html lang>` (`markLanguage`) and makes the
  footer's select (`languagePicker`: the front page and the make page; a game screen has none and follows the choice).
  A choice takes `lang` out of the address and reloads (a browser that keeps nothing gets `?lang=` instead). The words of the pages about shared games are `WORDS` in
  `playground/share.ts` (`t`). The shell's own words (its buttons, the result, the boards of scores, the voice and the
  day) are `SHELL_WORDS` in `src/shell-words.ts`, chosen by `PlayerOptions.language` (the page decides; English when
  none is given); the English is pinned to what the shell always said (`tests/shell-words.test.ts`), because browser
  tests and shared results read it. Words the site sends (a refusal of a score) stay as the site wrote them. The front
  page's words are `FRONT_WORDS` in `playground/front-words.ts` (pinned the same way, `tests/front-words.test.ts`); its
  markup marks each with `data-word`, written over once before anything is drawn. Key names beside a button (`Z`,
  `Space`) and a game's own words are never translated.
- **Games people make are shared by address only** (`SHARING_PLAN.md` is the brief). `share/api.ts` is the service —
  check, share, read, take down, report — as a function from a Request and a store, with no Cloudflare in it:
  `tests/share.test.ts` runs it with a Map, `functions/api/[[path]].ts` runs it on Pages with a KV namespace (`GAMES`
  in `wrangler.toml`). `share/mcp.ts` is the same as an MCP server at `/mcp` (stateless JSON-RPC, written by hand), with
  one MCP Apps view (`playground/view.ts`, the official `@modelcontextprotocol/ext-apps` on the page's side) that plays
  a game in an assistant's conversation. The pages are `playground/make.ts`, `play.ts` (`/p/<id>`), `admin.ts`. Rules
  that must hold: no list of shared games anywhere; a stranger's game is loaded again by the page that plays it, with
  `assetUrl` giving nothing (no picture is fetched; the one thing fetched for it is the voice's model, the same for every game) and every word set as text; a key is told once and only its hash is
  kept; an address of the internet is counted by its hash. `e2e/share.spec.ts` runs the service inside the test and
  plays the host's half of MCP Apps under the content security policy the view declares. `wrangler pages dev` reads
  `.env` into the functions' environment locally: never print that environment.
- **The view waits for a game's pictures** (`playground/view.ts`): a game is told to it twice — in the tool's arguments, then
  in its answer, which alone has the addresses of attached pictures (`_meta.play.assets`, and again in
  `structuredContent.assets`, since a host may hand over that part alone or first). A game that refers to `asset:…` is
  held until they come — from the answer, or from ChatGPT's own bridge as it fills (`window.openai`, `openai:set_globals`)
  — and shown without them only after twelve seconds; a tool that refused is not played from its arguments.
- **A maker is the MCP server for one kind of work** (`Maker` in `share/mcp.ts`; `MAKERS`): the same tools and the same
  view, with its own name, instructions, guide, words for each tool, and a check of its own on top of the general one.
  `/mcp` is for any game; `/mcp/novel` (`share/novel.ts`, `functions/mcp/novel.ts`) is the Sound Novel Maker — its guide
  is a whole working novel to copy (`TEMPLATE`: Foghorn Night's engine with the endings, a line's sound and face moved
  into data; `tests/novel.test.ts` reads it to every ending) and three sections cut out of the whole guide, and
  `storyProblems` reads the story's table (`data.story`) for what playing a few steps cannot find: a way to no scene, a
  scene never reached, no ending, a picture, voice or sound that is not there. Its instructions have an assistant write the
  story as a manuscript in the conversation first — every line, in words alone, no tool called — and make the novel only
  when the user says so (a whole novel at once is too much to review; `NOVEL_INSTRUCTIONS`). ChatGPT made one outright all the same, so the rule is also in what the tools say, and the guide's tool takes `agreed` — the user's words that said so — and answers with the rule in place of the guide without it (`Maker.before`): an assistant can still make the words up, nothing checks them. A new maker is a `Maker`, a function
  under `functions/mcp/` (and `featured/functions/mcp/`) and a door in `share/oauth.ts` (`DOORS`: a host is told the
  resource is the address it is connected to; the token is the site's, good at every door).
- **A game shown is kept a day as a draft, so that it is shared by an id** (`saveDraft`, `loadDraft` in `share/mcp.ts`): a
  host may no longer hold a long work's documents on the turn it is asked to share it, so `play_game` answers with a
  `draft` id and `share_game` (or `play_game` again) takes `{ draft }` in place of `game` and `levels`. A draft is kept
  only for somebody `share_game` would publish for — where the site signs people in, whoever is signed in, and it is
  theirs alone; a site that shares nothing keeps none — under an id made of what is kept and the day, so the same game
  shown again writes nothing. Showing a game never depends on it: a draft that could not be kept is a game shown with
  no id. A game asked for by its draft is in the tool's answer alone (`_meta.play`), not in its arguments.
- **The RPG maker is `/mcp/rpg`** (`share/rpg.ts`, `share/rpg-template.ts`, `functions/mcp/rpg.ts`): its guide is a whole
  small role-playing game to copy — rules and procedures that run any such game (walking maps, talk that goes by flags,
  a shop, chests, a gate, fights met by chance and a boss), with all that is a game's own in tables (`data.people`,
  `data.foes`, `data.items`, `data.lands`, `data.maps`, `data.endings`) and the level's maps. A fight is on a map of its
  own (`arena`: the hero hidden, a `card` showing the foe's picture) and comes back to where it began (`map.entered` keeps
  the map's name in `here`); a hero that falls wakes at `data.home`, so nothing is lost but gold. The ground is
  `draw` sheets; the hero walking (4 × 4), the townsfolk, the faces and the foes (2 × 2 each) are four generated pictures. One of them drawn with `draw` is refused by
  the check: offered as a way out for a host that cannot attach, it was the way an assistant took every time. `rpgProblems` reads the
  maps against the tables (a door to no map or onto something solid, somebody not in the tables, a flag nothing gives,
  talk that gives a thing every time, nothing that ends the game); `tests/bots-rpg.ts` is a hero that plays any game
  built on the template, and `tests/rpg.test.ts` plays the template to its end with it. A fight is a turn each: strike, guard
  (the blow halved, spirit gathered), a skill (`data.skills`, paid in spirit kept from fight to fight), a remedy, run — and a foe may have
  a nature (`heavy`: a turn of warning, then a blow to guard; `rage`; `venom`; a hard shell), so one way does not beat them all. A level
  gained asks what grows (`data.growth.choose`). `balanceOf` works the fights out with every roll at its middle — an estimate, not
  the play — and the check refuses a boss a grown hero cannot beat and foes that end the game as it begins.
- **A picture file is cut by `cell` (pixels) or by `grid: [columns, rows]`**, one of the two: a picture attached with
  `upload_image` has whatever size its maker gave it, and a cell of at most 1024 pixels could not hold one. With `cutout: true`
  the plain ground around each cell's figure is made see-through when the picture has loaded (`src/render/cutout.ts`: arithmetic
  on pixels, the ground's colour taken from the cell's rim, cleared as far as the rim reaches) — a generated picture has no
  transparency, and this is how a generated figure stands on a map. The RPG template's hero walks by one: a 4 × 4 sheet, a row
  for each way faced (`by: "facing"`, `animate: "moving"`).
- **A script can draw its own pictures**: a sheet in `assets.sheets` is an image file (`src`) or `draw` — a list of cells,
  each a list of shapes (`rect`, `circle`, `ellipse`, `polygon`, `line`, `path` as SVG writes one, `text`) in a cell 100
  units wide, with flat or shaded fills. `src/render/draw.ts` paints them on a canvas that the renderer uses as it uses a
  loaded image (there from the start: nothing is fetched), and the shell paints a `portrait` from one directly. This is how
  a game somebody shares has pictures at all, since no file is fetched for it; `tests/draw.test.ts` holds the checks and
  bounds (64 cells, 200 shapes a cell, 4000 a game, 4096 pixels across), and a `path` may hold nothing but path data.
- **Lines can be spoken** (`YOMISCRIPT_PLAN.md` is the brief). A `say` or an `ask` may carry `yomi` — its words as YomiScript,
  the pronunciation an AI writes — and `voice`; `voices` casts names to presets. `src/voice.ts` is the part every loader runs
  (only `@yomiscript/core`, its parser): the checks, `voiceOf`, `linesAhead`. A message carries `yomi` and `voice` in the state,
  so a game that gains spoken lines changes its fingerprint. `src/speech.ts` and `src/speech-worker.ts` (browser only) make
  the speech: Kokoro-82M run by `onnxruntime-web` in a worker, the model fetched from one fixed address and kept by the
  browser, every line written out whole made ahead of time from the moment the game is opened (only sounding a line waits for a touch) and kept too (the Cache API), so a line is
  heard when it is shown. The shell's Voice button (`.gs-voice`) turns it off; it writes `data-voice` and `data-said`. The
  site is served isolated from other origins (`_headers`, the vite config) so the synthesizer has threads: one thread is
  several times slower. Where the browser has WebGPU the model's largest part runs on the graphics processor (several
  times faster again; `data-voice-by` says `webgpu` or `wasm`), and that runtime's file is over the host's 25 MiB limit,
  so the build packs it (`playground/vite.config.ts`) and the worker unpacks it. Browser tests reach no other host (`playwright.config.ts`), so none fetches the model. A
  role-playing game and a story speak by default.
- **The voice is off, and a page has no button for it** (`voiceOffered` in `src/speech.ts`): what the synthesizer makes is
  not good enough yet. Everything that makes it is as it was behind `?voice` in a page's address — there it is on unless
  turned off, with its button, and the browser tests of the voice go there. The makers still have `yomi` written, so a
  work made now is spoken once the voice is back, and tell an assistant not to promise voices. Reading on by itself
  (`.gs-auto`) is still offered, each line given the time it takes to read.
- **English stress is checked where a work is made** (`share/spoken.ts`; `spokenProblems`, in `check_game` and `play_game` of
  every maker). An assistant that puts `ˈ` at the head of every word writes "today" as `ˈtədeɪ`, and the voice says exactly
  that. A stressed syllable of English never has the weak vowel (`ə`, `ɚ`), so a mark before one is refused, with the words
  named and how stress is written — found without a dictionary, and only part of what can be wrong (`ˈbɪfɔɹ` passes). A mark
  inside a word with no `.` before it is refused too: the voice moves a mark to its vowel only at the head of a syllable
  (`enSyl` in `@yomiscript/kokoro`), and `.` is what divides syllables (`tə.ˈdeɪ`). British `əʊ` (go, home) is a whole
  vowel, not the weak one. Not where a work is played: one already shared is still said as it was written.
- **The voice inside an assistant's conversation** (the MCP view stands at its host's origin, under its host's policy). The
  model is asked of the site the worker's file came from — `/api/voice/…` (`share/voice.ts`, `functions/api/voice/`): the
  model's own files handed on from where they are published, readable from any origin — and of the place it is
  published only where there is no such site (vite alone). The thread is started three ways in turn (`ways` in
  `src/speech.ts`; `data-voice-via`): from the file (`thread`, a page of the site), from a few words of the page's own that
  import it (`words`: a host that lets a view start such a thread and compile WebAssembly), and in a frame of the site's
  own page `/voice` (`playground/voice.ts`: under the site's policy, not the host's; the view declares the site in
  `frameDomains`). A way that made no speech gives place to the next. There it runs on one thread unless the browser
  has WebGPU. `e2e/share.spec.ts` plays the frame way under the specification's policy with a model that is none.
- **A story is messages**: `say` with `then` raises an event when read; `ask` takes choices from a list
  (`{ in, as, label, emit, with }`). `music` is an expression naming the sound to loop for the current state;
  a sound is a `tone` or `notes`.
- **A script names its own pieces.** `functions` (`{ args, value }`, called like any function)
  and `procedures` (`{ args, do }`, run in place by `call`) see only their arguments, the state
  and `data`. Lists are first-class: `[1, 2]`, `range`, `map`, `sum`, `sortBy`, `most`, `least`,
  and `each` goes through any list. Reach for these before adding a function to a kit.
- **Names are checked when a game is loaded** (`src/check.ts`). It walks each action's zod schema
  to find its expressions, so a new action is covered without telling it anything — except the
  names the action itself adds, which it declares with `binds` in `defineAction` (`each`, `update`).
- **Timers are state.** `after { ticks | seconds, emit, repeat }` and `cancel` keep
  `state.timers` (absent while empty); `dispatch` counts them down on each `tick`.
- **An action is an object with exactly one key** (`{ "set": { … } }`). Fields typed `expr` are
  expression strings, so text needs quotes inside them: `"dir": "event.dir"` but `"'keeper'"`.
- **The renderer is a function of state** (`src/render/three.ts`, three.js with an orthographic
  camera) and holds no game logic. `src/player.ts` is the browser shell: it maps keys, clicks and
  drags to `input.*` events according to the game's `controls`.
- **A view can also carry** `text` (an expression for `it`, drawn on top), `lift` (drawn moved and
  nearer by a component) and takes the entity's `cells: { w, h }` — an entity of several cells,
  which the grid kit's `at`, `on`, `grid.step`, `grid.fall` and `grid.shift` go by.
- **Input kinds**: `controls.typing` (input.key for letters, digits, Enter, Backspace — keys on
  screen are entities the script draws), `controls.pointer.hold` (input.hold; also a right click), `controls.drag.path` (input.path with the
  cells crossed) `controls.aim` (ticks carry `event.pointer`) and `controls.drop` (input.drop with `from` and `to` in the units of
  `pos`, not whole cells; the shell carries the entity under the pointer). The solver lists holds; a path, a drop
  and an aim have too many values, so such a game needs a bot.
- **Art is painted, except the RPG.** Sheets are 128-pixel cells drawn smoothed; a sheet with `pixelated: true`
  (Dawn Bell) keeps hard pixels. Faces that must be exact (numbers, mahjong tiles, pipes) are drawn by
  `scripts/make-art.py` itself, not generated.
- **The playground is built for a phone first** (`playground/style.css`): the list of games, then one game filling
  the screen with a way back; `src/player.ts` adds a direction pad under the thumb (shown where the pointer is
  coarse), large action buttons, and folds the instructions away. A game of one level shows no picker, and a game
  with no `win` outcome (Grove Doubles) is endless — `tests/games.test.ts` skips the "can be won" test for it.
- **A story's motion is the shell's and the renderer's, never state**: a view's `fade` (seconds) leaves what was drawn in
  the scene a moment, fading over what is drawn next (`ghostOf` in `src/render/three.ts`; where nothing was seen the new
  picture comes into sight instead), and `theme.letters` writes a message out so many letters a second — the whole text
  is in the page from the start, the rest in `.gs-unwritten`, `data-writing` while it lasts; a tap or a key then shows
  the rest and does not read on (`hurried` in `src/player.ts`). A browser test waits for `data-writing` to go before it
  presses a key to read on. The novel maker's template has both.
- **A story can read on by itself** (the shell's Auto button, `.gs-auto`, in a game with spoken lines; `data-auto`; kept by
  the browser, off until asked for): a line that is only read is answered for the reader a moment after its speech was
  heard to its end (`speak` tells its caller: `done(true)`), or after the time it takes to read where nothing is said
  (`done(false)`: the voice off or not to be had). A question waits for the reader, and nothing runs before a touch.
- **One play is heard at a time** (`quieten`, `touchedNow` in `src/player.ts`). An assistant's conversation holds a view
  for every version of a work it showed, each a page of its own that went on with its music under the next. A play
  that is touched says so to the others of its origin (a `BroadcastChannel`), and one that hears it, or has gone wholly
  out of sight (an `IntersectionObserver`, which sees a view scrolled away inside a host's page), falls silent — music,
  voice, reading on by itself — until it is touched again (`data-hushed`); hurrying a line's words is a touch too.
  Looks and sounds only: the play is where it was. Views a host gives origins of their own cannot tell each other, and
  are silenced by leaving sight alone.
- **A page ended while the voice was being made has the voice off the next time** (`src/speech.ts`: a mark in
  localStorage, `voiceBusy`, kept while the model loads or lines are made and the page is in view, taken away on
  `pagehide`; found by the next visit it turns the voice off and the shell says why — `voiceFell`, `data-voice-fell` —
  until the reader asks again). A page cannot see a telephone's browser end it for want of memory; this is how the
  reload does not end the same way. Where the pointer is coarse only the first six lines are made ahead.
- **A view can turn and fade**: `angle`, `scale`, `opacity`, `flipX`, `flipY` are expressions of the entity (also in
  `states`); `bar` is a gauge over it. `camera` takes `zoom` (an expression) and `tilt` (a perspective camera; `pos.z`
  is height). `shake` is an action whose strength leaves `dispatch` like a sound. Under a tilted camera a cell is not
  where a flat board has it: browser tests read `drops` (page pixels of draggable entities) from `data-state`.
- **Models and textures are data in the script** (Rustvault, Larkspur Rally). `assets.models` holds things built of solid
  parts (`{ shape, at, size, color | 'tint', texture?, turn?, pivot?, swing?, spin? }`; x forward, y left, z up, in cells);
  a view's `model` draws one where the camera sees depth, and keeps its `shape` for a map seen from above. `texture:
{ sheet, frame, repeat? }` lays a cell of a sheet on a `square` or a solid shape — cut out of the sheet into a picture
  of its own, since only a whole picture repeats. `theme.ground`, `theme.ceiling`, `theme.fog` dress a chased world.
  `swing` and `spin` run on the renderer's clock like sprite frames: never state. The followed entity's own model turns
  with a `level` camera exactly, so parts just ahead of the eyes are what it holds. Textures are made by
  `python3 scripts/make-textures.py` (arithmetic on noise that wraps: every one repeats without a seam);
  `games/rustvault/game.json` and its levels are written by `python3 scripts/make-rustvault.py` (then `yarn format`),
  because its models are long and share much — the JSON is still the game, and plays without the script.
- **A world walked through its own eyes** (Rustvault): `controls.look` puts `event.look` in each tick (radians turned by a
  mouse the page has locked, or a finger dragged; `look.button` is the trigger the mouse's button holds); the physics kit
  with no gravity and bodies with `middle: true` walks and slides along walls; `ray(from, angle, reach, what?)` is a shot
  and a line of sight, and `through` names solid things it passes (glass for a look). `look.second` is the other mouse
  button's; `look.when` gives the mouse back to the page while it fails (`lookingOf`). A shake turns such a camera's head
  and does not move it. An entity already faded to nothing is not flashed when it goes (sparks, blasts).
- **More about models and places**: a model's part may be a group (`{ parts, at?, swing?, … }`, four deep, 64 solids in all)
  that moves as one; a part may `glow` (unlit) and may have `when` (of `it` and the state — `resolveView` lists the
  `hidden` ones, so one model serves every state of a thing). A level's `scene` (and a map's) lays its own `sky`, `board`,
  `ground`, `ceiling`, `fog` over the theme, `null` taking one away (`sceneOf`; the shell hands it to the renderer): looks
  only, never state.
- **Three dimensions are a camera and shapes, not a second engine.** `box`, `sphere`, `cylinder`, `cone` are solid
  (`SOLIDS` in `src/schema.ts`): lit, standing on the ground, with `height` and `width`; `inner` sits on top.
  `camera.chase` (with `follow`) stands behind an entity and looks along an expression of it (`cameraOf(...).heading`);
  `theme.sky` is the scene's background. The simulation is still `pos` on the map and the script's arithmetic
  (Larkspur Rally: no kit). An entity's `cells` are capped at 16 each way (`extent`), so long roads are laid in pieces.
- **Look-ups inside one expression share an index** (`queryIndex(ctx)` in `src/registry.ts`; `select`, `at`, `on`).
  It is dropped when the outermost `evalExpr` ends, because actions change entities between expressions — never keep
  one longer. `written(state)` in the engine remembers a state's JSON by identity, which holds only because states
  are never changed after `dispatch` returns them.
- **Sprites are a view, not state.** `assets.sheets` plus `view.sprite` (frames, or frames chosen
  `by` a component); the renderer picks the frame from its own clock, so nothing about animation
  reaches `dispatch`. Every view keeps `shape` and `color` as the fallback, and tests never load
  an image. Art for a game lives in `games/<id>/assets/`; the sheets are regenerated from the
  generated pictures in `assets/source/` with `python3 scripts/make-art.py` (Pillow, numpy).
- **Frames.** Actions that change what is on screen call `beat(ctx)`; with `{ frames: true }`,
  `dispatch` returns each visible step with the sounds belonging to it, and the player shows them
  in order (a vanish finishes before anything falls). Timing lives in the engine; a script only
  controls order, by the order of its actions. A new on-screen action must call `beat`.
- **Real time is still turn-shaped.** A game with `clock` receives `tick` events at a fixed rate,
  each carrying the held direction; nothing reads a clock inside the simulation. The player shell
  owns the timer, starts it on the first input, and skips frame playback for such games.
- **Messages are the interface a script can raise.** `say` and `ask` queue text or a question in
  `state.messages`; `dispatch` then accepts only the answer (`input.confirm`, `input.choose`).
  Talk, shops and menu fights are built from these in the script — there is no battle engine.
- **Levels can hold several maps.** Only the current map's entities are in `state.entities`; the
  rest wait in `state.stash` and are never modified in place (states share them). `travel` swaps.
- **Not every game can be searched.** `tests/dawn-bell.test.ts` plays the RPG with a scripted hero
  instead; `tests/games.test.ts` skips levels that have `maps`.
  The action games are won by genre bots in `tests/bots.ts` (stack blocks, run and jump, keep a ball up, take pairs, fill numbers, guess words, sweep a field, chase food, turn pipes, drop pairs for chains, gather in a maze while hunted, play every line of a hand of cards, throw stones over ice, turn and shoot, drive laps), which
  learn everything through `dispatch`; a new level for them must still be won by its bot.
- **Positions are not always whole cells.** With the `physics` kit `pos` is fractional; the grid
  functions (`at`, `on`, `neighbor`) match exact cells, so use `touching` and `physics.contact`
  for bodies. Its units are cells and seconds; the header of `src/kits/physics.ts` lists the
  components. Game feel (jump height, buffering) belongs in the script, not the kit.
- **The solver is generic** (`src/solve.ts`): it derives the possible inputs from `controls` and
  searches with `dispatch`. `countedVars` finds variables that are only counted (moves) and
  leaves them out of the state key so searches converge.

## Working on games and levels

- Shipped games are **original takes on a genre** — their own names, art and levels. A well-known
  game is a reference for a mechanic, never something to recreate, and third-party level packs
  are not imported, whatever their licence (PLAN.md, open question 5). More levels come from a
  generator checked by the solver or the game's bot.
- **Never ship a level on judgement.** `tests/games.test.ts` wins every bundled level headlessly
  (`solve` for move-counted games, `playBest` on score otherwise) and replays the winning inputs.
  Hand-drawn levels are often unsolvable; run the solver before adding one.
- To check the playground for real, load it in a headless browser: the player writes a summary of
  the current state to `data-state` on `.gs-player`, so a script can read it without touching the
  page's JavaScript.

## CI

`.github/workflows/ci.yml` runs three jobs: checks (format, lint, typecheck, playground build),
tests on Linux, macOS and Windows and on the oldest supported Node, and the browser tests.
`tests/determinism.test.ts` holds state fingerprints as inline snapshots; CI never rewrites them.
If one changes, the engine's behaviour changed: update it (`yarn vitest run -u`) only when that
was the intent, and say so in the commit — recorded replays and leaderboard results depend on it.
