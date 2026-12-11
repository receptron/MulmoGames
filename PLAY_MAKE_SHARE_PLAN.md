# Play → Make → Share

The brief for the pages around a work somebody made on mulmogames.com — a sound novel or a role-playing game — and
for the path those pages must lay: **somebody plays another person's work, makes one of their own, and shares it**.
The project's success depends on that path being short and plain. Decided with the user on 2026-12-09.

Everything here is for mulmogames.com (the site with signing in). The whole site (mulmogames.pages.dev) shares
nothing and gets only what costs nothing extra (the readable title, the phone layout).

## 1. What was decided

| #   | Decision                                                                                                                                                                                                 |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | A like and a comment are only for somebody who **read the novel to an end**, or **played the game** (winning is not asked). Sharing the address is for anybody.                                          |
| 2   | Where a novel has been read to its end, and where a game has ended (lost too), a **large Like button** is shown.                                                                                         |
| 3   | The same screen has **Share**: the way to post about the work on X.                                                                                                                                      |
| 4   | A novel whose ground is near white has a title nobody can read (`/games/snakajima/Ug3eCggls3Nd`). Mend it.                                                                                               |
| 5   | Most people come by phone. A novel and an RPG must be good there.                                                                                                                                        |
| 6   | Somebody who sees another's work is told that **with a ChatGPT account they can make one too** — on the end screen and in the ordinary menu. Novels and RPGs alike.                                      |
| 7   | Remix (changing another's work) stays, but is **not the main path**. Today it is the only one offered.                                                                                                   |
| 8   | Everywhere on mulmogames.com: **MulmoGames at the top left, who is signed in at the top right**.                                                                                                         |
| 9   | A way to **one's own works**, from the profile menu.                                                                                                                                                     |
| 10  | `/games/<handle>` is **the maker's page**, with their works listed.                                                                                                                                      |
| 11  | A work shared by somebody signed in is **on its maker's page from the start**, and its maker takes it off (opt-out; changed 2026-12-10, it was opt-in). The site's lists are still the keepers'.         |
| 12  | The front page's list of games has **Sound Novels** (and **RPGs**): behind it, for now, works **the keepers chose**, and — signed in — **the works one liked**.                                          |
| 13  | Keepers are named by **X's numeric ids, given to the server** (not written in the source). A keeper signed in finds the way to the keeper's pages in the profile menu.                                   |
| 14  | Agreed additions: a landing page for "make your own"; a card with a picture on X and a quick first minute on a phone; signing in must not lose the end screen; a few plain counts of the path.           |
| 15  | A list and a card on X may show a **cover picture** — one the maker attached with `upload_image`, nothing else.                                                                                          |
| 16  | A maker is told when their work was liked or commented on (a count in the menu and on their page; nothing is sent).                                                                                      |
| 17  | Listing by points stays in the code, **off until a keeper turns it on**, with the least points set on the keeper's page — and it may be set to **ask a keeper's approval** instead of listing by itself. |

The front page's shelf by points (a work with ten points listed by itself: `shelf` in `share/community.ts`, PR #43)
was in `AUTH_AND_URL_PLAN.md` and never asked for in words. It lists nothing today. It is **kept, and turned off**:
the keepers turn it on from their pages when they want it, and say there how many points it asks (decision 17).

## 2. What is there now (looked at on 2026-12-09)

- The play page (`playground/play.ts`, `play.html`) has one bar: `MulmoGames`, `by @handle`, `made from …`, a notice
  that a user made it, **"Make your own from this"** (`/make?from=<id>`: the remix), Report, a small heart and
  Comments. No sign of who is signed in. On a phone 390 wide the bar is **five rows** (about 150 pixels) before the
  work begins.
- When a play ends the small heart is nudged once (`sh-nudge`). Nothing else marks the end.
- The shell's own header (title, voice's progress, Sound / Voice / Auto) is written in light ink whatever the game's
  ground is: on `#f5e9dc` the title is white on cream. The footer's hint is faint the same way.
- On a phone the novel's picture is small with empty ground above it.
- A link gets Open Graph tags from `share/ogp.ts`: title, maker, description, `twitter:card` = `summary`, **no picture**.
- Anybody signed in may like or comment (`share/community.ts`); nothing asks whether they played.
- `/admin` is opened by a token typed in (`ADMIN_TOKEN`, `isAdmin` in `share/api.ts`), not set in production.
- `identities.provider_sub` already keeps X's number for an account; `game_stats` has `owner_id`, `hidden`,
  `listed_at`, and an index by owner.
- A shared game does not say what kind of work it is.

## 3. Phase 1 — the work's own page: the path goes round once

### 3.1 The top bar, on every page (decision 8)

One module (`playground/chrome.ts`) lays the same bar on the front page, a play page, `/make`, a maker's page, the
lists and the keeper's pages.

- **Left**: `MulmoGames`, a link to `/`.
- **Right**: nobody signed in → `Sign in` (X; back to this very page). Signed in → `@handle ▾`, a menu: My works,
  Liked, News (the count of decision 16), Keeper (keepers only), Sign out.
- On a play page the middle holds the work's title and `by @handle` (a link to the maker's page), on **one row** on a
  phone. Remix, Report and the "made by a user" notice move into a `⋯` menu; the notice is also said once under the
  work. Nothing here is the game's: the shell's header stays the shell's.
- A site with no signing in shows the left half alone.

### 3.2 Having played (decision 1)

- **A novel** (a work with `data.story`): the play reached an outcome. **Any other game**: the play reached an
  outcome, _or_ thirty inputs changed the state — an RPG is long and its hero cannot lose, so "played" is not "ended".
  Counted in inputs, never in time.
- The page says so to the site: `POST /api/games/<id>/played` (signed in, from this site's page) writes a row in
  `plays (game_id, user_id, ended, at)`. The browser keeps the same mark (`localStorage`) for somebody not signed in
  yet, and sends it when they are.
- `like` and `comments` (POST) answer `403 { played: false }` without the row. A maker may always answer on their own
  work. Reading comments is for anybody.
- **This is the page's word, not proof.** It stops a like from somebody who only opened the address; somebody
  determined can send the mark by hand. If that is ever abused, the play's log can be sent and played again as the
  boards do (`share/replay.ts`) — not built now.
- Before somebody has played, the heart and the comment box are there but dimmed, with why: "Read it to the end to
  like it" / "Play it to like it".

### 3.3 The end card (decisions 2, 3, 6, 7)

Laid by the play page (not the shell: the shell knows no address) when the state has an outcome, under or beside the
game's own last words, never over them or over Restart:

1. **♥ Like** — large; its count; pressed again takes it back.
2. **Share on X** — opens `https://x.com/intent/post` with the work's title, `by @handle`, `#MulmoGames` and the
   address. No token, nothing posted by the site.
3. **Make your own with ChatGPT** — the main button of the three; goes to the landing page (3.5) for this kind of work.
4. Smaller: Comments (opens the dialog), More by `@handle` (Phase 2), Remix this one.

On an RPG that has not ended but has been played, the bar's heart simply becomes live; the card comes with the end.

### 3.4 Signing in without losing the end (decision 14)

Pressing Like while signed out keeps what was meant (`localStorage`: this game, like, and the time — good for ten
minutes, used once and taken away; not `sessionStorage`, which a telephone coming back from X in another tab does not
have) and goes to X with `next` = this page. Back here, the mark of having played is in the browser: the page sends it, sets the like, and shows the end
card at once over the work's first screen ("You finished this — your like is in"). The play itself is not restored.

### 3.5 "Make your own" has somewhere to land (decisions 6, 14)

`/make` is today a box to paste a script into. It becomes, first, **three steps with ChatGPT**, chosen by
`?kind=novel|rpg` (a general game otherwise): the connector's address to copy (`/mcp/novel`, `/mcp/rpg`, `/mcp`),
where in ChatGPT it is added, and a first sentence to say (copyable, with one example idea). The paste box stays
below, folded, for other assistants. The same link is in the top bar's menu and on the front page.

To find out with the user before writing the steps: **whether a connector can be added from ChatGPT's phone app**, or
only on a computer — if only there, the page says so and offers to send oneself the link.

### 3.6 A card with a picture (decisions 14, 15)

- A work's cover: the picture its maker names (`share_game` takes `cover`: the name of an attached picture), or, with
  none named, the first attached picture that is **one whole picture** — a sheet of one cell (no `grid` or `cell`
  cutting it, or `grid: [1, 1]`) without `cutout`. Kept as `Shared.cover`. A sheet of faces, of foes on a plain
  ground or of a walking hero is never taken by itself: the RPG template attaches only such sheets, so an RPG has no
  cover until its maker makes one. A work with no such picture has none, and its card is the words alone.
- **A cover has an address of its own**: `GET /api/games/<id>/cover` gives that one picture from the bucket
  (`cache-control: public, max-age=86400`), and nothing once the work is taken down. The addresses a play gets
  (`/api/assets/…`) are signed for an hour (`SIGN_TTL_SECONDS` in `share/assets.ts`): in `og:image` one would be dead
  when X or a messenger fetches the card later. The lists of Phases 2 and 3 use the same address, and sign nothing.
  Whoever has a work's address could already see its pictures; the cover tells nobody the address.
- `share/ogp.ts` adds `og:image` and `twitter:card` = `summary_large_image` when there is a cover.
- The makers' guides say to name a cover: the novel's first scene; for an RPG one more picture made for it (a title
  picture, wider than tall), which the guide offers and does not ask for.

### 3.7 A title that can be read (decision 4)

The shell works out how light `theme.background` is and writes `data-ground="light" | "dark"` on `.gs-player`; the
style sheet takes dark ink for the title, the voice's progress, the header's buttons and the footer's hint on a light
ground. Looks only. Both sites.

### 3.8 A phone (decision 5)

First an audit at 390 × 844 and on a real telephone, of the novel template, the RPG template and two shared works —
written into this file as a list before anything is changed. Known already: the five-row bar (3.1), the small picture
with empty ground above it, the voice's model on a telephone (first six lines only; a page ended for want of memory).
To look at: the size of a line's words and of choices, the RPG's pad and buttons under the thumb, the map's size,
turning the telephone, the first seconds before anything can be read.

### 3.9 Counts (decision 14)

`POST /api/games/<id>/seen { what }` with `what` one of `open`, `end`, `share`, `make`; kept as a count a game a day
(`path_counts (day, game_id, what, n)`) — no person, no address. It asks nobody to sign in, so it counts only for a
work that is there and a request from this site's own page (`fromHere`), and the page sends each `what` once a visit.
Likes are counted already. The keeper's pages show
the five numbers side by side. Enough to see where the path loses people; not analytics.

## 4. Phase 2 — the maker

- **`/games/<handle>`** (`functions/games/[user]/index.ts`, `playground/maker.ts`): the handle, a link to X, and the
  works **shown** (decision 11), each with its cover, title, kind, likes. To its owner the same page is _My works_:
  every work, each with `On my page: on / off`, and Take down. A handle given up is sent on, as a work's address is.
- **Opt-out** (`game_stats.shown`, 1 from the start since 2026-12-10 — it was 0; `POST /api/games/<id>/shown { shown }`, its maker alone). Offered
  where a maker passes: on their own work's page (the end card and the `⋯` menu, to them only), on My works, and in
  what `share_game` answers ("to put it on your page: …"). A work shared with a key has no maker's page.
- **Kind**: worked out from the documents when a work is shared (`data.story` → novel; the RPG template's tables →
  rpg; else game), kept in `game_stats.kind`, filled once for the works already there.
- **News** (decision 16): `users.news_seen_at`; `GET /api/me/news` counts likes and comments on one's works since.
  Shown in the menu and on My works; reading My works sets the date.
- **Liked**: `GET /api/me/liked` — the works one liked, whether shown or not (one already has their address).

## 5. Phase 3 — the keepers and the way in

- **Who** (decision 13): `ADMIN_X_IDS`, numbers separated by commas, set by the user in Cloudflare. A member is a
  keeper when their `identities.provider_sub` is among them; `/api/auth/me` says `keeper: true` and the user's own
  number (so one can read it off to put in the list). Every keeper's call asks it, with the cookie and from this
  site's page. `ADMIN_TOKEN` remains only for a site with no signing in (a machine of one's own, the tests).
- **The keeper's pages** (`/admin`, rebuilt): reports and blocked makers (there already), **works to choose** — any
  work its maker has shown, with Pick / Unpick (`game_stats.picked_at`) — and the path's counts.
- **The front page**: its list gains **Sound Novels** and **RPGs**. Each opens a page (`/novels`, `/rpgs`): the
  keepers' picks, then — signed in — "You liked", then "Make your own".
- **Listing by points is kept, and is the keepers' to set** (decision 17). A work is on the lists when its maker has
  shown it, it is not kept off or much reported, and **either** a keeper picked it **or** listing by points lets it in.
  Three settings on the keeper's page, kept in the database (`site_settings`), read on every question:
  - `listByPoints`: `off` (as the site begins: picks alone), `auto` (a work with enough points is listed by itself, as
    the shelf did), or `approve` (a work with enough points is put before the keepers under "Reached the points", and
    is listed when one of them picks it).
  - `minPoints`: the least points asked (ten until changed; `HOMEPAGE_MIN_POINTS` becomes only where it starts).
  - The page shows, before a keeper turns it on, which works would be listed at the number chosen.
    A work its maker took off their page is on no list: that is asked first in every setting.

## 6. Data

One migration a phase, each applied to production only on the user's word.

- `0009` (Phase 1): `plays`; `path_counts`. (`cover` is in the KV record of the game.)
- `0010` (Phase 2): `game_stats.shown`, `game_stats.kind`, `game_stats.cover`; `users.news_seen_at`.
- `0011` (Phase 3): `game_stats.picked_at`; `site_settings (name, value)`.
- `0012`: every work written down so far is on its maker's page (`shown = 1`).
- `0013`: `game_stats.updated_at`, `game_stats.repick`.

## 7. Rules that change, and rules that hold

- **Changes**: "no list of shared games anywhere" becomes "a work is on its maker's page unless its maker took it off" (its
  maker's page; a keeper's pick among those). A like needs a play.
- **Holds**: a work just shared is reached by its address alone. Every word somebody wrote is set as text. The only
  pictures of a stranger's work a page fetches are the ones attached through this site. A cookie does nothing from
  another site. No game-specific code in `src/`; the shell learns nothing of addresses or accounts.

## 8. Still to settle

1. Can a connector be added from ChatGPT's phone app? A reviewer says only from ChatGPT in a computer's browser, and
   that one added there is then used from the phone — not tried by us. 3.5 is written for that: the page says "add it
   on a computer" and gives the link to send oneself. To try with the user before the words are final.
2. Thirty inputs as "played" for a game that has not ended: a guess, to be tried on the RPG template.
3. Whether the end card should also offer one or two other works (the keepers' picks). Left out for now: it thins the
   three buttons that matter.
4. The works liked before this — they stay liked.
5. With likes only from people who played, ten points is far: the number to begin with when listing by points is
   turned on is the keepers' to choose then, from what the counts show.

## 9. Not in this plan

Changing a shared work at the same address; a novel scene with no music; payment or rewards; search; following a
maker; anything for a site without `upload_image`.

## 10. Progress

- 2026-12-09: plan written.
- 2026-12-09: **Phase 1 built** (not yet on the site; `migrations/0009_plays.sql` is to be applied first).
  - 3.1 The work's page has one row on a telephone: the site's name, its maker, a heart, `⋯` (making one's own first,
    then what was said, changing this one, reporting, where it came from, that a user made it) and who is signed in.
    The make page and the front page have who is signed in at the top right. **Left**: `/admin` (rebuilt in Phase 3),
    and one of the site's own games being played from the front page (it fills the screen, with a way back).
  - 3.2 `plays`, `POST /api/games/<id>/played`, the refusal of a like and a comment without it; the page goes by the
    inputs the shell says the play took (`data-inputs`: thirty; forty times that for a game with a clock).
  - 3.3 The card of the end, under the work. 3.4 Back from signing in with the like in. 3.5 `/make?kind=…`.
  - 3.6 `cover` when sharing, `GET /api/games/<id>/cover`, the card's picture.
  - 3.7 The shell's own words take a readable ink (`src/render/ink.ts`). 3.9 `path_counts`, `POST …/seen`.
  - 3.8 Looked at on a telephone's screen (390 × 664 with the browser's own bars; the novel and RPG templates):
    - Mended: the page's bar from five rows to one (150 → 43 pixels); the shell's header from two rows to one once the
      voice is ready (87 → 53; a line more while the model loads). The board has about 95 pixels more.
    - **Left, each for a decision**: the RPG's Restart stands beside the direction pad, one press from losing the
      play (ask before restarting? move it?); a novel's Restart and "How to play" take a row a reader never needs;
      a story's end is headed "Game over" (the shell's word for an end that is no win); the RPG's map shows about
      five cells by four under its read-outs; the voice's model is 160 MB on a telephone's connection.
    - Not looked at: a real telephone (memory, the address bar's coming and going, the keyboard over the comment box).
  - The words about adding a connector to ChatGPT (3.5) are written without having done it on this account: to be
    read by somebody who has, before they are relied on.
- 2026-12-10: **Phase 1 is on the site** (#72; `0009` applied). A work shared before it has a cover too, found when
  asked for (#74). The browser job of CI was halved, and the test that failed by chance mended (#73).
- 2026-12-10: **Phase 2 built, and on the site** (#75; `0010` applied).
  - `/games/<handle>`: who it is, a link to X, the works shown, each with its cover, kind, likes and comments. To its
    owner the same address is My works: every work with `On my page` / `Not on my page` and Take down, what is new,
    the works they liked.
  - Opt-in: `game_stats.shown`, `POST /api/games/<id>/shown`. Offered on one's own work's page (the `⋯` menu and the
    card of the end), on My works, and in what `share_game` answers. The shelf of the front page asks for it too.
  - Kind and cover are written down when a work is shared, and for an earlier work the first time My works is read.
  - News: `users.news_seen_at`, `GET|POST /api/me/news`; a mark on the account's button and beside "My works".
  - `GET /api/me/liked`; shown on My works, and what Phase 3's pages will read.
  - The way there: "My works" in the account's menu (the work's page, the make page, the maker's page), and the
    account's pill on the front page.
  - Mended on the way: on a telephone a menu of the bar ran off the screen's left edge when somebody was signed in
    (the button it hung from stood in the middle of the bar); it now opens across the bar.
  - **Not as the plan said**: a handle given up is not sent on to its new one — no handle's history is kept, so the
    page says nobody has that name. **Left**: the maker's page is `noindex` like every page of a shared work (a
    decision: whether a page somebody chose to show may be found by a search); news is two numbers, not which work.
- 2026-12-10: **Phase 3 built, and on the site** (#76; `0011` applied, `ADMIN_X_IDS` set by the user).
  - Keepers: `ADMIN_X_IDS`, `keeperOf`, `Env.keeper`; `/api/auth/me` says `keeper: true`, `/api/auth/keeper` the
    number. The account's menu has "Keeper's pages" for one.
  - `/admin` rebuilt with the common bar: works to choose (Pick / Unpick, Keep off the lists), the three settings of
    listing by points with which works a number would let in, the path's counts (7 and 30 days, and by work), the
    reports and what was asked for. A keeper signed in sees all of it at once.
  - `/novels`, `/rpgs` (`playground/list.ts`): the picks, the works of that kind one liked, the way to make one's
    own. The front page has a door to each ("Made by people"), under the site's own challenges; its shelf lists the
    works that are neither.
  - Listing by points: off from the start (`site_settings`), so **the shelf lists only what a keeper picked** until a
    keeper turns it on.
  - **Not as the plan said**: `ADMIN_TOKEN` still works wherever one is set (the plan kept it for a site with no
    signing in alone); the page asks for it only on such a site, and production has none set. **Left**: whether a work
    a keeper keeps off the lists should leave its maker's own page too (it stays: taking a work down is the way to
    have it seen nowhere); `/novels` and `/rpgs` may be found by a search (the works' own pages are `noindex`).
- 2026-12-10: the doors to Sound Novels and RPGs are the first thing on the front page, above the day's challenges.
- 2026-12-10: the work's bar says its title, then `by @handle` as a link to the maker's page (it stood against the
  site's name, and led nowhere): beside the site's name on a wide screen, on a second row on a telephone (asked for by
  the user; 3.1 had one row). The card of the end has "More by @handle".
- 2026-12-11: **a work is on its maker's page from the start** (asked for by the user: the maker's name on a work's
  page led to a page with nothing on it). `stand` writes `shown = 1`; `0012` sets it for every work written down so
  far — nobody could tell a work never put there from one taken off, a day after pages began. Its maker takes it off
  as before, and then it is on no list either. The site's lists are unchanged: a keeper's pick, or points where the
  keepers turned that on.
- 2026-12-11: **a work is updated in place** (asked for by the user: the same story shared several times left
  nobody knowing which was the newest, and there was no way just to update one).
  - `share_game` (and `POST /api/games`) with `update: <id>`: the same address, likes and comments, new documents;
    cards say "Updated …".
  - Shared again without it, a work with the title of one its maker already shared (or made from one of theirs) is
    not shared: the assistant is told to ask the user — `update`, or `fresh: true` for a separate work.
  - A work a keeper picked can be updated, and **loses its pick until a keeper has looked again** (the user's
    decision): its maker is told first (`unlist: true` to go on), and `/admin` puts it first, marked.
  - **Left**: no earlier version is kept; a like and a comment stay though the work changed; the make page (by hand)
    cannot update yet and asks nothing about a second copy; works already shared twice are not gathered on My works
    (item 3 of what was proposed); a work listed by points alone is updated with no keeper looking.
- 2026-12-11: **the works of one title stand together on their maker's page** (asked for by the user, with the order
  they were made in to be seen): a row of their own on My works and on the page anybody sees, the first shared first,
  each saying "2 of 3" and when it was shared, to the minute. The page's doing alone: nothing is written, and a
  work taken down leaves the others saying again which each is. **Left**: works made from one another under
  different titles are not gathered (what a work was made from is not written where a list reads).
