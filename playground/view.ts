// A game played inside an assistant's conversation: the view of the MCP server's tools (MCP Apps). The host — ChatGPT,
// Claude — shows this page in a frame and hands it the result of play_game, share_game or show_game; the game in it
// is put on the page exactly as on the site, checked again and with no picture fetched for it.
import { App } from "@modelcontextprotocol/ext-apps/app-with-deps";
import { markLanguage } from "./language.ts";
import { copier, el, playBundle, problemsOf, t, type Bundle } from "./share.ts";
import type { Player } from "../src/player.ts";

type Play = Bundle & { title?: string; id?: string; address?: string; author?: string };

markLanguage();
const bar = document.getElementById("bar")!;
const stage = document.getElementById("stage")!;
const app = new App({ name: "mulmogames-play", version: "1.0.0" }, {}, { autoResize: true });
let player: Player | undefined;
let shownFor = "";
/** How the game on screen came to the view, for whoever asks why its pictures are not seen (said with its data). */
const trail: string[] = [];
const note = (what: string): void => {
  trail.push(`${(performance.now() / 1000) | 0}s ${what}`);
  if (trail.length > 24) trail.shift();
  document.body.dataset.trail = trail.join(" | ");
};

const say = (words: string, list: string[] = []): void => {
  player?.dispose();
  player = undefined;
  const box = el("div", "sh-message");
  box.id = "message";
  box.append(el("p", "", words));
  if (list.length > 0) {
    const items = el("ul");
    for (const item of list) items.append(el("li", "", item));
    box.append(items);
  }
  stage.replaceChildren(box);
};

/** How tall the view is: what the host gives it, or a height of its own where the host lets it choose. */
function fit(): void {
  const context = app.getHostContext();
  const room = context?.containerDimensions as { height?: number; maxHeight?: number } | undefined;
  const full = context?.displayMode === "fullscreen";
  const height = room?.height ?? (full ? window.innerHeight : Math.min(560, room?.maxHeight ?? 560));
  document.body.style.setProperty("--view-height", `${Math.max(320, height)}px`);
}

function show(play: Play): void {
  // The same game told twice (its input, then its result) is put up once — unless signed asset URLs arrived in the result.
  const mark = JSON.stringify([play.id ?? null, play.game, play.levels, play.assets ?? null]);
  if (mark === shownFor) return headline(play);
  shownFor = mark;
  headline(play);
  const problems = problemsOf(play);
  if (problems.length > 0) return say(t("broken"), problems);
  player?.dispose();
  player = playBundle(stage, play);
  document.body.dataset.shown = play.title ?? "";
}

/** The game's own documents over the game, as text: the proof that what is played is data, and a way to take it. */
function source(play: Play): void {
  const open = document.getElementById("data");
  if (open) return open.remove();
  const written = JSON.stringify({ game: play.game, levels: play.levels }, null, 2);
  const panel = el("div", "sh-data");
  panel.id = "data";
  const text = el("pre", "", written);
  // What the view was handed and when: a game shown without its pictures says here which part never came.
  const refs = (JSON.stringify((play.game as { assets?: unknown }).assets ?? null).match(/"asset:[A-Za-z0-9]+"/g) ?? []).length;
  const got = Object.keys(play.assets ?? {}).length;
  const how = el("p", "sh-hint", `pictures: ${refs} referred, ${got} addresses · ${trail.join(" | ")}`);
  how.id = "trail";
  panel.append(
    copier(t("copyData"), () => `${written}\n\n${how.textContent}`, "sh-button sh-quiet"),
    how,
    text,
  );
  stage.append(panel);
}

function headline(play: Play): void {
  bar.replaceChildren();
  // Always said, whoever made it: what is on screen is played by MulmoGames (from a MulmoGameScript document), not a page the assistant wrote.
  const made = el("span", "sh-made", "MulmoGames");
  made.id = "made";
  made.title = t("madeWith");
  const see = el("button", "sh-button sh-quiet", t("source"));
  see.id = "source";
  see.type = "button";
  see.onclick = () => {
    source(play);
    see.textContent = t(document.getElementById("data") ? "hideSource" : "source");
  };
  bar.append(made, see);
  if (play.author) {
    const who = el("span", "sh-who", `${t("by")} ${play.author}`);
    who.id = "who";
    bar.append(who);
  }
  // Only an address of the web is ever opened, wherever it came from.
  if (play.address && /^https?:\/\//.test(play.address)) {
    const address = play.address;
    const open = el("button", "sh-button sh-quiet", t("open"));
    open.id = "open";
    open.onclick = () => void app.openLink({ url: address }).catch(() => window.open(address, "_blank", "noopener"));
    bar.append(el("span", "sh-notice", t("userMade")), open);
  }
  if ((app.getHostContext()?.availableDisplayModes as string[] | undefined)?.includes("fullscreen")) {
    const full = el("button", "sh-button sh-quiet", t("full"));
    full.id = "full";
    full.onclick = () =>
      void app.requestDisplayMode({ mode: app.getHostContext()?.displayMode === "fullscreen" ? "inline" : "fullscreen" }).catch(() => undefined);
    bar.append(full);
  }
}

const playIn = (value: unknown): Play | null => {
  const play = (value ?? {}) as Partial<Play>;
  return typeof play.game === "object" && play.game !== null && Array.isArray(play.levels) ? (play as Play) : null;
};

// A game is told twice: as what the assistant asked for (the game, in the arguments) and as what the tool answered (the
// game again, with the addresses of its pictures). A game with attached pictures waits for the answer — begun from the
// arguments it would be played without them, and a host that hands the answer over late, or in pieces, left it so.
type Bridge = {
  toolResponseMetadata?: { play?: unknown };
  toolOutput?: { assets?: unknown; structuredContent?: { assets?: unknown } };
};
const bridge = (): Bridge | undefined => (window as unknown as { openai?: Bridge }).openai;
const addresses = (value: unknown): Record<string, string> | null =>
  typeof value === "object" && value !== null && !Array.isArray(value) && Object.keys(value).length > 0 ? (value as Record<string, string>) : null;
/** What was asked for and is not yet shown: a game whose pictures' addresses have not come. */
let held: Play | null = null;
let waited = 0;
/** True once a held game was shown without its pictures, for want of them: they are still taken if they come. */
let bare = false;
/** How long a held game waits for its pictures before it is shown without them, and how often the host's bridge is looked at meanwhile. */
const WAIT_MS = 12_000;
const LOOK_MS = 250;

/** What the host has of the answer by now: the whole of it, or the pictures' addresses for the game that is held. */
function answered(result?: { _meta?: unknown; structuredContent?: unknown }): Play | null {
  const meta = (result?._meta ?? {}) as { play?: unknown };
  const structured = (result?.structuredContent ?? {}) as { play?: unknown; assets?: unknown };
  // ChatGPT also keeps what only the view is to see, and what the tool answered, where its own bridge has them.
  const whole = playIn(meta.play) ?? playIn(structured.play) ?? playIn(bridge()?.toolResponseMetadata?.play);
  if (whole) return whole;
  const assets = addresses(structured.assets) ?? addresses(bridge()?.toolOutput?.assets) ?? addresses(bridge()?.toolOutput?.structuredContent?.assets);
  return held && assets ? { ...held, assets } : null;
}
function settle(play: Play, without = false): void {
  note(`shown${without ? " bare" : ""} with ${Object.keys(play.assets ?? {}).length} addresses`);
  held = null;
  bare = without;
  window.clearInterval(waited);
  show(play);
}
/** Looks at the host's bridge until the answer is there, and shows the held game as it is when it never comes. */
function wait(): void {
  window.clearInterval(waited);
  const from = Date.now();
  waited = window.setInterval(() => {
    const play = answered();
    if (play) settle(play);
    else if (Date.now() - from > WAIT_MS) {
      window.clearInterval(waited);
      // (What it was waiting for may come yet: it is kept in mind, and the game is shown again with its pictures then.)
      if (held) {
        const shown = held;
        settle(shown, true);
        held = shown;
      } else if (!player) {
        // (A game asked for by a draft's id is in the answer alone: where a host never hands that over, said and not waited for.)
        say(t("notShown"));
      }
    }
  }, LOOK_MS);
}

app.addEventListener("toolinput", (params) => {
  const play = playIn(params.arguments);
  note(`input ${play ? "with a game" : `without (${Object.keys(params.arguments ?? {}).join(",")})`}`);
  if (!play) return;
  // (Attached pictures are written "asset:…": only such a game has anything to wait for.)
  if (!JSON.stringify((play.game as { assets?: unknown }).assets ?? null).includes('"asset:')) return settle(play);
  held = play;
  wait();
});
app.addEventListener("toolresult", (result) => {
  const meta = (result._meta ?? {}) as { play?: { assets?: unknown } };
  const structured = (result.structuredContent ?? {}) as { assets?: unknown };
  note(
    `result${result.isError ? " error" : ""}: meta.play ${meta.play ? "yes" : "no"}, its assets ${Object.keys((meta.play?.assets as object) ?? {}).length}, structured assets ${Object.keys((structured.assets as object) ?? {}).length}`,
  );
  const play = answered(result);
  if (play) return settle(play);
  if (result.isError) {
    // Refused: what was asked for is not played as if it had been shown.
    held = null;
    window.clearInterval(waited);
    if (!player) say(t("notShown"));
    return;
  }
  // The answer is here and the game is not in it yet: the host's bridge may still be filling.
  wait();
});
window.addEventListener("openai:set_globals", () => {
  const play = answered();
  note(`globals: ${play ? `a game with ${Object.keys(play.assets ?? {}).length} addresses` : "nothing yet"}`);
  if (play && (held || !player || bare)) settle(play);
});
app.addEventListener("hostcontextchanged", fit);
window.addEventListener("resize", fit);

say(t("waiting"));
app
  .connect()
  .then(fit)
  .catch(() => say(t("notShown")));
