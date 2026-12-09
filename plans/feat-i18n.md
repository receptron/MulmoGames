# Pages and the game shell in the reader's language (#67)

## Decided

- Languages: English and Japanese.
- Order of choice: `?lang=` → the reader's choice kept by the browser (localStorage) → the browser's languages
  (the first of `navigator.languages` that is one of ours) → English.
- A small select in the footer of the front page and the make page. The game screen (the play page, a game opened on
  the front page, the MCP view) has none: it follows the choice made elsewhere.
- `<html lang>` follows the language.
- Out of scope: pages the server writes (OAuth consent, API messages), `/admin`, a game's own words.

## Three PRs, each revertible alone

1. **The choice** — `src/language.ts`: `languageOf({ asked, kept, browser })`, pure, so the rule is tested without a
   browser. `playground/language.ts`: reads the address, localStorage and `navigator`, keeps a choice, sets
   `<html lang>`, and makes the footer select (a choice takes `lang` out of the address, so the address does not
   override it, and reloads; a browser that keeps nothing carries the choice as `?lang=` instead). `playground/share.ts`'s `t()` goes through it.
2. **The shell** — `src/player.ts` takes `language` in `PlayerOptions` (the playground decides; the shell reads no
   storage for it) and its words come from `SHELL_WORDS` in `src/shell-words.ts`. The boards of scores and the Daily
   button are drawn by the shell, so their words are here too. The English is pinned to the old literals.
3. **The front page and what is left** — `main.ts`, `index.html`, and the two fallback messages of `held.ts`.

## Changes in behaviour of step 1

- `?lang=` with a language we do not have (`?lang=fr`) used to mean English; now it is passed over like no `?lang=`.
- The browser's whole list of languages is read, not only the first: `["fr", "ja"]` is Japanese now.
- A tag is read by its first part, either side of `-` or `_`, spaces and case ignored: `ja_JP` and ` ja` are Japanese.
- Compared with the old rule over every pair of a set of addresses and browser languages, the two differ only in these
  ways, and always from English to Japanese, never the other way.
